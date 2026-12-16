export type MoneyAccessibilityKind =
  | 'amount'
  | 'expense'
  | 'income'
  | 'transfer'
  | 'balance';

/**
 * 将带符号格式化金额转为读屏友好中文标签（不单靠颜色传递语义）：
 * - 「-¥28.00」→「支出 28.00 元」；
 * - 「+¥1,200.00」→「收入 1,200.00 元」；
 * - 「****」→「金额已隐藏」。
 */
export function buildMoneyAccessibilityLabel(
  formatted: string,
  kind: MoneyAccessibilityKind = 'amount'
): string {
  const masked = formatted.trim() === '****';
  if (masked) {
    return '金额已隐藏';
  }
  const compact = formatted.replace(/[¥,\s]/g, '');
  const isNegative = compact.startsWith('-');
  const isPositive = compact.startsWith('+');
  const numberText = compact.replace(/^[+-]/, '');
  const prefix =
    kind === 'expense'
      ? '支出'
      : kind === 'income'
        ? '收入'
        : kind === 'transfer'
          ? '转账'
          : kind === 'balance'
            ? '余额'
            : isNegative
              ? '支出'
              : isPositive
                ? '收入'
                : '金额';
  return `${prefix} ${numberText} 元`;
}
