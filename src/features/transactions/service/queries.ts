import type { SqlExecutor } from '../../../db/types';
import {
  convertMinorUnits,
  crossRateFromRatesPerBase,
  isValidExchangeRate,
} from '../../../shared/currency/currency';
import { traceWriteOperation } from '../../../shared/diagnostics/logger';
import {
  getMonthDateRange,
  getTodayIsoDate,
  getYearDateRange,
  shiftIsoDate,
} from '../../../shared/date/date';
import {
  allocateRepaymentToCycles,
  dueDateForBillingCycle,
  enumerateBillingCycles,
  type BillingCycle,
} from '../../accounts/rules/billing-cycle-rules';
import type { Account } from '../../accounts/types';
import {
  findAccountCycleRepayments,
  findAccountCycleSpendingItems,
  findAllTransactions,
  findCategoryAccountMemory,
  findEarliestExpenseDate,
  findFrequentCategoryNotes,
  findRawTransactionsByAccountId,
  findRefundDetailsByOriginalId,
  findRepaymentFeeRows,
  findTransactionDetailById,
  findTransactionById,
  findTransactionsByAccountId,
  findTransactionsByDateRange,
  findTransactionsPageByAccountId,
  findTransactionsPageByDateRange,
  searchTransactionsPage,
  summarizeAccountTransactionsByDateRange,
  sumRepaymentsByCycle,
  summarizeTransactionsByDateRange,
  updateTransactionRow,
} from '../repository';
import { listAccounts } from '../../accounts/service';
import { getCurrencySettings } from '../../currency/service';
import {
  splitBalanceByCounterparty,
  type CounterpartyBalance,
  computeBalanceDeltas,
  computeMonthlySummary,
  convertTransactionAmountToBase,
  groupTransactionsByDay,
  resolveTransactionCurrency,
} from '../rules';
import { loadTransactionCurrencyContext } from './shared';
import type {
  AccountTransactionsPage,
  CategoryAccountMemory,
  LedgerPeriodMode,
  MonthlyLedger,
  MonthlySummary,
  PeriodLedger,
  PeriodLedgerPage,
  Transaction,
  TransactionListItem,
  TransactionSearchFilter,
  TransactionSearchPage,
} from '../types';

export async function getTransactionById(
  db: SqlExecutor,
  id: string
): Promise<TransactionListItem | null> {
  return findTransactionDetailById(db, id);
}

export async function listTransactionRefunds(
  db: SqlExecutor,
  originalTransactionId: string
): Promise<TransactionListItem[]> {
  return findRefundDetailsByOriginalId(db, originalTransactionId);
}

/**
 * 手动修改单笔交易的汇率快照（1 原币 = X 基准币），仅重算该笔基准币折算额，
 * 不改动交易原币金额、账户余额与关联关系；基准币交易恒为 1。
 */
export async function updateTransactionExchangeRate(
  db: SqlExecutor,
  transactionId: string,
  rate: number
): Promise<TransactionListItem> {
  if (!isValidExchangeRate(rate)) {
    throw new Error('汇率无效，请输入大于 0 的有效汇率');
  }
  let updatedItem: TransactionListItem | null = null;
  await traceWriteOperation({
    module: 'transactions',
    event: 'transaction_rate_updated',
    message: '修改交易汇率',
    context: () => ({
      input: { transactionId, rate },
      after: updatedItem ? { baseAmountMinor: updatedItem.baseAmountMinor, exchangeRate: rate } : null,
    }),
    run: async () =>
      db.withTransaction(async (tx) => {
        const existing = await findTransactionById(tx, transactionId);
        if (!existing) {
          throw new Error('账目不存在或已被删除');
        }
        const currencyContext = await loadTransactionCurrencyContext(tx);
        const currency = resolveTransactionCurrency(existing);
        const resolvedRate =
          currency === currencyContext.baseCurrency
            ? 1
            : rate;
        const baseAmountMinor = convertTransactionAmountToBase(
          existing.amountCents,
          currency,
          currencyContext.baseCurrency,
          resolvedRate
        );
        const updated = {
          ...existing,
          exchangeRate: resolvedRate,
          baseAmountMinor,
          updatedAt: new Date().toISOString(),
        };
        await updateTransactionRow(tx, updated);
        const detail = await findTransactionDetailById(tx, transactionId);
        if (!detail) {
          throw new Error('更新汇率后读取账目失败');
        }
        updatedItem = detail;
      }),
  });
  if (!updatedItem) {
    throw new Error('更新汇率失败');
  }
  return updatedItem;
}

/**
 * 获取指定月份（YYYY-MM）的账单汇总与按日分组流水。
 */
export async function getMonthlyLedger(
  db: SqlExecutor,
  monthKey: string
): Promise<MonthlyLedger> {
  const { start, end } = getMonthDateRange(monthKey);
  const items = await findTransactionsByDateRange(db, start, end);
  return {
    monthKey,
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 获取指定年份（如 2026）的全年账单汇总与按日分组流水。
 */
export async function getYearlyLedger(db: SqlExecutor, year: number): Promise<PeriodLedger> {
  const { start, end } = getYearDateRange(year);
  const items = await findTransactionsByDateRange(db, start, end);
  return {
    mode: 'year',
    periodKey: String(year),
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 获取全部历史时间的账单汇总与按日分组流水（隐藏历史遗留的期初余额调账项）。
 */
export async function getAllLedger(db: SqlExecutor): Promise<PeriodLedger> {
  const items = (await findAllTransactions(db)).filter(
    (item) => !(item.type === 'adjustment' && item.adjustmentKind === 'opening')
  );
  return {
    mode: 'all',
    periodKey: 'all',
    summary: computeMonthlySummary(items),
    sections: groupTransactionsByDay(items),
  };
}

/**
 * 查询单个账户关联的最近流水（包括作为支出/收入/退款账户以及转账转出/转入账户）。
 */
export async function listAccountTransactions(
  db: SqlExecutor,
  accountId: string,
  limit = 100
): Promise<TransactionListItem[]> {
  return findTransactionsByAccountId(db, accountId, limit);
}

/** 信用账户单个账期的消费统计与剩余待还 */
export interface CreditCycle extends BillingCycle {
  /** 期内原始支出总额（分，>= 0） */
  expenseCents: number;
  /** 期内关联退款总额（分，>= 0） */
  refundCents: number;
  /** 期内消费净额（分，支出 − 退款，可为负） */
  netCents: number;
  /** 本期已抵扣还款总额（含指定该期还款 + 顺抵总额，分，>= 0） */
  repaidCents: number;
  /** 抵扣还款后剩余待还（分，>= 0） */
  remainingCents: number;
  /** 该期对应的还款日（未设每月还款日为 null） */
  dueDate: string | null;
}

/** 信用账期详情二级页完整数据 */
export interface CreditCycleDetail {
  cycles: CreditCycle[];
  cycle: CreditCycle;
  spendingItems: TransactionListItem[];
  repaymentItems: TransactionListItem[];
}

/**
 * 信用账户全部账期（最早消费期 → 当前未出账期）及剩余待还，详情页、账期详情页与还款页共用同一口径。
 * 未设出账日返回空数组。
 */
export async function getCreditCycles(
  db: SqlExecutor,
  account: Account,
  todayIso: string = getTodayIsoDate()
): Promise<CreditCycle[]> {
  if (account.templateType !== 'credit' || account.statementDay === null) {
    return [];
  }
  const [earliest, repaidByCycle] = await Promise.all([
    findEarliestExpenseDate(db, account.id),
    sumRepaymentsByCycle(db, account.id),
  ]);
  const cycles = enumerateBillingCycles(
    account.statementDay,
    todayIso,
    earliest,
    account.statementDayRule
  );
  const nets = await Promise.all(
    cycles.map((cycle) =>
      summarizeAccountTransactionsByDateRange(db, account.id, cycle.startDate, cycle.endDate)
    )
  );
  const allocated = allocateRepaymentToCycles(
    cycles.map((cycle, i) => ({
      statementDate: cycle.statementDate,
      netCents: nets[i]!.netExpenseCents,
    })),
    Math.max(0, -account.balanceCents),
    repaidByCycle
  );
  return cycles.map((cycle, i) => {
    const netSummary = nets[i]!;
    const alloc = allocated[i]!;
    const owed = Math.max(0, alloc.netCents);
    return {
      ...cycle,
      expenseCents: netSummary.expenseCents,
      refundCents: netSummary.refundCents,
      netCents: alloc.netCents,
      repaidCents: Math.max(0, owed - alloc.remainingCents),
      remainingCents: alloc.remainingCents,
      dueDate: dueDateForBillingCycle(
        cycle.statementDate,
        account.repaymentDay,
        account.statementDay
      ),
    };
  });
}

/**
 * 读取指定信用账期的详情（汇总 + 期内消费/退款明细 + 指定归属该期的还款明细）。
 * 若 statementDate 未命中（例如切换出账日归属规则导致锚点变化），自动落到最接近或最新账期。
 */
export async function getCreditCycleDetail(
  db: SqlExecutor,
  account: Account,
  statementDate: string | null | undefined,
  todayIso: string = getTodayIsoDate()
): Promise<CreditCycleDetail | null> {
  const cycles = await getCreditCycles(db, account, todayIso);
  if (cycles.length === 0) {
    return null;
  }
  const matched = statementDate
    ? cycles.find((c) => c.statementDate === statementDate)
    : undefined;
  const cycle = matched ?? cycles[cycles.length - 1]!;
  const [spendingItems, repaymentItems] = await Promise.all([
    findAccountCycleSpendingItems(db, account.id, cycle.startDate, cycle.endDate),
    findAccountCycleRepayments(db, account.id, cycle.statementDate),
  ]);
  return {
    cycles,
    cycle,
    spendingItems,
    repaymentItems,
  };
}

/**
 * 读取账户余额变动流（按日计息分段用）。
 * 跳过 adjustmentKind='opening' 期初调账：当用户补建旧欠款/借出并倒签早于建户日的起息日时，
 * 期初余额代表起息时已存在的初始本金，若按今日逆推会误将历史区间本金抹零。
 */
export async function getAccountBalanceFlows(
  db: SqlExecutor,
  accountId: string
): Promise<{ occurredOn: string; deltaCents: number }[]> {
  const rows = await findRawTransactionsByAccountId(db, accountId);
  return rows
    .filter((row) => !(row.type === 'adjustment' && row.adjustmentKind === 'opening'))
    .flatMap((row) =>
      computeBalanceDeltas(row)
        .filter((delta) => delta.accountId === accountId)
        .map((delta) => ({ occurredOn: row.occurredOn, deltaCents: delta.deltaCents }))
    );
}

/**
 * 欠款 / 借出账户按对方拆分的子账（余额口径，合计恒等于账户余额）。
 * 转账记录的对方优先，未填沿用账户默认对方；期初余额与平账差额归入默认对方。
 */
export async function getCounterpartyBreakdown(
  db: SqlExecutor,
  account: Account
): Promise<CounterpartyBalance[]> {
  return splitBalanceByCounterparty(account, await findRawTransactionsByAccountId(db, account.id));
}

/**
 * 按周期（按月 / 按年 / 全部）分页读取明细流水，并在 SQL 层直接聚合精确周期汇总，
 * 供明细首页在滑动至 90% 位置时按需增量加载。
 */
export async function getPeriodLedgerPage(
  db: SqlExecutor,
  params: {
    mode: LedgerPeriodMode;
    monthKey: string;
    year: number;
    limit?: number;
    offset?: number;
  }
): Promise<PeriodLedgerPage> {
  const limit = params.limit ?? 40;
  const offset = params.offset ?? 0;

  let startIso: string | null = null;
  let endIso: string | null = null;
  let periodKey = 'all';

  if (params.mode === 'month') {
    const range = getMonthDateRange(params.monthKey);
    startIso = range.start;
    endIso = range.end;
    periodKey = params.monthKey;
  } else if (params.mode === 'year') {
    const range = getYearDateRange(params.year);
    startIso = range.start;
    endIso = range.end;
    periodKey = String(params.year);
  }

  const [summary, page] = await Promise.all([
    summarizeTransactionsByDateRange(db, startIso, endIso),
    findTransactionsPageByDateRange(db, { startIso, endIso, limit, offset }),
  ]);

  return {
    mode: params.mode,
    periodKey,
    summary,
    items: page.items,
    hasMore: page.hasMore,
  };
}

/**
 * 分页查询单个账户关联流水（无 1000 笔硬截断限制），供账户详情页 90% 触底懒加载使用。
 */
export async function listAccountTransactionsPage(
  db: SqlExecutor,
  accountId: string,
  options?: { limit?: number; offset?: number }
): Promise<AccountTransactionsPage> {
  return findTransactionsPageByAccountId(db, accountId, {
    limit: options?.limit ?? 40,
    offset: options?.offset ?? 0,
  });
}

/**
 * 获取基于历史收支流水派生的分类账户记忆快照，用于记账页按分类自动带出上次使用账户。
 */
export async function getCategoryAccountMemory(
  db: SqlExecutor
): Promise<CategoryAccountMemory> {
  return findCategoryAccountMemory(db);
}

/**
 * 多维账单搜索与分页查询（支持关键词、类型、分类含二级、账户、日期区间与金额区间）。
 */
export async function searchTransactions(
  db: SqlExecutor,
  filter: TransactionSearchFilter
): Promise<TransactionSearchPage> {
  return searchTransactionsPage(db, filter);
}

/** 查询还款流水关联的手续费支出行（统一经服务层暴露，避免页面层直连 repository） */
export async function listRepaymentFeeRows(
  db: SqlExecutor,
  repaymentId: string
): Promise<Transaction[]> {
  return findRepaymentFeeRows(db, repaymentId);
}

/** 按起止日期汇总收支（统一经服务层暴露，供预算管理等模块复用） */
export async function getDateRangeSummary(
  db: SqlExecutor,
  startDate: string,
  endDate: string
): Promise<MonthlySummary> {
  return summarizeTransactionsByDateRange(db, startDate, endDate);
}

export interface MergedCounterpartyBalance extends CounterpartyBalance {
  /** 同名对方跨全部活跃欠款/借出账户的合并净额（分） */
  mergedCents: number;
}

/**
 * 查询欠款/借出账户的对方子账并聚合同名对方在全部活跃欠款/借出账户中的合并净额，
 * 不同币种按当前有效汇率折算为当前账户币种后合并，避免页面层自行编排跨账户循环查询与 Map 汇总。
 */
export async function getMergedCounterpartyBreakdown(
  db: SqlExecutor,
  account: Account
): Promise<MergedCounterpartyBalance[]> {
  const [currencySettings, all] = await Promise.all([
    getCurrencySettings(db),
    listAccounts(db, { includeArchived: false }),
  ]);
  const accountCurrency = resolveTransactionCurrency(account);
  const peers = all.filter(
    (acc) => acc.templateType === 'debt' || acc.templateType === 'lent'
  );
  const breakdowns = await Promise.all(peers.map((acc) => getCounterpartyBreakdown(db, acc)));

  const merged = new Map<string, number>();
  let ownIndex = -1;
  for (let i = 0; i < peers.length; i += 1) {
    const peer = peers[i]!;
    if (peer.id === account.id) {
      ownIndex = i;
    }
    const peerCurrency = resolveTransactionCurrency(peer);
    if (peerCurrency !== accountCurrency) {
      const crossRate = crossRateFromRatesPerBase(
        currencySettings.effectiveRates,
        currencySettings.baseCurrency,
        peerCurrency,
        accountCurrency
      );
      if (crossRate === null) {
        continue;
      }
      for (const item of breakdowns[i]!) {
        const converted = convertMinorUnits(
          item.balanceCents,
          peerCurrency,
          accountCurrency,
          crossRate
        );
        merged.set(item.counterparty, (merged.get(item.counterparty) ?? 0) + converted);
      }
      continue;
    }
    for (const item of breakdowns[i]!) {
      merged.set(item.counterparty, (merged.get(item.counterparty) ?? 0) + item.balanceCents);
    }
  }
  const own = ownIndex >= 0 ? breakdowns[ownIndex]! : await getCounterpartyBreakdown(db, account);
  return own.map((item) => ({
    ...item,
    mergedCents: merged.get(item.counterparty) ?? item.balanceCents,
  }));
}

/** 读取指定分类近 30 天高频备注，供记一笔备注输入区智能胶囊选字 */
export async function getFrequentCategoryNotes(
  db: SqlExecutor,
  categoryId: string,
  options?: { sinceIso?: string; limit?: number }
): Promise<string[]> {
  const sinceIso = options?.sinceIso ?? shiftIsoDate(getTodayIsoDate(), -30);
  const limit = Math.max(1, Math.min(8, options?.limit ?? 4));
  return findFrequentCategoryNotes(db, categoryId, sinceIso, limit);
}
