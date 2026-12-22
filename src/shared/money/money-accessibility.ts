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
 * - 「****」→「金额已隐藏」；
 * - 其他币种可通过 unit 传入中文单位（如「美元」）。
 */
const SYMBOL_UNIT_PAIRS: readonly [string, string][] = [
  ['JP¥', '日元'],
  ['HK$', '港币'],
  ['A$', '澳元'],
  ['C$', '加元'],
  ['S$', '新加坡元'],
  ['NT$', '新台币'],
  ['NZ$', '新西兰元'],
  ['MOP$', '澳门元'],
  ['CHF', '瑞士法郎'],
  ['RM', '马来西亚林吉特'],
  ['$', '美元'],
  ['€', '欧元'],
  ['£', '英镑'],
  ['₩', '韩元'],
  ['฿', '泰铢'],
  ['¥', '元'],
];

export function buildMoneyAccessibilityLabel(
  formatted: string,
  kind: MoneyAccessibilityKind = 'amount',
  unit?: string
): string {
  const trimmed = formatted.trim();
  if (trimmed === '****') {
    return '金额已隐藏';
  }
  const match = trimmed.match(/\d[\d,]*(?:\.\d+)?/);
  if (!match) {
    return trimmed;
  }
  const isNegative = trimmed.startsWith('-');
  const isPositive = trimmed.startsWith('+');
  const numberText = match[0].replace(/,/g, '');
  const resolvedUnit =
    unit ?? SYMBOL_UNIT_PAIRS.find(([symbol]) => trimmed.includes(symbol))?.[1] ?? '元';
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
  return `${prefix} ${numberText} ${resolvedUnit}`;
}
