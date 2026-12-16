import type { Transaction } from '../../transactions/types';
import { validateAccountBalanceCents } from '../rules/account-rules';
import type { ReconciliationRecord } from './types';

export const RECONCILIATION_HISTORY_SETTING_KEY = 'reconciliation_history_v1';
export const MAX_RECONCILIATION_RECORDS = 300;
export const MAX_RECONCILIATION_NOTE_LENGTH = 80;

/** 宽松解析已持久化的对账历史：过滤损坏项、重算差额并按时间倒序最多保留 300 条。 */
export function parseReconciliationRecords(raw: string | null): ReconciliationRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const records: ReconciliationRecord[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const accountId = typeof obj.accountId === 'string' ? obj.accountId.trim() : '';
      const checkedAt = typeof obj.checkedAt === 'string' ? obj.checkedAt.trim() : '';
      const book = obj.bookBalanceCents;
      const actual = obj.actualBalanceCents;
      if (
        !id ||
        !accountId ||
        !checkedAt ||
        !Number.isFinite(Date.parse(checkedAt)) ||
        seenIds.has(id) ||
        typeof book !== 'number' ||
        !Number.isSafeInteger(book) ||
        typeof actual !== 'number' ||
        !Number.isSafeInteger(actual)
      ) {
        continue;
      }
      const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, MAX_RECONCILIATION_NOTE_LENGTH) : '';
      seenIds.add(id);
      records.push({
        id,
        accountId,
        checkedAt,
        bookBalanceCents: book,
        actualBalanceCents: actual,
        deltaCents: actual - book,
        note,
      });
    }
    return records
      .sort((a, b) => (a.checkedAt < b.checkedAt ? 1 : a.checkedAt > b.checkedAt ? -1 : 0))
      .slice(0, MAX_RECONCILIATION_RECORDS);
  } catch {
    return [];
  }
}

/** 创建并校验一条对账记录；实际余额复用账户余额安全上限校验。 */
export function createReconciliationRecord(params: {
  id: string;
  accountId: string;
  checkedAt: string;
  bookBalanceCents: number;
  actualBalanceCents: number;
  note: string;
}): ReconciliationRecord {
  const accountId = params.accountId.trim();
  if (!accountId) throw new Error('缺少对账账户');
  if (!Number.isFinite(Date.parse(params.checkedAt))) {
    throw new Error('对账时间无效');
  }
  if (!Number.isSafeInteger(params.bookBalanceCents)) {
    throw new Error('账面余额数据异常，请重新打开页面');
  }
  const actualBalanceCents = validateAccountBalanceCents(params.actualBalanceCents);
  const note = params.note.trim();
  if (note.length > MAX_RECONCILIATION_NOTE_LENGTH) {
    throw new Error(`对账备注不能超过 ${MAX_RECONCILIATION_NOTE_LENGTH} 个字符`);
  }
  return {
    id: params.id,
    accountId,
    checkedAt: params.checkedAt,
    bookBalanceCents: params.bookBalanceCents,
    actualBalanceCents,
    deltaCents: actualBalanceCents - params.bookBalanceCents,
    note,
  };
}

export function appendReconciliationRecord(
  history: readonly ReconciliationRecord[],
  record: ReconciliationRecord
): ReconciliationRecord[] {
  return [record, ...history.filter((item) => item.id !== record.id)]
    .sort((a, b) => (a.checkedAt < b.checkedAt ? 1 : a.checkedAt > b.checkedAt ? -1 : 0))
    .slice(0, MAX_RECONCILIATION_RECORDS);
}

/**
 * 判断一笔流水是否属于上次对账之后的变化：
 * - 没有上次对账记录时全部视为可核对流水；
 * - 录入/修改时间晚于上次对账时间（含补记历史日期）或发生日期晚于上次对账日期均纳入。
 */
export function isTransactionAfterReconciliation(
  transaction: Pick<Transaction, 'updatedAt' | 'occurredOn'>,
  lastRecord: ReconciliationRecord | null
): boolean {
  if (!lastRecord) return true;
  if (transaction.updatedAt > lastRecord.checkedAt) return true;
  return transaction.occurredOn > lastRecord.checkedAt.slice(0, 10);
}

export function filterTransactionsSinceReconciliation<
  T extends Pick<Transaction, 'updatedAt' | 'occurredOn'>,
>(transactions: readonly T[], lastRecord: ReconciliationRecord | null): T[] {
  return transactions.filter((transaction) =>
    isTransactionAfterReconciliation(transaction, lastRecord)
  );
}

/** 计算最近一次对账距当前时刻的整天数（向下取整，非负；非法时间返回 null） */
export function computeDaysSinceReconciliation(
  checkedAtIso: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!checkedAtIso) return null;
  const ts = Date.parse(checkedAtIso);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
}
