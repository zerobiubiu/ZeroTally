/**
 * 周期账单按顺序扣款纯规则：
 * - 单账户模式（single / 缺省）：仅从主账户扣款，不拦截余额（兼容历史行为）；
 * - 顺序扣款模式（ordered）：按配置顺序寻找第一个余额/可用额度足够整笔扣款的账户，不拆分多笔；
 * - 信用账户设额度时按可用额度（creditLimitCents + balanceCents）判定，未设额度视为可用兜底；
 * - 所有有效候选账户均不足时拒绝入账，提示充值后再记。
 */
import { normalizeCurrencyCode } from '../../shared/currency/currency';
import type { Account } from '../accounts/types';
import { checkAccountTransactionRestriction } from '../transactions/rules';
import type { RecurringPlan } from './types';

export const ALL_ACCOUNTS_INSUFFICIENT_MESSAGE = '所有扣款账户余额不足，请充值后再入账';
export const NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE = '扣款账户均已归档或不可用，请重新配置';
export const MANUAL_ACCOUNT_REQUIRED_MESSAGE = '请选择本次扣款账户';

/** 去重并过滤空 ID，返回合法顺位列表 */
export function normalizeDeductAccountIds(
  ids: readonly string[] | undefined,
  fallbackAccountId: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids ?? []) {
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  if (out.length === 0 && fallbackAccountId.trim()) {
    out.push(fallbackAccountId.trim());
  }
  return out;
}

/** 读取计划生效的候选取款账户 ID 列表（manual 模式无预设账户返回空数组） */
export function getEffectiveDeductAccountIds(
  plan: Pick<RecurringPlan, 'accountId' | 'deductMode' | 'deductAccountIds'>
): string[] {
  if (plan.deductMode === 'manual') {
    return [];
  }
  if (plan.deductMode === 'ordered') {
    return normalizeDeductAccountIds(plan.deductAccountIds, plan.accountId);
  }
  return plan.accountId ? [plan.accountId] : [];
}

/** 计算账户当前可用于整笔扣款的金额（分）；返回 null 表示无额度上限限制（信用账户未设额度） */
export function getAccountAvailableDebitCents(
  account: Pick<Account, 'kind' | 'balanceCents' | 'creditLimitCents'>
): number | null {
  if (account.kind === 'liability') {
    if (account.creditLimitCents !== null && account.creditLimitCents > 0) {
      return Math.max(0, account.creditLimitCents + account.balanceCents);
    }
    return null;
  }
  return account.balanceCents;
}

/** 判断账户是否够扣整笔金额 */
export function isAccountSufficientForDebit(
  account: Pick<Account, 'kind' | 'balanceCents' | 'creditLimitCents'>,
  amountCents: number
): boolean {
  const available = getAccountAvailableDebitCents(account);
  if (available === null) {
    return true;
  }
  return available >= amountCents;
}

export interface ResolvedDebitAccount {
  account: Account;
  /** 是否因前序账户余额不足而自动切换到了后续账户 */
  switched: boolean;
  /** 切换前首位有效账户名称（仅 switched=true 时用于提示） */
  switchedFromName: string | null;
}

/**
 * 解析本次周期支出/房贷的实际扣款账户。
 * - manual 模式必须由用户当场传入 overrideAccountId；
 * - single 模式直接返回主账户（保持兼容，允许负余额）；
 * - ordered 模式逐一检查候选账户，全部不足时抛错阻断入账。
 */
export function resolveOrderedDebitAccount(params: {
  plan: Pick<RecurringPlan, 'accountId' | 'deductMode' | 'deductAccountIds'>;
  amountCents: number;
  accountsById: ReadonlyMap<string, Account>;
  overrideAccountId?: string;
}): ResolvedDebitAccount {
  const { plan, amountCents, accountsById, overrideAccountId } = params;

  if (plan.deductMode === 'manual') {
    const chosenId = overrideAccountId?.trim() ?? '';
    if (!chosenId) {
      throw new Error(MANUAL_ACCOUNT_REQUIRED_MESSAGE);
    }
    const chosen = accountsById.get(chosenId);
    if (!chosen || chosen.isArchived || !chosen.isSelectable) {
      throw new Error(NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE);
    }
    const restriction = checkAccountTransactionRestriction({
      templateType: chosen.templateType,
      accountName: chosen.name,
      txType: 'expense',
      role: 'account',
    });
    if (restriction) {
      throw new Error(restriction);
    }
    return { account: chosen, switched: false, switchedFromName: null };
  }

  if (plan.deductMode !== 'ordered') {
    const primary = accountsById.get(plan.accountId);
    if (!primary || primary.isArchived) {
      throw new Error(NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE);
    }
    return { account: primary, switched: false, switchedFromName: null };
  }

  const orderedIds = getEffectiveDeductAccountIds(plan);
  const firstCandidate = accountsById.get(orderedIds[0] ?? '');
  const baseCurrency = firstCandidate ? normalizeCurrencyCode(firstCandidate.currency) : null;

  let firstValidAccount: Account | null = null;
  for (const id of orderedIds) {
    const acc = accountsById.get(id);
    if (!acc || acc.isArchived || !acc.isSelectable) {
      continue;
    }
    if (baseCurrency && normalizeCurrencyCode(acc.currency) !== baseCurrency) {
      continue;
    }
    const restriction = checkAccountTransactionRestriction({
      templateType: acc.templateType,
      accountName: acc.name,
      txType: 'expense',
      role: 'account',
    });
    if (restriction) {
      continue;
    }
    if (!firstValidAccount) {
      firstValidAccount = acc;
    }
    if (isAccountSufficientForDebit(acc, amountCents)) {
      const switched = firstValidAccount.id !== acc.id;
      return {
        account: acc,
        switched,
        switchedFromName: switched ? firstValidAccount.name : null,
      };
    }
  }

  if (!firstValidAccount) {
    throw new Error(NO_AVAILABLE_DEDUCT_ACCOUNT_MESSAGE);
  }
  throw new Error(ALL_ACCOUNTS_INSUFFICIENT_MESSAGE);
}

/** 格式化卡片副标题中的扣款顺位摘要 */
export function formatDeductOrderSummary(
  plan: Pick<RecurringPlan, 'accountId' | 'deductMode' | 'deductAccountIds'>,
  accountsById: ReadonlyMap<string, Pick<Account, 'name'>>
): string {
  if (plan.deductMode === 'manual') {
    return '扣款：每次手动选';
  }
  const ids = getEffectiveDeductAccountIds(plan);
  if (plan.deductMode !== 'ordered' || ids.length <= 1) {
    return accountsById.get(plan.accountId)?.name ?? '未选账户';
  }
  const names = ids.map((id) => accountsById.get(id)?.name ?? '已删除');
  if (names.length <= 2) {
    return `顺位：${names.join(' → ')}`;
  }
  return `顺位：${names[0]} → ${names[1]} 等 ${names.length} 户`;
}
