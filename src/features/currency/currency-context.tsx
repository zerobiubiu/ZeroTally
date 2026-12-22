import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDatabaseContext } from '../../db/database-context';
import {
  DEFAULT_BASE_CURRENCY,
  convertMinorUnits,
  formatCurrency,
  getCurrencyMeta,
  rateToBaseFromRatesPerBase,
  setActiveBaseCurrency,
  type CurrencyCode,
  type CurrencyMeta,
} from '../../shared/currency/currency';
import { buildCurrencySettings, isApiRateCacheFresh } from './rules';
import {
  getCurrencySettings,
  refreshExchangeRates,
} from './service';
import type { CurrencySettings, RefreshExchangeRatesResult } from './types';

interface CurrencyContextValue {
  ready: boolean;
  baseCurrency: CurrencyCode;
  baseMeta: CurrencyMeta;
  effectiveRates: Readonly<Record<string, number>>;
  lastUpdatedAt: string | null;
  manualCurrencies: readonly CurrencyCode[];
  refreshing: boolean;
  refreshRates: (force?: boolean) => Promise<RefreshExchangeRatesResult>;
  rateToBase: (currency: CurrencyCode) => number | null;
  convertToBase: (amountMinor: number, currency: CurrencyCode) => number;
  formatBase: (amountMinor: number) => string;
}

const DEFAULT_SETTINGS = buildCurrencySettings(DEFAULT_BASE_CURRENCY, null, null);

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { db, isReady, revision } = useDatabaseContext();
  const [settings, setSettings] = useState<CurrencySettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const lastAutoAttemptRef = useRef(0);

  useEffect(() => {
    if (!db || !isReady) {
      return;
    }
    let active = true;
    void (async () => {
      const loaded = await getCurrencySettings(db);
      if (!active) {
        return;
      }
      setSettings(loaded);
      setReady(true);
      const now = Date.now();
      if (
        !isApiRateCacheFresh(loaded.apiCache, loaded.baseCurrency, now) &&
        now - lastAutoAttemptRef.current >= 60_000
      ) {
        lastAutoAttemptRef.current = now;
        const result = await refreshExchangeRates(db, { nowMs: now, force: false });
        if (active) {
          setSettings(result.settings);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [db, isReady, revision]);

  const refreshRates = useCallback(
    async (force = true): Promise<RefreshExchangeRatesResult> => {
      if (!db) {
        return { settings, refreshed: false, error: '数据库尚未就绪' };
      }
      setRefreshing(true);
      try {
        const result = await refreshExchangeRates(db, { force });
        setSettings(result.settings);
        return result;
      } finally {
        setRefreshing(false);
      }
    },
    [db, settings]
  );

  // 同步给 shared/money 的默认币种（基准币口径的历史格式化调用自动跟随基准货币）
  setActiveBaseCurrency(settings.baseCurrency);

  const value = useMemo<CurrencyContextValue>(() => {
    const baseCurrency = settings.baseCurrency;
    const effectiveRates = settings.effectiveRates;
    const rateToBase = (currency: CurrencyCode): number | null =>
      rateToBaseFromRatesPerBase(effectiveRates, baseCurrency, currency);
    const convertToBase = (amountMinor: number, currency: CurrencyCode): number => {
      const rate = rateToBase(currency);
      // 缺失汇率时按 1:1 兜底展示，避免界面崩溃；新增外币账户/记账时服务层会强制要求有效汇率
      return convertMinorUnits(amountMinor, currency, baseCurrency, rate ?? 1);
    };
    return {
      ready,
      baseCurrency,
      baseMeta: getCurrencyMeta(baseCurrency),
      effectiveRates,
      lastUpdatedAt: settings.lastUpdatedAt,
      manualCurrencies: settings.manualCurrencies,
      refreshing,
      refreshRates,
      rateToBase,
      convertToBase,
      formatBase: (amountMinor: number) => formatCurrency(amountMinor, baseCurrency),
    };
  }, [ready, refreshing, refreshRates, settings]);

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency 必须在 CurrencyProvider 内部使用');
  }
  return ctx;
}
