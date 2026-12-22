import type { SqlExecutor } from '../../db/types';
import {
  convertMinorUnits,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { getTodayIsoDate } from '../../shared/date/date';
import { traceWriteOperation, type TraceStep } from '../../shared/diagnostics/logger';
import { findAccountById } from '../accounts/repository';
import { listCategories } from '../categories/service';
import { getCurrencySettings } from '../currency/service';
import { findTransactionDetailById, findTransactionsPageByDateRange } from '../transactions/repository';
import {
  MAX_TRANSACTION_NOTE_LENGTH,
  resolveTransactionCurrency,
} from '../transactions/rules';
import { createRefundTransaction, createTransaction } from '../transactions/service';
import type { TransactionListItem } from '../transactions/types';
import {
  getReimbursementConfig,
  getReimbursementRecordByTxId,
  listRawReimbursementRecords,
  removeReimbursementRecord,
  saveRawReimbursementRecords,
  saveReimbursementConfig,
  upsertPendingReimbursementRecord,
} from './repository';
import {
  computeReimbursementSummary,
  validateReimbursementExpectedCents,
  validateReimbursementSettleInput,
} from './rules';
import type {
  ReimbursementConfig,
  ReimbursementRecord,
  ReimbursementSettlementMode,
  ReimbursementSummary,
} from './types';

export { getReimbursementConfig, saveReimbursementConfig };

/** 只读报销模块状态摘要（供设置抽屉显示启用态与待报销笔数） */
export interface ReimbursementStatusSummary {
  enabled: boolean;
  pendingCount: number;
}

export async function getReimbursementStatusSummary(
  db: SqlExecutor
): Promise<ReimbursementStatusSummary> {
  const [config, records] = await Promise.all([
    getReimbursementConfig(db),
    listRawReimbursementRecords(db),
  ]);
  return {
    enabled: config.enabled,
    pendingCount: records.filter((record) => record.status === 'pending').length,
  };
}

/** 查询单笔支出的报销模块开关与报销状态（供交易详情浮窗调用，屏蔽底层仓储） */
export async function getReimbursementDetailForExpense(
  db: SqlExecutor,
  transactionId: string
): Promise<{ enabled: boolean; record: ReimbursementRecord | null }> {
  const [config, record] = await Promise.all([
    getReimbursementConfig(db),
    getReimbursementRecordByTxId(db, transactionId),
  ]);
  return { enabled: config.enabled, record };
}

export type ReimbursementTransactionReference = 'expense' | 'settlement';

/**
 * 判断交易是否被任意报销记录引用（原支出或核销流水）。
 * 删除引用中的交易会触发报销关联清理，因此该结果不受报销功能开关影响。
 */
export async function getReimbursementReferenceForTransaction(
  db: SqlExecutor,
  transactionId: string
): Promise<ReimbursementTransactionReference | null> {
  const records = await listRawReimbursementRecords(db);
  const record = records.find(
    (item) =>
      item.transactionId === transactionId || item.settlementTransactionId === transactionId
  );
  if (!record) {
    return null;
  }
  return record.transactionId === transactionId ? 'expense' : 'settlement';
}

export interface ReimbursementItemView {
  record: ReimbursementRecord;
  transaction: TransactionListItem;
}

export interface ReimbursementOverview {
  config: ReimbursementConfig;
  summary: ReimbursementSummary;
  pending: ReimbursementItemView[];
  reimbursed: ReimbursementItemView[];
}

/**
 * 读取报销追踪总览：按实时账目水合每条报销记录，自动清理原支出已删除的残留索引，
 * 并在核销流水缺失时兜底回退为待报销并持久化修正一致性（幂等）。
 */
export async function getReimbursementOverview(db: SqlExecutor): Promise<ReimbursementOverview> {
  const [config, rawRecords, currencySettings] = await Promise.all([
    getReimbursementConfig(db),
    listRawReimbursementRecords(db),
    getCurrencySettings(db),
  ]);

  const aliveRecords: ReimbursementRecord[] = [];
  const views: ReimbursementItemView[] = [];
  let mutated = false;
  const now = new Date().toISOString();

  for (const record of rawRecords) {
    const tx = await findTransactionDetailById(db, record.transactionId);
    if (!tx || tx.type !== 'expense') {
      mutated = true;
      continue;
    }

    let effectiveRecord = record;
    if (record.status === 'reimbursed') {
      const settlementTx = record.settlementTransactionId
        ? await findTransactionDetailById(db, record.settlementTransactionId)
        : null;
      if (!settlementTx) {
        effectiveRecord = {
          ...record,
          status: 'pending',
          settledCents: 0,
          settlementMode: null,
          settlementTransactionId: null,
          settledOn: null,
          settledAccountId: null,
          updatedAt: now,
        };
        mutated = true;
      }
    }

    aliveRecords.push(effectiveRecord);
    views.push({ record: effectiveRecord, transaction: tx });
  }

  if (mutated) {
    await db.withTransaction(async (tx) => {
      await saveRawReimbursementRecords(tx, aliveRecords, {
        event: 'reimbursement_orphans_pruned',
      });
    });
  }

  const pending = views
    .filter((v) => v.record.status === 'pending')
    .sort((a, b) => b.transaction.occurredOn.localeCompare(a.transaction.occurredOn));
  const reimbursed = views
    .filter((v) => v.record.status === 'reimbursed')
    .sort((a, b) => (b.record.settledOn ?? '').localeCompare(a.record.settledOn ?? ''));
  const baseSummary = computeReimbursementSummary(aliveRecords);
  const convertRecordAmount = (amountCents: number, tx: TransactionListItem): number => {
    const currency: CurrencyCode = resolveTransactionCurrency({
      currency: tx.accountCurrency ?? tx.currency,
    });
    if (currency === currencySettings.baseCurrency) {
      return amountCents;
    }
    const rate =
      rateToBaseFromRatesPerBase(
        currencySettings.effectiveRates,
        currencySettings.baseCurrency,
        currency
      ) ?? 1;
    return convertMinorUnits(amountCents, currency, currencySettings.baseCurrency, rate);
  };
  let pendingTotalCents = 0;
  let reimbursedTotalCents = 0;
  for (const view of views) {
    if (view.record.status === 'pending') {
      pendingTotalCents += convertRecordAmount(view.record.expectedCents, view.transaction);
    } else {
      reimbursedTotalCents += convertRecordAmount(view.record.settledCents, view.transaction);
    }
  }

  return {
    config,
    summary: {
      ...baseSummary,
      pendingTotalCents,
      reimbursedTotalCents,
    },
    pending,
    reimbursed,
  };
}

/**
 * 获取近期尚未加入报销追踪的支出流水，供用户在报销中心一键挑选。
 */
export async function listRecentUnmarkedExpenses(
  db: SqlExecutor,
  limit = 40
): Promise<TransactionListItem[]> {
  const [records, page] = await Promise.all([
    listRawReimbursementRecords(db),
    findTransactionsPageByDateRange(db, { limit: Math.max(limit * 2, 60), offset: 0 }),
  ]);
  const trackedIds = new Set(records.map((r) => r.transactionId));
  return page.items
    .filter((item) => item.type === 'expense' && !trackedIds.has(item.id))
    .slice(0, limit);
}

/**
 * 将一笔已有支出标记为「待报销」（仅影响报销追踪表，不改动原支出余额）。
 */
export async function markExpenseForReimbursement(
  db: SqlExecutor,
  params: {
    transactionId: string;
    expectedCents?: number;
    note?: string;
  }
): Promise<ReimbursementRecord> {
  let after: ReimbursementRecord | null = null;
  return traceWriteOperation({
    module: 'reimbursement',
    event: 'reimbursement_marked',
    message: '标记待报销支出',
    context: () => ({ input: params, ...(after ? { after } : {}) }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const expenseTx = await findTransactionDetailById(tx, params.transactionId);
        if (!expenseTx) {
          throw new Error('找不到对应的支出记录');
        }
        if (expenseTx.type !== 'expense') {
          throw new Error('仅支持将支出记录标记为待报销');
        }
        const defaultExpected = Math.max(1, expenseTx.amountCents - expenseTx.refundedCents);
        const expectedCents = validateReimbursementExpectedCents(
          params.expectedCents ?? defaultExpected
        );
        step('校验支出记录', { transactionId: expenseTx.id, expectedCents });

        after = await upsertPendingReimbursementRecord(
          tx,
          {
            transactionId: expenseTx.id,
            expectedCents,
            note: params.note ?? expenseTx.note,
          },
          { mergeInto: step }
        );
        return after;
      }),
  });
}

/**
 * 取消一条待报销标记（不影响已有交易流水与余额）。
 */
export async function unmarkExpenseReimbursement(
  db: SqlExecutor,
  transactionId: string
): Promise<void> {
  await db.withTransaction(async (tx) => {
    await removeReimbursementRecord(tx, transactionId);
  });
}

export interface SettleReimbursementParams {
  transactionId: string;
  amountCents: number;
  accountId: string;
  mode: ReimbursementSettlementMode;
  occurredOn?: string;
  incomeCategoryId?: string | null;
  note?: string;
}

/**
 * 执行报销到账核销：
 * - mode='refund'：生成关联退款并增加收款账户余额，统计方式由退款偏好决定；
 * - mode='income'：调用 createTransaction 生成一笔收入记录，计入指定或默认收入分类并增加收款账户余额。
 */
export async function settleReimbursement(
  db: SqlExecutor,
  params: SettleReimbursementParams
): Promise<ReimbursementRecord> {
  let before: ReimbursementRecord | null = null;
  let after: ReimbursementRecord | null = null;
  return traceWriteOperation({
    module: 'reimbursement',
    event: 'reimbursement_settled',
    message: '报销到账核销',
    context: () => ({ input: params, before, after }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const current = await findPendingRecord(tx, params.transactionId);
        before = current;
        after = await settleInTransaction(tx, params, current, step);
        return after;
      }),
  });
}

async function findPendingRecord(
  db: SqlExecutor,
  transactionId: string
): Promise<ReimbursementRecord> {
  const current = (await listRawReimbursementRecords(db)).find(
    (item) => item.transactionId === transactionId
  );
  if (!current) {
    throw new Error('未找到对应的待报销条目');
  }
  if (current.status === 'reimbursed') {
    throw new Error('该条目已完成报销核销，请勿重复操作');
  }
  return current;
}

/** 到账流水与核销标记同事务提交，避免中断后重复入账 */
async function settleInTransaction(
  db: SqlExecutor,
  params: SettleReimbursementParams,
  current: ReimbursementRecord,
  step: TraceStep
): Promise<ReimbursementRecord> {
  const occurredOn = params.occurredOn ?? getTodayIsoDate();
  validateReimbursementSettleInput({
    amountCents: params.amountCents,
    occurredOn,
    accountId: params.accountId,
    mode: params.mode,
  });

  const originalTx = await findTransactionDetailById(db, params.transactionId);
  if (!originalTx || originalTx.type !== 'expense') {
    throw new Error('原支出记录已不存在，无法执行报销核销');
  }
  const settleAccount = await findAccountById(db, params.accountId);
  if (!settleAccount) {
    throw new Error('报销收款账户不存在');
  }
  if (
    resolveTransactionCurrency(settleAccount) !== resolveTransactionCurrency(originalTx)
  ) {
    throw new Error('报销收款账户必须与原支出使用相同货币');
  }

  const settleNote = (
    (params.note ?? '').trim() ||
    (originalTx.note.trim()
      ? `报销：${originalTx.note.trim()}`
      : `报销：${originalTx.categoryName ?? '支出'}`)
  ).slice(0, MAX_TRANSACTION_NOTE_LENGTH);

  let settlementTransactionId: string;

  if (params.mode === 'refund') {
    const refundTx = await createRefundTransaction(db, {
      originalTransactionId: originalTx.id,
      amountCents: params.amountCents,
      accountId: params.accountId,
      occurredOn,
      note: settleNote,
    }, { mergeInto: step });
    settlementTransactionId = refundTx.id;
  } else {
    let categoryId = params.incomeCategoryId ?? null;
    if (!categoryId) {
      const incomeCats = await listCategories(db, { type: 'income', includeArchived: false });
      const preferred =
        incomeCats.find((c) => c.id === 'cat_inc_reimburse') ??
        incomeCats.find((c) => c.name.includes('报销')) ??
        incomeCats.find((c) => c.id === 'cat_inc_other') ??
        incomeCats[0];
      if (!preferred) {
        throw new Error('缺少可用的收入分类，请先启用至少一个收入分类');
      }
      categoryId = preferred.id;
    }

    const incomeTx = await createTransaction(db, {
      type: 'income',
      amountCents: params.amountCents,
      categoryId,
      accountId: params.accountId,
      toAccountId: null,
      occurredOn,
      note: settleNote,
    }, { mergeInto: step });
    settlementTransactionId = incomeTx.id;
  }

  const now = new Date().toISOString();
  const updated: ReimbursementRecord = {
    ...current,
    status: 'reimbursed',
    settledCents: params.amountCents,
    settlementMode: params.mode,
    settlementTransactionId,
    settledOn: occurredOn,
    settledAccountId: params.accountId,
    updatedAt: now,
  };

  const records = await listRawReimbursementRecords(db);
  await saveRawReimbursementRecords(
    db,
    records.map((item) => (item.transactionId === params.transactionId ? updated : item)),
    { mergeInto: step }
  );
  return updated;
}
