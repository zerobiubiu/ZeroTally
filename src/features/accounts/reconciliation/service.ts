import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { getAppSetting, setAppSetting } from '../../settings/repository';
import { listAccountTransactions } from '../../transactions/service';
import type { TransactionListItem } from '../../transactions/types';
import { getAccountById } from '../service';
import type { Account } from '../types';
import {
  appendReconciliationRecord,
  computeDaysSinceReconciliation,
  createReconciliationRecord,
  filterTransactionsSinceReconciliation,
  parseReconciliationRecords,
  RECONCILIATION_HISTORY_SETTING_KEY,
} from './rules';
import type { ReconciliationRecord } from './types';

export interface ReconciliationStatusSummary {
  latestCheckedAt: string | null;
  daysSince: number | null;
}

/** 只读全局对账状态摘要：最近一次对账时间与距今天数（供设置抽屉显示） */
export async function getReconciliationStatusSummary(
  db: SqlExecutor,
  nowMs: number = Date.now()
): Promise<ReconciliationStatusSummary> {
  const history = parseReconciliationRecords(
    await getAppSetting(db, RECONCILIATION_HISTORY_SETTING_KEY)
  );
  const latest = history[0] ?? null;
  return {
    latestCheckedAt: latest?.checkedAt ?? null,
    daysSince: computeDaysSinceReconciliation(latest?.checkedAt, nowMs),
  };
}

export interface AccountReconciliationData {
  account: Account;
  /** 当前账户的全部对账历史，最新在前 */
  history: ReconciliationRecord[];
  latest: ReconciliationRecord | null;
  /** 上次对账之后新增或修改过的账户流水（最多 20 条，用于定位差额） */
  changedSinceLastCheck: TransactionListItem[];
  /** 最近一次对账后账户的全部关联流水（上限 100 条，已按检查点过滤） */
  changedCount: number;
}

/** 读取指定账户的对账上下文：账面余额、历史记录、上次对账后的流水变化。 */
export async function getAccountReconciliationData(
  db: SqlExecutor,
  accountId: string
): Promise<AccountReconciliationData | null> {
  const account = await getAccountById(db, accountId);
  if (!account) return null;
  const all = parseReconciliationRecords(await getAppSetting(db, RECONCILIATION_HISTORY_SETTING_KEY));
  const history = all.filter((record) => record.accountId === accountId);
  const latest = history[0] ?? null;
  const accountTransactions = await listAccountTransactions(db, accountId, 100);
  const changed = filterTransactionsSinceReconciliation(accountTransactions, latest);
  return {
    account,
    history,
    latest,
    changedSinceLastCheck: changed.slice(0, 20),
    changedCount: changed.length,
  };
}

/**
 * 保存一次对账快照：记录账面余额、实际余额、差额与备注，不改动账户余额。
 * 历史记录写入 app_settings 的 reconciliation_history_v1（纳入备份白名单但不影响账务）。 
 */
export async function saveAccountReconciliation(
  db: SqlExecutor,
  input: {
    accountId: string;
    actualBalanceCents: number;
    note?: string;
  }
): Promise<{
  record: ReconciliationRecord;
  latest: ReconciliationRecord;
  account: Account;
}> {
  let created: ReconciliationRecord | null = null;
  let accountSnapshot: Account | null = null;
  return traceWriteOperation({
    module: 'accounts',
    event: 'account_reconciliation_saved',
    message: '保存账户对账记录',
    context: () => ({
      input: {
        accountId: input.accountId,
        actualBalanceCents: input.actualBalanceCents,
        noteLength: input.note?.length ?? 0,
      },
      record: created,
      accountBalanceCents: accountSnapshot?.balanceCents ?? null,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const account = await getAccountById(tx, input.accountId);
        if (!account) throw new Error('账户不存在');
        if (account.isArchived) throw new Error('已归档账户不可对账，请先恢复归档');
        accountSnapshot = account;
        const raw = await getAppSetting(tx, RECONCILIATION_HISTORY_SETTING_KEY);
        const history = parseReconciliationRecords(raw);
        const record = createReconciliationRecord({
          id: createId('recon'),
          accountId: account.id,
          checkedAt: new Date().toISOString(),
          bookBalanceCents: account.balanceCents,
          actualBalanceCents: input.actualBalanceCents,
          note: input.note ?? '',
        });
        const next = appendReconciliationRecord(history, record);
        await setAppSetting(tx, RECONCILIATION_HISTORY_SETTING_KEY, JSON.stringify(next), undefined, {
          silent: true,
        });
        step('写入对账记录', {
          recordId: record.id,
          accountId: record.accountId,
          deltaCents: record.deltaCents,
          historyCount: next.length,
        });
        created = record;
        return { record, latest: next[0]!, account };
      }),
  });
}
