/**
 * 多货币与汇率 Feature 公共 API。
 */
export * from './types';
export {
  BASE_CURRENCY_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
  FX_RATES_SETTING_KEY,
  FX_RATE_API_BASE_URL,
  FX_RATE_TTL_MS,
  buildCurrencySettings,
  buildEffectiveRates,
  isApiRateCacheFresh,
  isValidManualRateToBase,
  parseApiRateCache,
  parseExchangeRateApiPayload,
  parseManualRateCache,
  sanitizeRatesPerBase,
} from './rules';
export {
  clearManualExchangeRate,
  getBaseCurrency,
  getCurrencySettings,
  maybeRefreshExchangeRates,
  refreshExchangeRates,
  setBaseCurrency,
  setManualExchangeRate,
  type ExchangeRateFetch,
} from './service';
export { CurrencyProvider, useCurrency } from './currency-context';
export { ExchangeRateSheet, type ExchangeRateSheetProps } from './components/ExchangeRateSheet';
