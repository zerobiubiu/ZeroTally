import type { SqlExecutor } from '../../db/types';
import {
  CURRENCY_CODES,
  convertMinorUnits,
  isCurrencyCode,
  normalizeCurrencyCode,
  rebaseRatesPerBase,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { traceWriteOperation } from '../../shared/diagnostics/logger';
import { getAppSetting, setAppSetting } from '../settings/repository';
import {
  BASE_CURRENCY_SETTING_KEY,
  FX_MANUAL_RATES_SETTING_KEY,
  FX_RATES_SETTING_KEY,
  FX_RATE_API_BASE_URL,
  buildCurrencySettings,
  isValidManualRateToBase,
  isApiRateCacheFresh,
  normalizeBaseCurrencyValue,
  nowIsoString,
  parseApiRateCache,
  parseExchangeRateApiPayload,
  parseManualRateCache,
} from './rules';
import type {
  CurrencySettings,
  FxApiRateCache,
  FxManualRateCache,
  RefreshExchangeRatesResult,
} from './types';

export type ExchangeRateFetch = (
  input: string,
  init?: { signal?: AbortSignal }
) => Promise<{
  ok?: boolean;
  status?: number;
  json(): Promise<unknown>;
}>;

const DEFAULT_FETCH_TIMEOUT_MS = 8000;

async function readRawCaches(
  db: SqlExecutor
): Promise<{ baseCurrency: CurrencyCode; rawBase: string | null; rawApi: string | null; rawManual: string | null }> {
  const [rawBase, rawApi, rawManual] = await Promise.all([
    getAppSetting(db, BASE_CURRENCY_SETTING_KEY),
    getAppSetting(db, FX_RATES_SETTING_KEY),
    getAppSetting(db, FX_MANUAL_RATES_SETTING_KEY),
  ]);
  return {
    baseCurrency: normalizeBaseCurrencyValue(rawBase),
    rawBase,
    rawApi,
    rawManual,
  };
}

/** 读取当前基准货币、接口缓存、手动覆盖与有效汇率表 */
export async function getCurrencySettings(db: SqlExecutor): Promise<CurrencySettings> {
  const { baseCurrency, rawApi, rawManual } = await readRawCaches(db);
  const apiCache = parseApiRateCache(rawApi, baseCurrency);
  const manualCache = parseManualRateCache(rawManual, baseCurrency);
  return buildCurrencySettings(baseCurrency, apiCache, manualCache);
}

export async function getBaseCurrency(db: SqlExecutor): Promise<CurrencyCode> {
  return normalizeBaseCurrencyValue(await getAppSetting(db, BASE_CURRENCY_SETTING_KEY));
}

async function upsertSetting(
  db: SqlExecutor,
  key: string,
  value: string,
  updatedAt: string
): Promise<void> {
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, updatedAt]
  );
}

function serializeApiCache(cache: FxApiRateCache): string {
  return JSON.stringify({
    base: cache.base,
    rates: cache.rates,
    updatedAt: cache.updatedAt,
  });
}

function serializeManualCache(cache: FxManualRateCache): string {
  return JSON.stringify({
    base: cache.base,
    rates: cache.rates,
    updatedAt: cache.updatedAt,
  });
}

/**
 * 拉取免费公开接口最新汇率并写入本地缓存（以当前基准币种为基准）。
 * 失败时保留既有缓存并返回 error，不抛出异常，保证离线可用。
 */
export async function refreshExchangeRates(
  db: SqlExecutor,
  options?: {
    force?: boolean;
    fetchImpl?: ExchangeRateFetch;
    nowMs?: number;
    timeoutMs?: number;
  }
): Promise<RefreshExchangeRatesResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const settings = await getCurrencySettings(db);
  if (!options?.force && isApiRateCacheFresh(settings.apiCache, settings.baseCurrency, nowMs)) {
    return { settings, refreshed: false };
  }

  const fetchImpl: ExchangeRateFetch | undefined = options?.fetchImpl ?? globalThis.fetch;
  if (!fetchImpl) {
    return { settings, refreshed: false, error: '当前运行环境不支持网络请求' };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (controller) {
    timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);
  }

  try {
    const response = await fetchImpl(
      `${FX_RATE_API_BASE_URL}/${encodeURIComponent(settings.baseCurrency)}`,
      controller ? { signal: controller.signal } : undefined
    );
    if (response.ok === false) {
      return {
        settings,
        refreshed: false,
        error: `汇率接口请求失败（${response.status ?? '网络错误'}）`,
      };
    }
    const payload = await response.json();
    const parsedRates = parseExchangeRateApiPayload(payload, settings.baseCurrency);
    if (!parsedRates) {
      return { settings, refreshed: false, error: '汇率接口返回数据格式无效' };
    }
    const updatedAt = nowIsoString(nowMs);
    const apiCache: FxApiRateCache = {
      base: settings.baseCurrency,
      rates: parsedRates,
      updatedAt,
    };
    await setAppSetting(db, FX_RATES_SETTING_KEY, serializeApiCache(apiCache), updatedAt, {
      module: 'settings',
      event: 'exchange_rates_refreshed',
    });
    const nextSettings = await getCurrencySettings(db);
    return { settings: nextSettings, refreshed: true };
  } catch (err) {
    return {
      settings,
      refreshed: false,
      error: err instanceof Error ? err.message : '汇率刷新失败',
    };
  } finally {
    clearTimeout(timer);
  }
}

/** 后台静默尝试刷新（不弹错误，失败沿用缓存） */
export async function maybeRefreshExchangeRates(
  db: SqlExecutor,
  options?: { fetchImpl?: ExchangeRateFetch; nowMs?: number; timeoutMs?: number }
): Promise<RefreshExchangeRatesResult> {
  try {
    return await refreshExchangeRates(db, { ...options, force: false });
  } catch (err) {
    const settings = await getCurrencySettings(db);
    return {
      settings,
      refreshed: false,
      error: err instanceof Error ? err.message : '汇率刷新失败',
    };
  }
}

export async function setManualExchangeRate(
  db: SqlExecutor,
  currency: CurrencyCode,
  rateToBase: number
): Promise<CurrencySettings> {
  if (!isCurrencyCode(currency)) {
    throw new Error('不支持的币种');
  }
  const settings = await getCurrencySettings(db);
  if (currency === settings.baseCurrency) {
    throw new Error('基准币种汇率固定为 1，无需设置');
  }
  if (!isValidManualRateToBase(rateToBase)) {
    throw new Error('请输入大于 0 且有效的汇率');
  }
  const now = new Date().toISOString();
  const existing = settings.manualRates?.base === settings.baseCurrency ? settings.manualRates : null;
  const rates: Record<string, number> = { ...(existing?.rates ?? {}) };
  rates[currency] = 1 / rateToBase;
  const manualCache: FxManualRateCache = {
    base: settings.baseCurrency,
    rates,
    updatedAt: now,
  };
  await setAppSetting(db, FX_MANUAL_RATES_SETTING_KEY, serializeManualCache(manualCache), now, {
    module: 'settings',
    event: 'manual_exchange_rate_updated',
  });
  return getCurrencySettings(db);
}

export async function clearManualExchangeRate(
  db: SqlExecutor,
  currency: CurrencyCode
): Promise<CurrencySettings> {
  const settings = await getCurrencySettings(db);
  if (!settings.manualRates || !(currency in settings.manualRates.rates)) {
    return settings;
  }
  const now = new Date().toISOString();
  const rates: Record<string, number> = { ...settings.manualRates.rates };
  delete rates[currency];
  const manualCache: FxManualRateCache = {
    base: settings.baseCurrency,
    rates,
    updatedAt: now,
  };
  await setAppSetting(db, FX_MANUAL_RATES_SETTING_KEY, serializeManualCache(manualCache), now, {
    module: 'settings',
    event: 'manual_exchange_rate_cleared',
  });
  return getCurrencySettings(db);
}

function rebaseBudgetConfigCents(
  raw: unknown,
  oldBase: CurrencyCode,
  newBase: CurrencyCode,
  crossRateOldToNew: number
): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return raw;
  }
  const convert = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0
      ? convertMinorUnits(Math.round(value), oldBase, newBase, crossRateOldToNew)
      : 0;
  const convertMap = (value: unknown): Record<string, number> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {};
    }
    const out: Record<string, number> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const converted = convert(val);
      if (converted > 0) {
        out[key] = converted;
      }
    }
    return out;
  };
  const obj = raw as Record<string, unknown>;
  const monthlyPlansRaw =
    obj.monthlyPlans && typeof obj.monthlyPlans === 'object' && !Array.isArray(obj.monthlyPlans)
      ? (obj.monthlyPlans as Record<string, unknown>)
      : {};
  const monthlyPlans: Record<string, unknown> = {};
  for (const [monthKey, planRaw] of Object.entries(monthlyPlansRaw)) {
    if (!planRaw || typeof planRaw !== 'object' || Array.isArray(planRaw)) {
      continue;
    }
    const plan = planRaw as Record<string, unknown>;
    monthlyPlans[monthKey] = {
      ...plan,
      monthlyTotalCents: convert(plan.monthlyTotalCents),
      categoryBudgetsCents: convertMap(plan.categoryBudgetsCents),
      subCategoryBudgetsCents: convertMap(plan.subCategoryBudgetsCents),
    };
  }
  return {
    ...obj,
    monthlyTotalCents: convert(obj.monthlyTotalCents),
    categoryBudgetsCents: convertMap(obj.categoryBudgetsCents),
    subCategoryBudgetsCents: convertMap(obj.subCategoryBudgetsCents),
    monthlyPlans,
  };
}

/**
 * 切换基准货币：
 * - 用当前有效汇率交叉换算汇率缓存与手动覆盖；
 * - 按「切换时交叉汇率」把历史交易的交易时汇率快照与基准折算额统一换算为新基准（保持历史汇率快照的相对关系）；
 * - 同步换算预算配置中的基准币金额；
 * - 全流程单事务原子完成。
 */
export async function setBaseCurrency(
  db: SqlExecutor,
  rawNextBase: CurrencyCode
): Promise<CurrencySettings> {
  const nextBase = normalizeCurrencyCode(rawNextBase);
  const before = await getCurrencySettings(db);
  if (nextBase === before.baseCurrency) {
    return before;
  }
  let settings = before;
  if (!settings.effectiveRates[nextBase]) {
    await refreshExchangeRates(db, { force: true });
    settings = await getCurrencySettings(db);
  }
  const crossRate = settings.effectiveRates[nextBase];
  if (typeof crossRate !== 'number' || !Number.isFinite(crossRate) || crossRate <= 0) {
    throw new Error(`缺少 ${nextBase} 汇率，请先刷新汇率或手动设置后再切换基准货币`);
  }
  const rebased = rebaseRatesPerBase(settings.effectiveRates, CURRENCY_CODES, nextBase);
  if (!rebased) {
    throw new Error('汇率数据不完整，无法切换基准货币');
  }
  const now = new Date().toISOString();
  const oldBase = settings.baseCurrency;
  const manualCodes = new Set(
    settings.manualCurrencies.filter((code) => code !== nextBase)
  );
  const newApiRates: Record<string, number> = {};
  const newManualRates: Record<string, number> = {};
  for (const code of CURRENCY_CODES) {
    if (code === nextBase) {
      continue;
    }
    const value = rebased[code];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      continue;
    }
    if (manualCodes.has(code)) {
      newManualRates[code] = value;
    } else {
      newApiRates[code] = value;
    }
  }
  const apiCache: FxApiRateCache = {
    base: nextBase,
    rates: { [nextBase]: 1, ...newApiRates },
    updatedAt: now,
  };
  const manualCache: FxManualRateCache | null =
    Object.keys(newManualRates).length > 0
      ? { base: nextBase, rates: newManualRates, updatedAt: now }
      : null;

  let migratedTransactionCount = 0;
  return traceWriteOperation({
    module: 'settings',
    event: 'base_currency_updated',
    message: '切换账本基准货币',
    context: () => ({
      before: { baseCurrency: oldBase, rates: settings.effectiveRates },
      after: { baseCurrency: nextBase, rates: rebased },
      migratedTransactionCount,
    }),
    run: async () =>
      db.withTransaction(async (tx) => {
        const rows = await tx.getAll<{
          id: string;
          amount_cents: number;
          currency: string;
          exchange_rate: number;
        }>('SELECT id, amount_cents, currency, exchange_rate FROM transactions');
        for (const row of rows) {
          const txCurrency = normalizeCurrencyCode(row.currency);
          const oldRate =
            typeof row.exchange_rate === 'number' &&
            Number.isFinite(row.exchange_rate) &&
            row.exchange_rate > 0
              ? row.exchange_rate
              : 1;
          const newRate = oldRate * crossRate;
          const newBaseAmount = convertMinorUnits(
            row.amount_cents,
            txCurrency,
            nextBase,
            newRate
          );
          await tx.run(
            'UPDATE transactions SET exchange_rate = ?, base_amount_minor = ? WHERE id = ?',
            [newRate, newBaseAmount, row.id]
          );
        }
        migratedTransactionCount = rows.length;

        const rawBudget = await getAppSetting(tx, 'budget_config_v1');
        if (rawBudget) {
          try {
            const converted = rebaseBudgetConfigCents(
              JSON.parse(rawBudget),
              oldBase,
              nextBase,
              crossRate
            );
            await upsertSetting(tx, 'budget_config_v1', JSON.stringify(converted), now);
          } catch {
            // 损坏的预算配置保持原样，不阻断基准货币切换
          }
        }

        await upsertSetting(tx, BASE_CURRENCY_SETTING_KEY, nextBase, now);
        await upsertSetting(tx, FX_RATES_SETTING_KEY, serializeApiCache(apiCache), now);
        if (manualCache) {
          await upsertSetting(tx, FX_MANUAL_RATES_SETTING_KEY, serializeManualCache(manualCache), now);
        } else {
          await tx.run('DELETE FROM app_settings WHERE key = ?', [FX_MANUAL_RATES_SETTING_KEY]);
        }
      }),
  }).then(async () => getCurrencySettings(db));
}
