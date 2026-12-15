import type { SqlExecutor } from '../../../db/types';
import { getTodayIsoDate } from '../../../shared/date/date';
import { listRecurringPlans } from '../service/store';
import { buildCashflowForecast } from './rules';
import type { CashflowReport } from './types';

/** 读取全部周期/订阅计划并生成未来 12 个月现金流与年度固定支出报告（只读）。 */
export async function getCashflowReport(
  db: SqlExecutor,
  todayIso: string = getTodayIsoDate()
): Promise<CashflowReport> {
  const plans = await listRecurringPlans(db);
  return buildCashflowForecast({ plans, todayIso });
}
