import type { SqlExecutor } from '../../../db/types';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import { getTodayIsoDate } from '../../../shared/date/date';
import { convertMinorUnits } from '../../../shared/currency/currency';
import { createId } from '../../../shared/id/id';
import { formatCentsPlain, MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import { findAccountById, setAccountBalanceExact } from '../../accounts/repository';
import { validateAccountBalanceCents } from '../../accounts/rules';
import type { Account } from '../../accounts/types';
import { findCategories, findCategoryById } from '../../categories/repository';
import { insertTransactionRow } from '../repository';
import { checkAccountTransactionRestriction, resolveTransactionCurrency } from '../rules';
import type { Transaction } from '../types';
import {
  transactionLogSnapshot,
  advanceInterestStart,
  loadTransactionCurrencyContext,
  resolveExchangeRateToBase,
} from './shared';

export interface SettleAccountBalanceOptions {
  /** 是否同步生成一条平账收支记录（默认 false，仅调整账户余额不生成明细） */
  generateRecord?: boolean;
  /** 生成平账记录时的归属分类；缺省自动落到「其他收入 / 其他支出」 */
  categoryId?: string;
  /** 本次平账为利息入账：同事务顺延计息起点 */
  interestPosting?: boolean;
}

/**
 * 平账与利息入账统一编排：将账户净余额修改为目标值并返回差额。
 * 默认仅更新账户余额（不写入任何流水记录）；勾选「生成平账记录」且差额非零时，
 * 在同一 SQLite 事务内追加一条带分类的 income / expense 流水并遵循模板交易限制。
 */
export async function settleAccountBalance(
  db: SqlExecutor,
  id: string,
  targetBalanceCents: number,
  options?: SettleAccountBalanceOptions
): Promise<{ account: Account; deltaCents: number; record: Transaction | null }> {
  let beforeBalanceCents: number | null = null;
  let afterBalanceCents: number | null = null;
  let deltaCents = 0;
  let generatedRecord: Transaction | null = null;
  let interestStart: { before: string | null; after: string } | null = null;

  return traceWriteOperation({
    module: 'accounts',
    event: 'balance_settled',
    message: options?.interestPosting ? '利息入账更新余额' : '平账账户余额',
    context: () => ({
      input: { accountId: id, targetBalanceCents, ...options },
      before: { accountId: id, balanceCents: beforeBalanceCents },
      after: { accountId: id, balanceCents: afterBalanceCents },
      deltaCents,
      interestStart,
      generatedRecord: generatedRecord ? transactionLogSnapshot(generatedRecord) : null,
    }),
    run: async (step) =>
      db.withTransaction(async (tx) => {
        const validated = validateAccountBalanceCents(targetBalanceCents);
        const existing = await findAccountById(tx, id);
        if (!existing) {
          throw new Error('账户不存在');
        }
        if (existing.isArchived) {
          throw new Error('已归档账户不可平账，请先恢复归档');
        }
        beforeBalanceCents = existing.balanceCents;
        deltaCents = validated - existing.balanceCents;
        step('读取账户快照', { accountId: id, balanceCents: existing.balanceCents, deltaCents });
        const now = new Date().toISOString();

        let record: Transaction | null = null;
        if (options?.generateRecord && deltaCents !== 0) {
          if (Math.abs(deltaCents) > MAX_AMOUNT_CENTS) {
            throw new Error(
              '平账差额超出单笔交易金额上限，请取消勾选「生成平账记录」后直接调整余额'
            );
          }
          const type = deltaCents > 0 ? 'income' : 'expense';
          const restriction = checkAccountTransactionRestriction({
            templateType: existing.templateType,
            accountName: existing.name,
            txType: type,
            role: 'account',
          });
          if (restriction) {
            throw new Error(restriction);
          }
          let categoryId = options.categoryId ?? null;
          if (categoryId) {
            const category = await findCategoryById(tx, categoryId);
            if (!category || category.isArchived || category.type !== type) {
              throw new Error('所选平账分类不可用');
            }
          } else {
            const fallbackId = type === 'income' ? 'cat_inc_other' : 'cat_exp_other';
            const categories = await findCategories(tx, { type });
            categoryId =
              categories.find((c) => c.id === fallbackId)?.id ??
              categories.find((c) => c.parentId === null)?.id ??
              null;
            if (!categoryId) {
              throw new Error('缺少可用的收入 / 支出分类，无法生成平账记录');
            }
          }

          const currencyContext = await loadTransactionCurrencyContext(tx);
          const currency = resolveTransactionCurrency(existing);
          const exchangeRate = resolveExchangeRateToBase(currencyContext, currency);
          const baseAmountMinor = convertMinorUnits(
            Math.abs(deltaCents),
            currency,
            currencyContext.baseCurrency,
            exchangeRate
          );
          record = {
            id: createId('tx'),
            type,
            amountCents: Math.abs(deltaCents),
            currency,
            exchangeRate,
            baseAmountMinor,
            toAmountMinor: null,
            categoryId,
            accountId: id,
            toAccountId: null,
            refundOfId: null,
            feeOfId: null,
            cycleStatementDate: null,
            counterparty: '',
            adjustmentKind: null,
            adjustmentDeltaCents: null,
            balanceBeforeCents: null,
            balanceAfterCents: null,
            occurredOn: getTodayIsoDate(),
            note: `平账(${formatCentsPlain(existing.balanceCents, true, currency)} ~ ${formatCentsPlain(validated, true, currency)})`,
            createdAt: now,
            updatedAt: now,
          };
          await insertTransactionRow(tx, record);
          step('生成平账记录', {
            transactionId: record.id,
            type: record.type,
            amountCents: record.amountCents,
            categoryId,
          });
        }
        generatedRecord = record;

        await setAccountBalanceExact(tx, id, validated, now);
        step('写入目标余额', { targetBalanceCents: validated });
        if (options?.interestPosting) {
          interestStart = await advanceInterestStart(tx, existing, now);
          step('顺延计息起点', interestStart);
        }
        const updated = await findAccountById(tx, id);
        if (!updated) {
          throw new Error('平账后读取账户失败');
        }
        afterBalanceCents = updated.balanceCents;
        return { account: updated, deltaCents, record };
      }),
  });
}
