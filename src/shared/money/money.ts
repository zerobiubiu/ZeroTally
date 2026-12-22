/**
 * 金额解析与格式化权威模块（兼容既有 CNY 默认调用）。
 * 约定：系统内部统一使用整数最小货币单位（minor units；CNY/USD 等 2 位小数币种即「分」，JPY/KRW 为 0 位）
 * 表示金额，杜绝浮点运算精度误差；多币种能力见 shared/currency/currency.ts。
 */
import {
  MAX_AMOUNT_MINOR,
  formatCompactCurrency,
  formatCurrency,
  formatCurrencyPlain,
  formatSignedCurrency,
  getActiveBaseCurrency,
  minorToInputString,
  normalizePositiveCurrencyInput,
  parseCurrencyInputToMinor,
  parseSignedCurrencyInputToMinor,
  truncateExcessCurrencyDecimals,
  type CurrencyCode,
  type PositiveCurrencyInputResult,
} from '../currency/currency';

export { MAX_AMOUNT_MINOR };
/** 单笔交易最大金额：999,999,999.99（2 位小数币种），确保安全整数范围内不会溢出 */
export const MAX_AMOUNT_CENTS = MAX_AMOUNT_MINOR;

/** 默认币种符号（CNY） */
export const CURRENCY_SYMBOL = '¥';

export type PositiveAmountInputResult = PositiveCurrencyInputResult;

/** 输入过程中即时截断超过该币种小数位的多余小数位 */
export function truncateExcessDecimalsInput(
  raw: string,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return truncateExcessCurrencyDecimals(raw, currency);
}

/** 输入完成后的正数金额自动规整与合法性校验（字段 cents 沿用既有契约，为币种最小单位） */
export function normalizePositiveAmountInput(
  raw: string,
  currency: CurrencyCode = getActiveBaseCurrency()
): PositiveAmountInputResult {
  return normalizePositiveCurrencyInput(raw, currency);
}

/** 将用户输入的金额文本解析为非负整数最小单位；非法输入返回 null */
export function parseYuanToCents(
  raw: string,
  currency: CurrencyCode = getActiveBaseCurrency()
): number | null {
  return parseCurrencyInputToMinor(raw, currency);
}

/** 将用户输入的允许带负号的金额文本解析为整数最小单位（适用于余额平账场景） */
export function parseSignedYuanToCents(
  raw: string,
  currency: CurrencyCode = getActiveBaseCurrency()
): number | null {
  return parseSignedCurrencyInputToMinor(raw, currency);
}

/** 将整数最小单位格式化为不含货币符号的金额文本（如 123456 CNY -> "1,234.56"） */
export function formatCentsPlain(
  cents: number,
  withGrouping = true,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return formatCurrencyPlain(cents, currency, withGrouping);
}

/** 将整数最小单位格式化为带货币符号金额（如 12345 CNY -> "¥123.45"，-5000 USD -> "-$50.00"） */
export function formatCentsToYuan(
  cents: number,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return formatCurrency(cents, currency);
}

/** 将交易金额格式化为显式带符号文本（不单靠颜色传递语义） */
export function formatTransactionAmount(
  type: 'expense' | 'income' | 'transfer' | 'refund' | 'repayment' | 'adjustment',
  amountCents: number,
  adjustmentDeltaCents?: number | null,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return formatSignedCurrency(type, amountCents, currency, adjustmentDeltaCents);
}

/** 将整数最小单位转为表单初始输入文本（无千分位，去多余尾部零更便于编辑） */
export function centsToInputString(
  cents: number,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return minorToInputString(cents, currency);
}

/** 紧凑金额：整数主单位省略小数，否则保留标准小数位 */
export function formatCompactCurrencyAmount(
  cents: number,
  currency: CurrencyCode = getActiveBaseCurrency()
): string {
  return formatCompactCurrency(cents, currency);
}
