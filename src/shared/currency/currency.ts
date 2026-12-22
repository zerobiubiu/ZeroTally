/**
 * 多货币权威元数据、金额解析/格式化与汇率换算（纯函数，独立于 React Native 运行时）。
 * - 金额统一以各币种最小货币单位（minor units）的整数存储：JPY/KRW 0 位、其余常见币种 2 位；
 * - 汇率口径：rateFromTo 表示「1 单位 from 币种 = rateFromTo 单位 to 币种」；
 * - ratesPerBase 口径（接口与缓存）：1 单位基准币种 = ratesPerBase[币种] 单位该币种。
 */

export type CurrencyCode =
  | 'CNY'
  | 'USD'
  | 'HKD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'KRW'
  | 'AUD'
  | 'CAD'
  | 'SGD'
  | 'MYR'
  | 'THB'
  | 'CHF'
  | 'NZD'
  | 'TWD'
  | 'MOP';

export interface CurrencyMeta {
  code: CurrencyCode;
  name: string;
  symbol: string;
  /** 最小货币单位小数位：JPY/KRW 为 0，其余为 2 */
  decimals: number;
}

export const DEFAULT_BASE_CURRENCY: CurrencyCode = 'CNY';

let activeBaseCurrency: CurrencyCode = DEFAULT_BASE_CURRENCY;

/**
 * 设置当前账本基准货币（由 CurrencyProvider 在加载/切换设置时同步），
 * 供大量既有的「默认按基准币展示」格式化/解析调用沿用，避免逐组件透传。
 */
export function setActiveBaseCurrency(currency: CurrencyCode): void {
  activeBaseCurrency = normalizeCurrencyCode(currency);
}

export function getActiveBaseCurrency(): CurrencyCode {
  return activeBaseCurrency;
}

/** 单笔交易最大金额（最小货币单位）：确保安全整数范围内不会溢出 */
export const MAX_AMOUNT_MINOR = 99_999_999_999;

/** 支持的 16 个常用币种（顺序即选择器展示顺序） */
export const SUPPORTED_CURRENCIES: readonly CurrencyMeta[] = [
  { code: 'CNY', name: '人民币', symbol: '¥', decimals: 2 },
  { code: 'USD', name: '美元', symbol: '$', decimals: 2 },
  { code: 'HKD', name: '港币', symbol: 'HK$', decimals: 2 },
  { code: 'EUR', name: '欧元', symbol: '€', decimals: 2 },
  { code: 'GBP', name: '英镑', symbol: '£', decimals: 2 },
  { code: 'JPY', name: '日元', symbol: 'JP¥', decimals: 0 },
  { code: 'KRW', name: '韩元', symbol: '₩', decimals: 0 },
  { code: 'AUD', name: '澳元', symbol: 'A$', decimals: 2 },
  { code: 'CAD', name: '加元', symbol: 'C$', decimals: 2 },
  { code: 'SGD', name: '新加坡元', symbol: 'S$', decimals: 2 },
  { code: 'MYR', name: '马来西亚林吉特', symbol: 'RM', decimals: 2 },
  { code: 'THB', name: '泰铢', symbol: '฿', decimals: 2 },
  { code: 'CHF', name: '瑞士法郎', symbol: 'CHF', decimals: 2 },
  { code: 'NZD', name: '新西兰元', symbol: 'NZ$', decimals: 2 },
  { code: 'TWD', name: '新台币', symbol: 'NT$', decimals: 2 },
  { code: 'MOP', name: '澳门元', symbol: 'MOP$', decimals: 2 },
];

const CURRENCY_META_MAP = new Map<string, CurrencyMeta>(
  SUPPORTED_CURRENCIES.map((meta) => [meta.code, meta])
);

export const CURRENCY_CODES: readonly CurrencyCode[] = SUPPORTED_CURRENCIES.map(
  (meta) => meta.code
);

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && CURRENCY_META_MAP.has(value);
}

/** 解析币种代码；无法识别时回退 CNY（兼容旧备份与旧数据） */
export function normalizeCurrencyCode(
  value: unknown,
  fallback: CurrencyCode = DEFAULT_BASE_CURRENCY
): CurrencyCode {
  return isCurrencyCode(value) ? value : fallback;
}

export function getCurrencyMeta(code: CurrencyCode): CurrencyMeta {
  return CURRENCY_META_MAP.get(code) ?? CURRENCY_META_MAP.get(DEFAULT_BASE_CURRENCY)!;
}

export function getCurrencyDecimals(code: CurrencyCode): number {
  return getCurrencyMeta(code).decimals;
}

function pow10(decimals: number): number {
  return 10 ** decimals;
}

export type PositiveCurrencyInputResult =
  | { kind: 'empty'; normalized: '' }
  | { kind: 'valid'; normalized: string; cents: number }
  | { kind: 'invalid'; reason: string };

const POSITIVE_DRAFT_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/** 输入过程中即时截断超过该币种小数位的多余尾数（直接删除，不四舍五入） */
export function truncateExcessCurrencyDecimals(raw: string, currency: CurrencyCode): string {
  const decimals = getCurrencyDecimals(currency);
  const dotIndex = raw.indexOf('.');
  if (dotIndex < 0) {
    return raw;
  }
  const intPart = raw.slice(0, dotIndex);
  const rest = raw.slice(dotIndex + 1);
  if (decimals === 0) {
    return intPart;
  }
  if (/^\d+$/.test(rest) && rest.length > decimals) {
    return `${intPart}.${rest.slice(0, decimals)}`;
  }
  return raw;
}

/** 将币种金额文本解析为非负整数最小单位；非法输入返回 null */
export function parseCurrencyInputToMinor(raw: string, currency: CurrencyCode): number | null {
  const decimals = getCurrencyDecimals(currency);
  const trimmed = raw.trim().replaceAll(',', '');
  const pattern = decimals === 0 ? /^\d+$/ : new RegExp(`^\\d+(?:\\.\\d{0,${decimals}})?$`);
  if (trimmed.length === 0 || !pattern.test(trimmed)) {
    return null;
  }
  const [integerPart = '0', decimalPart = ''] = trimmed.split('.');
  const normalizedDecimal = decimals === 0 ? '' : decimalPart.padEnd(decimals, '0');
  const factor = pow10(decimals);
  const minor = Number(integerPart) * factor + Number(normalizedDecimal || '0');
  if (!Number.isSafeInteger(minor) || minor < 0 || minor > MAX_AMOUNT_MINOR) {
    return null;
  }
  return minor;
}

/** 解析可带正负号的币种金额文本为整数最小单位 */
export function parseSignedCurrencyInputToMinor(
  raw: string,
  currency: CurrencyCode
): number | null {
  const trimmed = raw.trim().replaceAll(',', '');
  if (trimmed.length === 0) {
    return null;
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative || trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;
  const minor = parseCurrencyInputToMinor(unsigned, currency);
  if (minor === null) {
    return null;
  }
  if (minor === 0) {
    return 0;
  }
  return negative ? -minor : minor;
}

/**
 * 输入完成后的正数金额自动规整与合法性校验（字段名 cents 沿用既有契约，实际为币种最小单位）。
 */
export function normalizePositiveCurrencyInput(
  raw: string,
  currency: CurrencyCode
): PositiveCurrencyInputResult {
  const decimals = getCurrencyDecimals(currency);
  const trimmed = raw.trim().replaceAll(',', '');
  if (trimmed.length === 0) {
    return { kind: 'empty', normalized: '' };
  }
  if (!POSITIVE_DRAFT_PATTERN.test(trimmed)) {
    return { kind: 'invalid', reason: '请输入大于 0 的正数金额' };
  }
  const [rawInt = '', rawDec = ''] = trimmed.split('.');
  const normalizedInt = rawInt.replace(/^0+/, '') || '0';
  const truncatedDec = rawDec.slice(0, decimals);
  const normalized =
    decimals > 0 && truncatedDec.length > 0
      ? `${normalizedInt}.${truncatedDec}`
      : normalizedInt;
  const minor = parseCurrencyInputToMinor(normalized, currency);
  if (minor === null) {
    return { kind: 'invalid', reason: '金额超出系统最大有效范围' };
  }
  if (minor <= 0) {
    return { kind: 'invalid', reason: '请输入大于 0 的正数金额' };
  }
  return { kind: 'valid', normalized, cents: minor };
}

/** 格式化不含货币符号的金额文本（如 123456 -> "1,234.56"；JPY 1234 -> "1,234"） */
export function formatCurrencyPlain(
  minorUnits: number,
  currency: CurrencyCode,
  withGrouping = true
): string {
  const decimals = getCurrencyDecimals(currency);
  const isNegative = minorUnits < 0;
  const abs = Math.abs(Math.trunc(minorUnits));
  const factor = pow10(decimals);
  const major = Math.floor(abs / factor);
  const fraction = abs % factor;

  const majorStr = withGrouping
    ? major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    : major.toString();
  const fractionStr = decimals > 0 ? `.${fraction.toString().padStart(decimals, '0')}` : '';
  return `${isNegative ? '-' : ''}${majorStr}${fractionStr}`;
}

/** 格式化带符号金额（如 12345 CNY -> "¥123.45"，-5000 USD -> "-$50.00"，JPY 1234 -> "JP¥1,234"） */
export function formatCurrency(minorUnits: number, currency: CurrencyCode): string {
  const isNegative = minorUnits < 0;
  const meta = getCurrencyMeta(currency);
  const plain = formatCurrencyPlain(Math.abs(Math.trunc(minorUnits)), currency, true);
  return `${isNegative ? '-' : ''}${meta.symbol}${plain}`;
}

/** 交易金额显式带符号文本（不单靠颜色传递语义） */
export function formatSignedCurrency(
  type: 'expense' | 'income' | 'transfer' | 'refund' | 'repayment' | 'adjustment',
  amountMinor: number,
  currency: CurrencyCode,
  adjustmentDelta?: number | null
): string {
  const symbol = getCurrencyMeta(currency).symbol;
  const plain = formatCurrencyPlain(Math.abs(Math.trunc(amountMinor)), currency, true);
  if (type === 'expense') {
    return `-${symbol}${plain}`;
  }
  if (type === 'income' || type === 'refund') {
    return `+${symbol}${plain}`;
  }
  if (type === 'adjustment') {
    if (typeof adjustmentDelta === 'number' && adjustmentDelta > 0) {
      return `+${symbol}${plain}`;
    }
    if (typeof adjustmentDelta === 'number' && adjustmentDelta < 0) {
      return `-${symbol}${plain}`;
    }
  }
  return `${symbol}${plain}`;
}

/** 最小单位转为易于编辑的表单初始文本（无千分位，去多余尾部零） */
export function minorToInputString(minorUnits: number, currency: CurrencyCode): string {
  const decimals = getCurrencyDecimals(currency);
  const plain = formatCurrencyPlain(minorUnits, currency, false);
  if (decimals === 0) {
    return plain;
  }
  if (plain.endsWith('.00')) {
    return plain.slice(0, -3);
  }
  if (plain.endsWith('0')) {
    return plain.slice(0, -1);
  }
  return plain;
}

/** 紧凑金额：整数主单位省略小数，否则保留标准小数位 */
export function formatCompactCurrency(minorUnits: number, currency: CurrencyCode): string {
  const factor = pow10(getCurrencyDecimals(currency));
  const symbol = getCurrencyMeta(currency).symbol;
  if (Math.abs(minorUnits) % factor === 0) {
    const isNegative = minorUnits < 0;
    const major = Math.abs(Math.trunc(minorUnits)) / factor;
    return `${isNegative ? '-' : ''}${symbol}${major
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }
  return formatCurrency(minorUnits, currency);
}

/** 汇率展示文本：去除无意义的尾部零（最多 6 位小数） */
export function formatExchangeRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) {
    return '0';
  }
  const fixed = rate >= 100 ? rate.toFixed(2) : rate >= 1 ? rate.toFixed(4) : rate.toFixed(6);
  return fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

/** 汇率输入解析：> 0 且不超过 1,000,000，最多 8 位小数 */
export function parseExchangeRateInput(raw: string): number | null {
  const trimmed = raw.trim().replaceAll(',', '');
  if (!/^\d+(?:\.\d{0,8})?$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000) {
    return null;
  }
  return value;
}

export function isValidExchangeRate(rate: number): boolean {
  return Number.isFinite(rate) && rate > 0 && rate <= 1_000_000;
}

/**
 * 币种换算：amountMinor 为 from 币种最小单位，rateFromTo 表示 1 from = rateFromTo to。
 * 返回 to 币种最小单位（四舍五入，远离零方向），避免 -0。
 */
export function convertMinorUnits(
  amountMinor: number,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  rateFromTo: number
): number {
  if (fromCurrency === toCurrency) {
    return Math.trunc(amountMinor);
  }
  const fromDecimals = getCurrencyDecimals(fromCurrency);
  const toDecimals = getCurrencyDecimals(toCurrency);
  const raw = amountMinor * rateFromTo * pow10(toDecimals - fromDecimals);
  const sign = raw < 0 ? -1 : 1;
  const rounded = sign * Math.round(Math.abs(raw) + 1e-9);
  return rounded === 0 ? 0 : rounded;
}

/** 由「1 基准币种 = ratesPerBase[币种]」求「1 该币种 = X 基准币种」 */
export function rateToBaseFromRatesPerBase(
  ratesPerBase: Readonly<Record<string, number>>,
  baseCurrency: CurrencyCode,
  currency: CurrencyCode
): number | null {
  if (currency === baseCurrency) {
    return 1;
  }
  const perBase = ratesPerBase[currency];
  if (typeof perBase !== 'number' || !Number.isFinite(perBase) || perBase <= 0) {
    return null;
  }
  return 1 / perBase;
}

/** 由「1 基准币种 = ratesPerBase[币种]」求「1 from = X to」交叉汇率 */
export function crossRateFromRatesPerBase(
  ratesPerBase: Readonly<Record<string, number>>,
  baseCurrency: CurrencyCode,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode
): number | null {
  if (fromCurrency === toCurrency) {
    return 1;
  }
  const fromPerBase = fromCurrency === baseCurrency ? 1 : ratesPerBase[fromCurrency];
  const toPerBase = toCurrency === baseCurrency ? 1 : ratesPerBase[toCurrency];
  if (
    typeof fromPerBase !== 'number' ||
    !Number.isFinite(fromPerBase) ||
    fromPerBase <= 0 ||
    typeof toPerBase !== 'number' ||
    !Number.isFinite(toPerBase) ||
    toPerBase <= 0
  ) {
    return null;
  }
  return toPerBase / fromPerBase;
}

/**
 * 基准币种切换时把「1 旧基准 = rates[币种] 币种」的汇率表换算为以 newBase 为基准。
 * 新表满足：1 新基准 = newRates[币种] 币种 = oldRates[币种] / oldRates[newBase]。
 */
export function rebaseRatesPerBase(
  ratesPerBase: Readonly<Record<string, number>>,
  allCodes: readonly CurrencyCode[],
  newBase: CurrencyCode
): Record<string, number> | null {
  const newBasePerOldBase = ratesPerBase[newBase];
  if (
    typeof newBasePerOldBase !== 'number' ||
    !Number.isFinite(newBasePerOldBase) ||
    newBasePerOldBase <= 0
  ) {
    return null;
  }
  const next: Record<string, number> = {};
  for (const code of allCodes) {
    if (code === newBase) {
      next[code] = 1;
      continue;
    }
    const oldRate = code === newBase ? newBasePerOldBase : ratesPerBase[code];
    if (typeof oldRate !== 'number' || !Number.isFinite(oldRate) || oldRate <= 0) {
      continue;
    }
    next[code] = oldRate / newBasePerOldBase;
  }
  next[newBase] = 1;
  return next;
}
