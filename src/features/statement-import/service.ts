import type { SqlExecutor } from '../../db/types';
import { isValidIsoDate } from '../../shared/date/date';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import { createId } from '../../shared/id/id';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import { getAppSetting, setAppSetting } from '../settings/repository';
import {
  createTransactionsBatch,
  deleteTransaction,
  getTransactionById,
} from '../transactions/service';
import type { CreateTransactionInput } from '../transactions/types';
import {
  buildStatementRowFingerprint,
  buildStatementTransactionNote,
  fingerprintStoredTransaction,
  parseStatementBatches,
  STATEMENT_BATCHES_SETTING_KEY,
  MAX_STATEMENT_BATCHES,
} from './rules';
import {
  MAX_STATEMENT_ROWS,
  type StatementBatchRecord,
  type StatementCommitRow,
  type StatementSource,
} from './types';
import { MAX_COUNTERPARTY_LENGTH, MAX_TRANSACTION_NOTE_LENGTH } from '../transactions';

export interface StatementImportContext {
  existingFingerprints: string[];
  batches: StatementBatchRecord[];
}

/** 只读读取最近一次账单导入批次（供设置抽屉显示最近导入时间） */
export async function getLatestStatementBatch(
  db: SqlExecutor
): Promise<StatementBatchRecord | null> {
  const batches = parseStatementBatches(await getAppSetting(db, STATEMENT_BATCHES_SETTING_KEY));
  return batches[0] ?? null;
}

/** 读取所选账户的既有收支指纹（查重用）与历史导入批次。 */
export async function loadStatementImportContext(
  db: SqlExecutor,
  accountId: string
): Promise<StatementImportContext> {
  const rows = await db.getAll<{
    occurred_on: string;
    type: string;
    amount_cents: number;
    counterparty: string;
    note: string;
  }>(
    `SELECT occurred_on, type, amount_cents, counterparty, note
     FROM transactions
     WHERE account_id = ? AND type IN ('expense', 'income')`,
    [accountId]
  );
  const existingFingerprints = rows.map((row) =>
    fingerprintStoredTransaction(accountId, {
      occurredOn: row.occurred_on,
      type: row.type,
      amountCents: row.amount_cents,
      counterparty: row.counterparty ?? '',
      note: row.note ?? '',
    })
  );
  const batches = parseStatementBatches(await getAppSetting(db, STATEMENT_BATCHES_SETTING_KEY));
  return { existingFingerprints, batches };
}

/**
 * 将用户确认的账单草稿批量写入账本，并在同一事务内记录导入批次。
 * 默认拒绝与既有批次或本批自身重复的流水；用户明确改选疑似重复项时传入 allowDuplicates=true。
 */
export async function commitStatementImport(
  db: SqlExecutor,
  input: {
    source: StatementSource;
    filename: string;
    accountId: string;
    rows: readonly StatementCommitRow[];
    allowDuplicates?: boolean;
  }
): Promise<{ batch: StatementBatchRecord; transactionCount: number }> {
  const filename = input.filename.trim();
  if (
    input.source !== 'wechat' &&
    input.source !== 'alipay' &&
    input.source !== 'bank'
  ) {
    throw new Error('不支持的账单来源');
  }
  if (!filename || filename.length > 120) {
    throw new Error('账单文件名无效');
  }
  const accountId = input.accountId.trim();
  if (!accountId) throw new Error('请选择入账账户');
  if (input.rows.length === 0) throw new Error('请至少勾选一笔流水');
  if (input.rows.length > MAX_STATEMENT_ROWS) {
    throw new Error(`单次导入最多 ${MAX_STATEMENT_ROWS} 笔流水，请拆分文件后导入`);
  }

  let createdBatch: StatementBatchRecord | null = null;
  let createdCount = 0;

  return traceWriteOperation({
    module: 'transactions',
    event: 'statement_batch_imported',
    message: '导入外部账单流水',
    context: () => ({
      input: {
        source: input.source,
        filename,
        accountId,
        selectedRows: input.rows.length,
        allowDuplicates: Boolean(input.allowDuplicates),
      },
      after: createdBatch,
      transactionCount: createdCount,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const batches = parseStatementBatches(
          await getAppSetting(tx, STATEMENT_BATCHES_SETTING_KEY)
        );
        const activeFingerprints = new Set<string>();
        for (const batch of batches) {
          for (const fingerprint of batch.fingerprints) activeFingerprints.add(fingerprint);
        }
        const existingRows = await tx.getAll<{
          occurred_on: string;
          type: string;
          amount_cents: number;
          counterparty: string;
          note: string;
        }>(
          `SELECT occurred_on, type, amount_cents, counterparty, note
           FROM transactions
           WHERE account_id = ? AND type IN ('expense', 'income')`,
          [accountId]
        );
        const existingFingerprints = new Set(
          existingRows.map((row) =>
            fingerprintStoredTransaction(accountId, {
              occurredOn: row.occurred_on,
              type: row.type,
              amountCents: row.amount_cents,
              counterparty: row.counterparty ?? '',
              note: row.note ?? '',
            })
          )
        );

        const normalized: { input: CreateTransactionInput; fingerprint: string }[] = [];
        const seenSelected = new Set<string>();
        for (let i = 0; i < input.rows.length; i += 1) {
          const row = input.rows[i]!;
          const label = `第 ${i + 1} 笔`;
          if (row.type !== 'expense' && row.type !== 'income') {
            throw new Error(`${label}收支类型无效`);
          }
          if (!isValidIsoDate(row.occurredOn)) {
            throw new Error(`${label}交易日期无效`);
          }
          if (
            !Number.isSafeInteger(row.amountCents) ||
            row.amountCents <= 0 ||
            row.amountCents > MAX_AMOUNT_CENTS
          ) {
            throw new Error(`${label}金额无效或超出上限`);
          }
          const categoryId = (row.categoryId ?? '').trim();
          if (!categoryId) throw new Error(`${label}尚未选择分类`);
          const counterparty = (row.counterparty ?? '').trim();
          if (counterparty.length > MAX_COUNTERPARTY_LENGTH) {
            throw new Error(`${label}交易对方名称超过 ${MAX_COUNTERPARTY_LENGTH} 个字符`);
          }
          const rawNote = (row.note ?? '').trim();
          if (rawNote.length > MAX_TRANSACTION_NOTE_LENGTH) {
            throw new Error(`${label}备注不能超过 ${MAX_TRANSACTION_NOTE_LENGTH} 个字符`);
          }
          const fingerprint = buildStatementRowFingerprint({
            accountId,
            row: {
              occurredOn: row.occurredOn,
              type: row.type,
              amountCents: row.amountCents,
              counterparty,
              note: rawNote,
            },
          });
          if (!input.allowDuplicates) {
            if (activeFingerprints.has(fingerprint)) {
              throw new Error(
                `${label}与已导入批次中的流水重复；如需重复导入，请在预览中明确勾选疑似重复项`
              );
            }
            if (existingFingerprints.has(fingerprint)) {
              throw new Error(
                `${label}与账本中已有流水疑似重复；如需重复入账，请在预览中勾选疑似重复项后重试`
              );
            }
            if (seenSelected.has(fingerprint)) {
              throw new Error(`${label}与本批次其他流水重复；如需重复导入，请勾选疑似重复项后重试`);
            }
            seenSelected.add(fingerprint);
          }
          normalized.push({
            fingerprint,
            input: {
              type: row.type,
              amountCents: row.amountCents,
              categoryId,
              accountId,
              toAccountId: null,
              occurredOn: row.occurredOn,
              counterparty,
              note: buildStatementTransactionNote(counterparty, rawNote),
            },
          });
        }
        step('校验待导入流水与重复项', { count: normalized.length });

        const created = await createTransactionsBatch(
          tx,
          normalized.map((item) => item.input),
          { mergeInto: step }
        );
        const now = new Date().toISOString();
        const batch: StatementBatchRecord = {
          id: createId('stmt'),
          source: input.source,
          filename,
          accountId,
          importedAt: now,
          transactionIds: created.map((item) => item.id),
          fingerprints: normalized.map((item) => item.fingerprint),
          rowCount: created.length,
        };
        const nextBatches = [batch, ...batches].slice(0, MAX_STATEMENT_BATCHES);
        await setAppSetting(
          tx,
          STATEMENT_BATCHES_SETTING_KEY,
          JSON.stringify(nextBatches),
          undefined,
          { silent: true }
        );
        createdBatch = batch;
        createdCount = created.length;
        step('写入导入批次记录', { batchId: batch.id, rowCount: batch.rowCount });
        return { batch, transactionCount: created.length };
      }),
  });
}

/**
 * 安全撤销一个导入批次：先验证批次内仍存在的流水未被编辑，且未被退款/手续费/报销/周期账单引用；
 * 全部通过后在单一事务内删除剩余流水、恢复账户余额并移除批次记录，任意一项不满足则整体拒绝。
 */
export async function undoStatementBatch(
  db: SqlExecutor,
  batchId: string
): Promise<{ removedCount: number; missingCount: number; batch: StatementBatchRecord }> {
  let removedCount = 0;
  let missingCount = 0;
  let targetBatch: StatementBatchRecord | null = null;

  return traceWriteOperation({
    module: 'transactions',
    event: 'statement_batch_revoked',
    message: '撤销账单导入批次',
    level: 'warn',
    context: () => ({
      input: { batchId },
      batch: targetBatch,
      removedCount,
      missingCount,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const batches = parseStatementBatches(
          await getAppSetting(tx, STATEMENT_BATCHES_SETTING_KEY)
        );
        const batch = batches.find((item) => item.id === batchId);
        if (!batch) throw new Error('导入批次不存在或已撤销');
        targetBatch = batch;

        const existingIds: string[] = [];
        for (const id of batch.transactionIds) {
          const txRow = await getTransactionById(tx, id);
          if (!txRow) {
            continue;
          }
          if (
            txRow.accountId !== batch.accountId ||
            (txRow.type !== 'expense' && txRow.type !== 'income')
          ) {
            throw new Error('批次内账目已被改动，无法整体撤销，请手动核对');
          }
          if (txRow.updatedAt !== txRow.createdAt) {
            throw new Error('批次内存在被编辑过的账目，已取消撤销，请手动核对');
          }
          existingIds.push(id);
        }
        step('检查批次内账目未被修改', {
          existingCount: existingIds.length,
          missingCount: batch.transactionIds.length - existingIds.length,
        });

        if (existingIds.length > 0) {
          const placeholders = existingIds.map(() => '?').join(', ');
          const linked = await tx.getFirst<{ count: number }>(
            `SELECT COUNT(*) AS count FROM transactions
             WHERE (refund_of_id IN (${placeholders}) OR fee_of_id IN (${placeholders}))
               AND id NOT IN (${placeholders})`,
            [...existingIds, ...existingIds, ...existingIds]
          );
          if ((linked?.count ?? 0) > 0) {
            throw new Error('批次内账目已被退款或还款手续费关联，已取消撤销，请先处理关联记录');
          }
          const idSet = new Set(existingIds);
          const [reimbursementRaw, recurringRaw] = await Promise.all([
            getAppSetting(tx, 'reimbursement_records_v1'),
            getAppSetting(tx, 'recurring_plans_v1'),
          ]);
          if (reimbursementRaw && [...idSet].some((id) => reimbursementRaw.includes(id))) {
            throw new Error('批次内账目已关联报销记录，已取消撤销，请先处理报销后再试');
          }
          if (recurringRaw && [...idSet].some((id) => recurringRaw.includes(id))) {
            throw new Error('批次内账目已作为周期账单最近入账，已取消撤销，请先在周期账单撤回');
          }
        }

        for (const id of existingIds) {
          await deleteTransaction(tx, id);
        }
        const nextBatches = batches.filter((item) => item.id !== batchId);
        await setAppSetting(tx, STATEMENT_BATCHES_SETTING_KEY, JSON.stringify(nextBatches), undefined, {
          silent: true,
        });
        removedCount = existingIds.length;
        missingCount = batch.transactionIds.length - existingIds.length;
        step('删除批次流水并移除历史记录', {
          removedCount,
          missingCount,
          remainingBatchCount: nextBatches.length,
        });
        return { removedCount, missingCount, batch };
      }),
  });
}
