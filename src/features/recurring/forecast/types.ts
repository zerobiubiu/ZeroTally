/** 现金流预测、订阅与年度固定支出领域类型 */
export type ForecastOccurrenceKind = 'fixed_expense' | 'salary' | 'mortgage' | 'subscription';

export interface ForecastOccurrence {
  planId: string;
  name: string;
  kind: ForecastOccurrenceKind;
  direction: 'income' | 'expense';
  amountCents: number;
  /** 计划发生日期（YYYY-MM-DD） */
  occurredOn: string;
}

export interface CashflowMonthForecast {
  monthKey: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
  /** 自预测首月起的累计净现金流 */
  cumulativeNetCents: number;
  items: ForecastOccurrence[];
}

export interface AnnualFixedExpenseItem {
  planId: string;
  name: string;
  kind: 'fixed_expense' | 'mortgage';
  isSubscription: boolean;
  occurrences: number;
  totalCents: number;
}

export interface AnnualFixedExpenseSummary {
  year: number;
  totalCents: number;
  items: AnnualFixedExpenseItem[];
}

export interface CashflowReport {
  todayIso: string;
  months: CashflowMonthForecast[];
  totalIncomeCents: number;
  totalExpenseCents: number;
  totalNetCents: number;
  annualFixedExpense: AnnualFixedExpenseSummary;
}
