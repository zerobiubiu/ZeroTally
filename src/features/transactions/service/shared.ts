import type { SqlExecutor } from '../../../db/types';
import {
  convertMinorUnits,
  isValidExchangeRate,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { createId } from '../../../shared/id/id';
import { MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import { findAccountById } from '../../accounts/repository';
import { depositMaturityDate } from '../../accounts/rules/interest-rules';
import type { Account } from '../../accounts/types';
import { findCategories, findCategoryById } from '../../categories/repository';
import { getCurrencySettings } from '../../currency/service';
import {
  checkAccountTransactionRestriction,
  convertTransactionAmountToBase,
  REPAYMENT_FEE_NOTE,
  resolveTransactionCurrency,
} from '../rules';
import type { BalanceDelta, CreateTransactionInput, Transaction } from '../types';

export interface TransactionCurrencyContext {
  baseCurrency: CurrencyCode;
  effectiveRates: Record<string, number>;
}

/** 读取当前基准货币与有效汇率表（交易写入时统一解析汇率快照） */
export async function loadTransactionCurrencyContext(
  db: SqlExecutor
): Promise<TransactionCurrencyContext> {
  const settings = await getCurrencySettings(db);
  return { baseCurrency: settings.baseCurrency, effectiveRates: settings.effectiveRates };
}

/** 解析交易时汇率：1 原币 = X 基准币；原币即基准币恒为 1，缺省取当前有效汇率，可手动指定 */
export function resolveExchangeRateToBase(
  ctx: TransactionCurrencyContext,
  currency: CurrencyCode,
  explicitRate?: number
): number {
  if (currency === ctx.baseCurrency) {
    return 1;
  }
  if (explicitRate !== undefined) {
    if (!isValidExchangeRate(explicitRate)) {
      throw new Error('汇率无效，请输入大于 0 的有效汇率');
    }
    return explicitRate;
  }
  const rate = rateToBaseFromRatesPerBase(ctx.effectiveRates, ctx.baseCurrency, currency);
  if (rate === null) {
    throw new Error(`缺少 ${currency} 汇率，请先刷新汇率或手动填写`);
  }
  return rate;
}

/**
 * 解析转账/还款对端金额：
 * - 同币种必须与源金额一致；
 * - 跨币种显式提供时校验范围，否则按 1 源币 = sourceRateToBase / targetRateToBase 对端币种自动换算。
 */
export function resolveCounterAmountMinor(params: {
  ctx: TransactionCurrencyContext;
  sourceCurrency: CurrencyCode;
  targetCurrency: CurrencyCode;
  sourceAmountMinor: number;
  sourceRateToBase: number;
  explicit?: number;
}): number {
  const { ctx, sourceCurrency, targetCurrency, sourceAmountMinor, sourceRateToBase, explicit } =
    params;
  if (sourceCurrency === targetCurrency) {
    if (explicit !== undefined && explicit !== sourceAmountMinor) {
      throw new Error('同币种转账/还款金额必须一致');
    }
    return sourceAmountMinor;
  }
  if (explicit !== undefined) {
    if (
      !Number.isSafeInteger(explicit) ||
      explicit <= 0 ||
      explicit > MAX_AMOUNT_CENTS
    ) {
      throw new Error('对端金额无效');
    }
    return explicit;
  }
  const targetRate = rateToBaseFromRatesPerBase(
    ctx.effectiveRates,
    ctx.baseCurrency,
    targetCurrency
  );
  if (targetRate === null) {
    throw new Error(`缺少 ${targetCurrency} 汇率，请先刷新汇率或手动填写`);
  }
  const converted = convertMinorUnits(
    sourceAmountMinor,
    sourceCurrency,
    targetCurrency,
    sourceRateToBase / targetRate
  );
  if (converted <= 0) {
    throw new Error('金额过小，无法换算为对端币种金额');
  }
  if (converted > MAX_AMOUNT_CENTS) {
    throw new Error('换算后的对端金额超出上限');
  }
  return converted;
}

export async function verifyTransactionReferences(
  tx: SqlExecutor,
  input: CreateTransactionInput,
  existing?: Transaction
): Promise<{ sourceAccount: Account; targetAccount: Account | null }> {
  const sourceAccount = await findAccountById(tx, input.accountId);
  if (!sourceAccount) {
    throw new Error('所选账户不存在');
  }
  const keepingOldSource = existing && existing.accountId === input.accountId;
  if (sourceAccount.isArchived && !keepingOldSource) {
    throw new Error(`账户「${sourceAccount.name}」已归档，无法用于新账目`);
  }
  const allowUnselectableLentCollect =
    input.type === 'transfer' &&
    sourceAccount.templateType === 'lent' &&
    sourceAccount.balanceCents > 0;
  if (!sourceAccount.isSelectable && !keepingOldSource && !allowUnselectableLentCollect) {
    throw new Error(`账户「${sourceAccount.name}」已设为不可选，无法用于新账目`);
  }
  // 升级前已存在的限制外账目（如投资账户支出）允许原账户原类型继续编辑
  const sourceRestriction =
    keepingOldSource && existing.type === input.type
      ? null
      : checkAccountTransactionRestriction({
          templateType: sourceAccount.templateType,
          accountName: sourceAccount.name,
          txType: input.type,
          role: 'account',
        });
  if (sourceRestriction) {
    throw new Error(sourceRestriction);
  }

  if (input.type === 'transfer') {
    const targetAccount = await findAccountById(tx, input.toAccountId!);
    if (!targetAccount) {
      throw new Error('所选转入账户不存在');
    }
    const keepingOldTarget = existing && existing.toAccountId === input.toAccountId;
    if (targetAccount.isArchived && !keepingOldTarget) {
      throw new Error(`转入账户「${targetAccount.name}」已归档，无法转入`);
    }
    const allowUnselectableDebtRepay =
      targetAccount.templateType === 'debt' && targetAccount.balanceCents < 0;
    if (!targetAccount.isSelectable && !keepingOldTarget && !allowUnselectableDebtRepay) {
      throw new Error(`转入账户「${targetAccount.name}」已设为不可选，无法转入`);
    }
    const targetRestriction = checkAccountTransactionRestriction({
      templateType: targetAccount.templateType,
      accountName: targetAccount.name,
      txType: 'transfer',
      role: 'transferTarget',
    });
    if (targetRestriction) {
      throw new Error(targetRestriction);
    }
    return { sourceAccount, targetAccount };
  }

  const category = await findCategoryById(tx, input.categoryId!);
  if (!category) {
    throw new Error('所选分类不存在');
  }
  if (category.type !== input.type) {
    throw new Error('分类类型与当前记账类型不匹配');
  }
  const keepingOldCategory = existing && existing.categoryId === input.categoryId;
  if (category.isArchived && !keepingOldCategory) {
    throw new Error(`分类「${category.name}」已停用，请改选其他分类`);
  }
  return { sourceAccount, targetAccount: null };
}

/** 诊断快照：账目写操作前后状态（含备注，保证只改备注也能追溯；文本由诊断引擎遮罩敏感内容） */
export function transactionLogSnapshot(record: Transaction): Record<string, unknown> {
  return {
    id: record.id,
    type: record.type,
    amountCents: record.amountCents,
    currency: resolveTransactionCurrency(record),
    exchangeRate: record.exchangeRate ?? 1,
    baseAmountMinor: record.baseAmountMinor ?? record.amountCents,
    toAmountMinor: record.toAmountMinor ?? null,
    categoryId: record.categoryId,
    accountId: record.accountId,
    toAccountId: record.toAccountId,
    refundOfId: record.refundOfId,
    feeOfId: record.feeOfId,
    cycleStatementDate: record.cycleStatementDate,
    counterparty: record.counterparty,
    ...(record.type === 'adjustment'
      ? {
          adjustmentKind: record.adjustmentKind,
          adjustmentDeltaCents: record.adjustmentDeltaCents,
          balanceBeforeCents: record.balanceBeforeCents,
          balanceAfterCents: record.balanceAfterCents,
        }
      : {}),
    occurredOn: record.occurredOn,
    note: record.note,
  };
}

/**
 * 事务内读取受影响账户余额快照（按增量顺序，供 before / after 成对入日志）。
 * 返回扁平原始值数组 [accountId, balanceCents, accountId, balanceCents, ...]：
 */
export async function readBalanceSnapshots(
  tx: SqlExecutor,
  deltas: readonly BalanceDelta[]
): Promise<(string | number | null)[]> {
  const snapshots: (string | number | null)[] = [];
  for (const delta of deltas) {
    const account = await findAccountById(tx, delta.accountId);
    snapshots.push(delta.accountId, account?.balanceCents ?? null);
  }
  return snapshots;
}

/** 手续费是一笔真实支出，付款账户须允许支出（投资理财账户不可） */
export function assertFeeSourceAllowed(source: Account): void {
  const restriction = checkAccountTransactionRestriction({
    templateType: source.templateType,
    accountName: source.name,
    txType: 'expense',
    role: 'account',
  });
  if (restriction) {
    throw new Error(`手续费无法从该账户支出：${restriction}`);
  }
}

export async function buildFeeRecord(
  tx: SqlExecutor,
  repayment: Transaction,
  sourceAccount: Account,
  feeCents: number,
  now: string,
  ctx: TransactionCurrencyContext
): Promise<Transaction> {
  const categoryId = await resolveFeeCategoryId(tx);
  if (!categoryId) {
    throw new Error('缺少可用的支出分类，无法记录手续费');
  }
  const currency = resolveTransactionCurrency(sourceAccount);
  const exchangeRate = resolveExchangeRateToBase(ctx, currency);
  const baseAmountMinor = convertTransactionAmountToBase(
    feeCents,
    currency,
    ctx.baseCurrency,
    exchangeRate
  );
  return {
    id: createId('tx'),
    type: 'expense',
    amountCents: feeCents,
    currency,
    exchangeRate,
    baseAmountMinor,
    toAmountMinor: null,
    categoryId,
    accountId: sourceAccount.id,
    toAccountId: null,
    refundOfId: null,
    feeOfId: repayment.id,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: null,
    adjustmentDeltaCents: null,
    balanceBeforeCents: null,
    balanceAfterCents: null,
    occurredOn: repayment.occurredOn,
    note: REPAYMENT_FEE_NOTE,
    createdAt: now,
    updatedAt: now,
  };
}

/** 利息入账后顺延计息起点：欠款 / 借出到次日，固定存款到到期日（同条件续存） */
export async function advanceInterestStart(
  tx: SqlExecutor,
  account: Account,
  now: string
): Promise<{ before: string | null; after: string }> {
  if (account.templateType === 'debt' || account.templateType === 'lent') {
    const after = shiftIsoDate(getTodayIsoDate(), 1);
    await tx.run('UPDATE accounts SET interest_start_date = ?, updated_at = ? WHERE id = ?', [
      after,
      now,
      account.id,
    ]);
    return { before: account.interestStartDate, after };
  }
  if (account.depositStartDate && account.depositTermMonths) {
    const after = depositMaturityDate(account.depositStartDate, account.depositTermMonths);
    if (after > getTodayIsoDate()) {
      throw new Error('存款尚未到期，不能入账到期利息');
    }
    await tx.run('UPDATE accounts SET deposit_start_date = ?, updated_at = ? WHERE id = ?', [
      after,
      now,
      account.id,
    ]);
    return { before: account.depositStartDate, after };
  }
  throw new Error('该账户不支持利息入账');
}

/** 手续费流水归属分类：优先「其他支出」，缺省回落任意可用支出一级分类（与平账记录同口径） */
export async function resolveFeeCategoryId(tx: SqlExecutor): Promise<string | null> {
  const categories = await findCategories(tx, { type: 'expense' });
  return (
    categories.find((c) => c.id === 'cat_exp_other')?.id ??
    categories.find((c) => c.parentId === null)?.id ??
    null
  );
}
