import type { SqlExecutor } from '../../../db/types';
import {
  convertMinorUnits,
  normalizeCurrencyCode,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { getTodayIsoDate } from '../../../shared/date/date';
import { listAccounts } from '../../accounts/service';
import { getCurrencySettings } from '../../currency/service';
import { listRecurringPlans } from '../service/store';
import { buildCashflowForecast } from './rules';
import type { CashflowReport } from './types';

/** 读取全部周期/订阅计划并生成未来 12 个月现金流与年度固定支出报告（只读）。 */
export async function getCashflowReport(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<CashflowReport> {
  const [plans, accounts, currencySettings] = await Promise.all([
    listRecurringPlans(db),
    listAccounts(db, { includeArchived: true }),
    getCurrencySettings(db),
  ]);
  const currencyByAccountId = new Map<string, CurrencyCode>();
  for (const account of accounts) {
    currencyByAccountId.set(account.id, normalizeCurrencyCode(account.currency));
  }
  return buildCashflowForecast({
    plans,
    todayIso,
    currencyOf: (plan) =>
      currencyByAccountId.get(plan.accountId) ?? currencySettings.baseCurrency,
    convertToBase: (cents, currency) => {
      if (currency === currencySettings.baseCurrency) return cents;
      const rate =
        rateToBaseFromRatesPerBase(
          currencySettings.effectiveRates,
          currencySettings.baseCurrency,
          currency
        ) ?? 1;
      return convertMinorUnits(cents, currency, currencySettings.baseCurrency, rate);
    },
  });
}
