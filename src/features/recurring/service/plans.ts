import type { SqlExecutor } from '../../../db/types';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { createId } from '../../../shared/id/id';
import { findAccountById } from '../../accounts/repository';
import {
  checkAccountTransactionRestriction,
  MAX_TRANSACTION_NOTE_LENGTH,
} from '../../transactions/rules';
import { normalizeDeductAccountIds } from '../deduct-order-rules';
import { MAX_RECURRING_PLAN_NAME_LENGTH } from '../rules';
import type { RecurringPlan } from '../types';
import { listRecurringPlans, saveRecurringPlans } from './store';

export async function upsertRecurringPlan(
  db: SqlExecutor,
  input: Omit<RecurringPlan, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<RecurringPlan> {
  let before: RecurringPlan | null = null;
  let after: RecurringPlan | null = null;
  return traceWriteOperation({
    module: 'recurring',
    event: input.id ? 'plan_updated' : 'plan_created',
    message: input.id ? '更新周期账单计划' : '新增周期账单计划',
    context: () => ({
      input: {
        id: input.id ?? null,
        kind: input.kind,
        name: input.name,
        accountId: input.accountId,
        amountCents: input.amountCents,
        autoPost: input.autoPost,
      },
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const trimmedName = input.name.trim();
        if (!trimmedName) {
          throw new Error('请输入计划名称');
        }
        if (trimmedName.length > MAX_RECURRING_PLAN_NAME_LENGTH) {
          throw new Error(`计划名称不能超过 ${MAX_RECURRING_PLAN_NAME_LENGTH} 个字符`);
        }
        const trimmedNote = (input.note ?? '').trim();
        if (trimmedNote.length > MAX_TRANSACTION_NOTE_LENGTH) {
          throw new Error(`备注不能超过 ${MAX_TRANSACTION_NOTE_LENGTH} 个字符`);
        }
        if (input.monthOfCycle !== undefined && input.monthOfCycle !== null) {
          const maxMonth =
            input.frequency === 'yearly' ? 12 : input.frequency === 'quarterly' ? 3 : 0;
          if (
            maxMonth > 0 &&
            (!Number.isInteger(input.monthOfCycle) ||
              input.monthOfCycle < 1 ||
              input.monthOfCycle > maxMonth)
          ) {
            throw new Error(
              input.frequency === 'yearly'
                ? '年度计划触发月份须为 1~12 的整数'
                : '季度计划触发月份须为 1~3 的整数'
            );
          }
        }

        let resolvedAccountId = input.accountId;
        let resolvedDeductMode: RecurringPlan['deductMode'];
        let resolvedDeductAccountIds: string[] | undefined;
        let resolvedAutoPost = input.autoPost;

        const supportsOrderedDeduct =
          input.kind === 'fixed_expense' || input.kind === 'mortgage';
        if (supportsOrderedDeduct && input.deductMode === 'manual') {
          resolvedAccountId = '';
          resolvedDeductMode = 'manual';
          resolvedDeductAccountIds = undefined;
          resolvedAutoPost = false;
        } else if (supportsOrderedDeduct && input.deductMode === 'ordered') {
          const orderedIds = normalizeDeductAccountIds(input.deductAccountIds, input.accountId);
          if (orderedIds.length === 0) {
            throw new Error('请至少选择一个扣款账户');
          }
          const primaryCurrency = normalizeCurrencyCode(
            (await findAccountById(tx, orderedIds[0]!))?.currency
          );
          for (const id of orderedIds) {
            const candidate = await findAccountById(tx, id);
            if (!candidate || candidate.isArchived) {
              throw new Error('所选扣款账户不存在或已归档');
            }
            if (!candidate.isSelectable) {
              throw new Error(`账户「${candidate.name}」不可用于记账`);
            }
            const restriction = checkAccountTransactionRestriction({
              templateType: candidate.templateType,
              accountName: candidate.name,
              txType: 'expense',
              role: 'account',
            });
            if (restriction) {
              throw new Error(restriction);
            }
            if (normalizeCurrencyCode(candidate.currency) !== primaryCurrency) {
              throw new Error('顺序扣款账户须与首位账户币种一致');
            }
          }
          resolvedAccountId = orderedIds[0]!;
          resolvedDeductMode = 'ordered';
          resolvedDeductAccountIds = orderedIds;
        } else {
          const account = await findAccountById(tx, input.accountId);
          if (!account || account.isArchived) {
            throw new Error('所选账户不存在或已归档');
          }
          if (input.kind === 'credit_card') {
            if (account.templateType !== 'credit') {
              throw new Error('信用卡账单日历仅支持绑定信用账户');
            }
          } else {
            if (!account.isSelectable) {
              throw new Error('所选账户不可用于记账');
            }
            const restriction = checkAccountTransactionRestriction({
              templateType: account.templateType,
              accountName: account.name,
              txType: input.kind === 'salary' ? 'income' : 'expense',
              role: 'account',
            });
            if (restriction) {
              throw new Error(restriction);
            }
          }
          resolvedAccountId = account.id;
          resolvedDeductMode = supportsOrderedDeduct ? 'single' : undefined;
          resolvedDeductAccountIds = undefined;
        }
        step('校验计划名称与账户约束', {
          kind: input.kind,
          accountId: resolvedAccountId,
          deductMode: resolvedDeductMode ?? 'single',
        });

        const existing = await listRecurringPlans(tx);
        const now = new Date().toISOString();

        if (input.id) {
          const idx = existing.findIndex((p) => p.id === input.id);
          if (idx >= 0) {
            before = existing[idx]!;
            const updated: RecurringPlan = {
              ...existing[idx]!,
              ...input,
              accountId: resolvedAccountId,
              autoPost: resolvedAutoPost,
              ...(resolvedDeductMode ? { deductMode: resolvedDeductMode } : {}),
              name: trimmedName,
              note: trimmedNote,
              updatedAt: now,
            };
            if (resolvedDeductAccountIds) {
              updated.deductAccountIds = resolvedDeductAccountIds;
            } else {
              delete updated.deductAccountIds;
            }
            if (!resolvedDeductMode) {
              delete updated.deductMode;
            }
            // 编辑可能改动房贷本金/期数或金额，旧撤回快照不再可信
            delete updated.lastPosting;
            const next = [...existing];
            next[idx] = updated;
            after = updated;
            await saveRecurringPlans(tx, next, { event: 'plan_updated', mergeInto: step });
            return updated;
          }
        }

        const created: RecurringPlan = {
          ...input,
          accountId: resolvedAccountId,
          autoPost: resolvedAutoPost,
          ...(resolvedDeductMode ? { deductMode: resolvedDeductMode } : {}),
          ...(resolvedDeductAccountIds ? { deductAccountIds: resolvedDeductAccountIds } : {}),
          id: input.id ?? createId('rec'),
          name: trimmedName,
          note: trimmedNote,
          createdAt: now,
          updatedAt: now,
        };
        if (!resolvedDeductAccountIds) {
          delete created.deductAccountIds;
        }
        if (!resolvedDeductMode) {
          delete created.deductMode;
        }
        after = created;
        await saveRecurringPlans(tx, [created, ...existing], {
          event: 'plan_created',
          mergeInto: step,
        });
        return created;
      }),
  });
}

export async function deleteRecurringPlan(db: SqlExecutor, id: string): Promise<void> {
  let before: RecurringPlan | null = null;
  await traceWriteOperation({
    module: 'recurring',
    event: 'plan_deleted',
    message: '删除周期账单计划',
    level: 'warn',
    context: () => ({ input: { id }, ...(before ? { before } : {}) }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const existing = await listRecurringPlans(tx);
        before = existing.find((p) => p.id === id) ?? null;
        step('读取计划快照', { existed: before !== null });
        await saveRecurringPlans(
          tx,
          existing.filter((p) => p.id !== id),
          { event: 'plan_deleted', mergeInto: step }
        );
      }),
  });
}
