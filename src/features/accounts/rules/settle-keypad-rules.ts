/**
 * 平账内置计算键盘纯规则（支持 0、正数、资产负余额及加减表达式，零浮点误差）：
 * - 独立归属 accounts 模块，不依赖 transactions 模块，严格守住架构边界；
 * - 资产账户平账支持前导负号（如 -200）与任意加减运算（如 500-600 = -100）；
 * - 负债账户平账输入非负待还欠款（如 0 或 1200+50.5），禁止前导负号。
 */
import { getCurrencyDecimals, type CurrencyCode } from '../../../shared/currency/currency';
import { centsToInputString, MAX_AMOUNT_CENTS, parseYuanToCents } from '../../../shared/money/money';

export type SettleAmountOperator = '+' | '-';
export type SettleAmountKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | SettleAmountOperator
  | 'backspace';

const MAX_INTEGER_DIGITS = 9;

function isOperator(char: string | undefined): char is SettleAmountOperator {
  return char === '+' || char === '-';
}

function currentOperand(expr: string): string {
  const lastOp = Math.max(expr.lastIndexOf('+'), expr.lastIndexOf('-'));
  return expr.slice(lastOp + 1);
}

/**
 * 按键步进状态机：返回更新后的表达式文本，非法输入（如超两位小数或非法负号）原样忽略。
 */
export function applySettleAmountKey(
  expr: string,
  key: SettleAmountKey,
  options: { allowLeadingNegative: boolean; currency?: CurrencyCode }
): string {
  const decimals = getCurrencyDecimals(options.currency ?? 'CNY');
  if (key === 'backspace') {
    return expr.slice(0, -1);
  }

  if (isOperator(key)) {
    if (expr === '') {
      return key === '-' && options.allowLeadingNegative ? '-' : '';
    }
    if (expr === '-') {
      return key === '+' ? '' : '-';
    }
    return isOperator(expr.at(-1)) ? `${expr.slice(0, -1)}${key}` : `${expr}${key}`;
  }

  const operand = currentOperand(expr);

  if (key === '.') {
    if (decimals === 0 || operand.includes('.')) {
      return expr;
    }
    return `${expr}${operand === '' ? '0.' : '.'}`;
  }

  const [intPart = '', decPart] = operand.split('.');
  if (decPart !== undefined) {
    return decPart.length >= decimals ? expr : `${expr}${key}`;
  }
  if (intPart === '0') {
    return `${expr.slice(0, -1)}${key}`;
  }
  if (intPart.length >= MAX_INTEGER_DIGITS) {
    return expr;
  }
  return `${expr}${key}`;
}

/**
 * 是否存在二元加减运算待求值（不含单个前导负号，如 "-200" 视为直接数值而非运算式）。
 */
export function hasPendingSettleOperation(expr: string): boolean {
  return /\d[+-]\d/.test(expr);
}

/**
 * 将平账表达式求值为整数「分」（允许 0 与负数）；空串、仅负号或越界返回 null。
 */
export function evaluateSettleAmountExpression(
  expr: string,
  currency: CurrencyCode = 'CNY'
): number | null {
  let trimmed = expr.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '+') {
    return null;
  }
  if (isOperator(trimmed.at(-1))) {
    trimmed = trimmed.slice(0, -1);
  }
  if (trimmed === '' || trimmed === '-' || trimmed === '+') {
    return null;
  }

  let sign = 1;
  let rest = trimmed;
  if (rest.startsWith('-')) {
    sign = -1;
    rest = rest.slice(1);
  } else if (rest.startsWith('+')) {
    rest = rest.slice(1);
  }

  if (rest === '') {
    return null;
  }

  let total = 0;
  for (const token of rest.split(/([+-])/)) {
    if (token === '+') {
      sign = 1;
    } else if (token === '-') {
      sign = -1;
    } else {
      const cents = parseYuanToCents(token, currency);
      if (cents === null) {
        return null;
      }
      total += sign * cents;
    }
  }

  if (!Number.isSafeInteger(total) || Math.abs(total) > MAX_AMOUNT_CENTS) {
    return null;
  }
  return total;
}

/**
 * 将求值结果（分）回写为可继续编辑的表达式文本（支持 0 与负数）。
 */
export function centsToSettleExpression(cents: number, currency: CurrencyCode = 'CNY'): string {
  if (cents === 0) {
    return '0';
  }
  const absText = centsToInputString(Math.abs(cents), currency);
  return cents < 0 ? `-${absText}` : absText;
}
