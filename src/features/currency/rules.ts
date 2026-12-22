import {
  CURRENCY_CODES,
  DEFAULT_BASE_CURRENCY,
  isCurrencyCode,
  type CurrencyCode,
} from '../../shared/currency/currency';
import type {
  CurrencySettings,
  FxApiRateCache,
  FxManualRateCache,
} from './types';

export const BASE_CURRENCY_SETTING_KEY = 'base_currency';
export const FX_RATES_SETTING_KEY = 'fx_rates_v1';
export const FX_MANUAL_RATES_SETTING_KEY = 'fx_manual_rates_v1';

/** 汇率自动刷新最短间隔（10 分钟），避免每次界面刷新都请求外部接口 */
export const FX_RATE_TTL_MS = 10 * 60 * 1000;

/** 免费公开汇率接口（无需密钥；以 base 为基准返回全量法币汇率） */
export const FX_RATE_API_BASE_URL = 'https://open.er-api.com/v6/latest';

export const CURRENCY_BASE_CODES = CURRENCY_CODES;

export function sanitizeRatesPerBase(
  raw: unknown,
  base: CurrencyCode
): Record<string, number> {
  const result: Record<string, number> = { [base]: 1 };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const obj = raw as Record<string, unknown>;
  for (const code of CURRENCY_CODES) {
    if (code === base) {
      continue;
    }
    const value = obj[code];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[code] = value;
    }
  }
  return result;
}

export function parseApiRateCache(
  rawText: string | null,
  expectedBase: CurrencyCode
): FxApiRateCache | null {
  if (!rawText) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (!isCurrencyCode(parsed.base) || parsed.base !== expectedBase) {
      return null;
    }
    const rates = sanitizeRatesPerBase(parsed.rates, expectedBase);
    const updatedAt =
      typeof parsed.updatedAt === 'string' && parsed.updatedAt
        ? parsed.updatedAt
        : new Date(0).toISOString();
    return { base: expectedBase, rates, updatedAt };
  } catch {
    return null;
  }
}

export function parseManualRateCache(
  rawText: string | null,
  expectedBase: CurrencyCode
): FxManualRateCache | null {
  if (!rawText) {
    return null;
  }
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (!isCurrencyCode(parsed.base) || parsed.base !== expectedBase) {
      return null;
    }
    const sanitized = sanitizeRatesPerBase(parsed.rates, expectedBase);
    const rates: Record<string, number> = {};
    for (const code of CURRENCY_CODES) {
      if (code !== expectedBase && typeof sanitized[code] === 'number') {
        rates[code] = sanitized[code]!;
      }
    }
    const updatedAt =
      typeof parsed.updatedAt === 'string' && parsed.updatedAt
        ? parsed.updatedAt
        : new Date(0).toISOString();
    return { base: expectedBase, rates, updatedAt };
  } catch {
    return null;
  }
}

/** 汇总有效汇率：手动覆盖优先于接口缓存；基准币种恒为 1 */
export function buildEffectiveRates(
  baseCurrency: CurrencyCode,
  apiCache: FxApiRateCache | null,
  manualCache: FxManualRateCache | null
): Record<string, number> {
  const effective: Record<string, number> = { [baseCurrency]: 1 };
  if (apiCache && apiCache.base === baseCurrency) {
    for (const code of CURRENCY_CODES) {
      const value = apiCache.rates[code];
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        effective[code] = value;
      }
    }
  }
  if (manualCache && manualCache.base === baseCurrency) {
    for (const code of CURRENCY_CODES) {
      const value = manualCache.rates[code];
      if (code !== baseCurrency && typeof value === 'number' && Number.isFinite(value) && value > 0) {
        effective[code] = value;
      }
    }
  }
  effective[baseCurrency] = 1;
  return effective;
}

export function buildCurrencySettings(
  baseCurrency: CurrencyCode,
  apiCache: FxApiRateCache | null,
  manualCache: FxManualRateCache | null
): CurrencySettings {
  const effectiveRates = buildEffectiveRates(baseCurrency, apiCache, manualCache);
  const manualCurrencies = manualCache
    ? CURRENCY_CODES.filter(
        (code) => code !== baseCurrency && typeof manualCache.rates[code] === 'number'
      )
    : [];
  let lastUpdatedAt: string | null = apiCache?.updatedAt ?? null;
  if (manualCache?.updatedAt && (!lastUpdatedAt || manualCache.updatedAt > lastUpdatedAt)) {
    lastUpdatedAt = manualCache.updatedAt;
  }
  return {
    baseCurrency,
    apiCache,
    manualRates: manualCache,
    effectiveRates,
    lastUpdatedAt,
    manualCurrencies,
  };
}

export function normalizeBaseCurrencyValue(value: unknown): CurrencyCode {
  return isCurrencyCode(value) ? value : DEFAULT_BASE_CURRENCY;
}

/** 校验手动输入的「1 外币 = X 基准币」汇率 */
export function isValidManualRateToBase(rateToBase: number): boolean {
  return Number.isFinite(rateToBase) && rateToBase > 0 && rateToBase <= 1_000_000;
}

/**
 * 解析免费汇率接口响应（open.er-api.com 形状）：
 * 返回以 base 为基准、仅保留支持币种的 rates；格式异常返回 null。
 */
export function parseExchangeRateApiPayload(
  payload: unknown,
  baseCurrency: CurrencyCode
): Record<string, number> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const obj = payload as Record<string, unknown>;
  if (obj.result !== undefined && obj.result !== 'success') {
    return null;
  }
  if (typeof obj.base_code === 'string' && obj.base_code !== baseCurrency) {
    return null;
  }
  if (!obj.rates || typeof obj.rates !== 'object' || Array.isArray(obj.rates)) {
    return null;
  }
  const sanitized = sanitizeRatesPerBase(obj.rates, baseCurrency);
  // 至少需要包含一个非基准币种的汇率才算有效响应
  return Object.keys(sanitized).length > 1 ? sanitized : null;
}

export function nowIsoString(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString();
}

/** 判断缓存是否仍在有效期内（缺失或基准不一致均视为过期） */
export function isApiRateCacheFresh(
  cache: FxApiRateCache | null,
  baseCurrency: CurrencyCode,
  nowMs: number = Date.now(),
  ttlMs: number = FX_RATE_TTL_MS
): boolean {
  if (!cache || cache.base !== baseCurrency) {
    return false;
  }
  const updatedMs = Date.parse(cache.updatedAt);
  if (!Number.isFinite(updatedMs)) {
    return false;
  }
  return nowMs - updatedMs >= 0 && nowMs - updatedMs < ttlMs;
}

