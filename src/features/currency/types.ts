import type { CurrencyCode } from '../../shared/currency/currency';

/** 接口拉取的汇率缓存（口径：1 基准币种 = rates[币种] 单位该币种） */
export interface FxApiRateCache {
  base: CurrencyCode;
  rates: Record<string, number>;
  updatedAt: string;
}

/** 手动覆盖汇率（同样以 base 为基准，仅存被手动覆盖的币种） */
export interface FxManualRateCache {
  base: CurrencyCode;
  rates: Record<string, number>;
  updatedAt: string;
}

export interface CurrencySettings {
  baseCurrency: CurrencyCode;
  apiCache: FxApiRateCache | null;
  manualRates: FxManualRateCache | null;
  /** 有效汇率表：手动值覆盖接口值，base 恒为 1；缺失币种不出现 */
  effectiveRates: Record<string, number>;
  /** 最近一次汇率更新时间（接口或手动，取较新者） */
  lastUpdatedAt: string | null;
  /** 存在手动覆盖汇率的币种代码集合 */
  manualCurrencies: readonly CurrencyCode[];
}

export interface RefreshExchangeRatesResult {
  settings: CurrencySettings;
  refreshed: boolean;
  error?: string;
}
