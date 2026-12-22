import type { CurrencyCode } from '../../../shared/currency/currency';
import { parseSignedYuanToCents, parseYuanToCents } from '../../../shared/money/money';
import type { StatementDayRule } from '../types';

export interface ParsedAccountExtraInfo {
  statementDay: number | null;
  statementDayRule: StatementDayRule;
  repaymentDay: number | null;
  creditLimitCents: number | null;
  counterparty: string | null;
  interestRateBp: number | null;
  interestStartDate: string | null;
  depositTermMonths: number | null;
  depositStartDate: string | null;
  reminderDaysBefore: number | null;
}

export interface AccountExtraInfoDraft {
  isCreditTemplate: boolean;
  hasDueDay: boolean;
  showDueReminder: boolean;
  isDebtOrLent: boolean;
  isInvestmentTemplate: boolean;
  hasInterestRate: boolean;
  dueDayLabel: string;
  statementDay: string;
  statementDayRule: StatementDayRule;
  repaymentDay: string;
  creditLimitInput: string;
  interestRateInput: string;
  interestStartDate: string;
  depositTermInput: string;
  depositStartDate: string;
  counterparty: string;
  reminderDaysBefore: number;
  currency?: CurrencyCode;
}

function parseDayOfMonth(raw: string, label: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isInteger(value) || value < 1 || value > 31) {
    throw new Error(`${label}须为 1-31 的整数`);
  }
  return value;
}

/**
 * 模板专属字段解析（空串 → null；非法输入返回中文错误文案）。
 */
export function parseAccountFormExtraInfo(
  draft: AccountExtraInfoDraft
): { ok: true; data: ParsedAccountExtraInfo } | { ok: false; message: string } {
  try {
    let creditLimitCents: number | null = null;
    if (draft.isCreditTemplate && draft.creditLimitInput.trim()) {
      const parsed = parseYuanToCents(draft.creditLimitInput.trim(), draft.currency ?? 'CNY');
      if (parsed === null) {
        throw new Error('信用额度格式无效或超出该币种小数位');
      }
      creditLimitCents = parsed;
    }

    let interestRateBp: number | null = null;
    if (draft.hasInterestRate && draft.interestRateInput.trim()) {
      const percent = Number(draft.interestRateInput.trim());
      if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
        throw new Error('年利率须为 0-100 之间的百分比数字');
      }
      interestRateBp = Math.round(percent * 100);
    }

    let depositTermMonths: number | null = null;
    if (draft.isInvestmentTemplate && draft.depositTermInput.trim()) {
      const value = Number(draft.depositTermInput.trim());
      if (!Number.isInteger(value) || value < 1 || value > 600) {
        throw new Error('存期须为 1-600 的整数月');
      }
      depositTermMonths = value;
    }

    return {
      ok: true,
      data: {
        statementDay: draft.isCreditTemplate
          ? parseDayOfMonth(draft.statementDay, '出账日')
          : null,
        statementDayRule: draft.isCreditTemplate ? draft.statementDayRule : 'next',
        repaymentDay: draft.hasDueDay
          ? parseDayOfMonth(draft.repaymentDay, draft.dueDayLabel)
          : null,
        creditLimitCents,
        counterparty: draft.counterparty.trim() || null,
        interestRateBp,
        interestStartDate: draft.isDebtOrLent ? draft.interestStartDate || null : null,
        depositTermMonths,
        depositStartDate: draft.isInvestmentTemplate ? draft.depositStartDate || null : null,
        reminderDaysBefore: draft.showDueReminder ? draft.reminderDaysBefore : null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '账户信息格式无效',
    };
  }
}

/**
 * 新建态初始余额 / 待还欠款解析为整数分（负债账户录入正数自动存为负数分）。
 */
export function parseAccountInitialBalanceCents(
  initialInput: string,
  isLiability: boolean,
  currency: CurrencyCode = 'CNY'
): { ok: true; cents: number } | { ok: false; message: string } {
  const trimmedInitial = initialInput.trim();
  if (!trimmedInitial) {
    return { ok: true, cents: 0 };
  }
  if (isLiability) {
    const debtCents = parseYuanToCents(trimmedInitial, currency);
    if (debtCents === null) {
      return { ok: false, message: '待还欠款须为非负数字且符合该币种小数位' };
    }
    return { ok: true, cents: debtCents === 0 ? 0 : -debtCents };
  }
  const parsed = parseSignedYuanToCents(trimmedInitial, currency);
  if (parsed === null) {
    return { ok: false, message: '初始余额格式无效或超出该币种小数位' };
  }
  return { ok: true, cents: parsed };
}
