/**
 * 记账金额键盘表达式规则：
 * - 输入仅由数字、小数点与「+ / -」组成，每个操作数最多两位小数、整数部分最多 9 位；
 * - 求值时逐个操作数经 money.ts 解析为整数「分」再加减，杜绝浮点误差。
 */
import {
  getCurrencyDecimals,
  truncateExcessCurrencyDecimals,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { centsToInputString, parseYuanToCents } from '../../shared/money/money';

export type AmountOperator = '+' | '-';
export type AmountKey =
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
  | AmountOperator
  | 'backspace';

const MAX_INTEGER_DIGITS = 9;

function isOperator(char: string | undefined): char is AmountOperator {
  return char === '+' || char === '-';
}

function currentOperand(expr: string): string {
  const lastOp = Math.max(expr.lastIndexOf('+'), expr.lastIndexOf('-'));
  return expr.slice(lastOp + 1);
}

/** 根据按键返回新的表达式文本；非法输入（如超出该币种小数位）原样返回 */
export function applyAmountKey(
  expr: string,
  key: AmountKey,
  currency: CurrencyCode = 'CNY'
): string {
  const decimals = getCurrencyDecimals(currency);
  if (key === 'backspace') {
    return expr.slice(0, -1);
  }

  if (isOperator(key)) {
    if (expr === '') {
      return expr;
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

/** 是否存在待计算的运算（至少一个运算符两侧都有数字） */
export function hasPendingOperation(expr: string): boolean {
  return /\d[+-]\d/.test(expr);
}

/** 求值为整数「分」（可能为负）；空表达式或非法操作数返回 null */
export function evaluateAmountExpression(
  expr: string,
  currency: CurrencyCode = 'CNY'
): number | null {
  const trimmed = isOperator(expr.at(-1)) ? expr.slice(0, -1) : expr;
  if (trimmed === '') {
    return null;
  }

  let total = 0;
  let sign = 1;
  for (const token of trimmed.split(/([+-])/)) {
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
  return total;
}

/** 把计算结果写回为可继续编辑的表达式文本 */
export function centsToAmountExpression(cents: number, currency: CurrencyCode = 'CNY'): string {
  return cents > 0 ? centsToInputString(cents, currency) : '';
}

/**
 * 切换账户币种后规整表达式：逐个操作数截断超出新币种小数位的尾数，
 * 避免旧币种小数（如 JPY 无小数）残留导致整条表达式无法求值。
 */
export function sanitizeAmountExpressionForCurrency(
  expr: string,
  currency: CurrencyCode
): string {
  if (!expr) {
    return expr;
  }
  const decimals = getCurrencyDecimals(currency);
  return expr.replace(/\d+(?:\.\d*)?|\.\d+/g, (rawOperand) => {
    const operand = rawOperand.startsWith('.') ? `0${rawOperand}` : rawOperand;
    if (decimals === 0) {
      const dotIndex = operand.indexOf('.');
      const intPart = dotIndex >= 0 ? operand.slice(0, dotIndex) : operand;
      return intPart === '' ? '0' : intPart;
    }
    return truncateExcessCurrencyDecimals(operand, currency);
  });
}
