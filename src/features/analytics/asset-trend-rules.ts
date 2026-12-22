/**
 * 资产变化趋势纯规则：以当前各账户余额为锚点，用流水增量从「现在」逐笔回滚，
 * 逆推出每个月末时点的净资产 / 总资产 / 总负债序列（computeBalanceDeltas 的逆向回放）。
 *
 * 口径（与资产页总览卡三开关一致，模板 worker 的净资产 ⊆ 总资产不变式在规则层已规整）：
 * - 参与账户 = 未归档且（includeInTotalAssets || includeInNetWorth）；归档与双关账户全程剔除。
 * - 净资产 = 参与账户中 includeInNetWorth 的历史余额之和；
 * - 总资产 = includeInTotalAssets 且历史余额 >= 0 之和；
 * - 总负债 = 计入统计且历史余额 < 0 的绝对值之和（与 computeNetWorthSummary 同口径）。
 * - 流水按 occurred_on 回放（含转账两端、还款两端、退款入账与平账/利息/期初调账 adjustment）；
 *   旧版升级前未入流水的历史平账与初始余额视为存量锚点余额，不做臆测回溯。
 * - 当前月为「至今」实时值（等于锚点汇总），历史月为该月最后一笔流水回放后的月末值。
 */
import {
  convertMinorUnits,
  normalizeCurrencyCode,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../../shared/currency/currency';
import { shiftMonthKey } from '../../shared/date/date';
import type { Account } from '../accounts/types';
import { computeBalanceDeltas } from '../transactions/rules';
import type { BalanceDelta, Transaction } from '../transactions/types';

/** 多币种账户余额/流水增量折算为账本基准币汇总的上下文 */
export interface AssetTrendCurrencyConversion {
  baseCurrency: CurrencyCode;
  rates: Readonly<Record<string, number>>;
}

export type AssetTrendRange = '6m' | '12m' | 'all';

/** 回放所需的最小流水形状（避免依赖 joined 列表字段） */
export type AssetTrendTransaction = Pick<
  Transaction,
  'type' | 'amountCents' | 'accountId' | 'toAccountId' | 'occurredOn'
> & {
  adjustmentDeltaCents?: number | null;
};

export interface AssetTrendTotals {
  netWorthCents: number;
  totalAssetsCents: number;
  totalLiabilitiesCents: number;
}

export interface AssetTrendPoint extends AssetTrendTotals {
  /** YYYY-MM */
  monthKey: string;
  /** 短标签（如 "11月"，跨年场景由页面自行加年份） */
  label: string;
  /** 是否为当前月（至今实时值） */
  isCurrent: boolean;
}

export interface AssetTrendSeries {
  /** 按月份升序 */
  points: AssetTrendPoint[];
  /** 当前锚点汇总（与资产页总览卡一致的参与账户口径） */
  current: AssetTrendTotals;
  /** 最早流水所在月（无流水为 null） */
  earliestMonthKey: string | null;
}

/** 单月净资产变化原因拆解：各项均为对净资产的带符号贡献（分）。 */
export interface AssetMonthAttribution {
  deltaCents: number;
  incomeCents: number;
  expenseCents: number;
  refundCents: number;
  transferCents: number;
  adjustmentCents: number;
  otherCents: number;
  /** 实际月末变化减去已归因贡献的剩余差异（如余额调整未生成流水） */
  residualCents: number;
}

export interface AssetTrendMonthInsights {
  monthKey: string;
  /** 相对上月的净资产变化（首月或口径不足为 null） */
  deltaCents: number | null;
  /** 相对上月的净资产增长率（%，基期净资产非正时为 null） */
  growthPercent: number | null;
  /** 资产负债率（%，总资产非正时为 null） */
  debtRatioPercent: number | null;
  /** 相对上月的净资产变化来源拆解（首月为 null） */
  attribution: AssetMonthAttribution | null;
}

export interface AssetTrendInsights {
  months: Record<string, AssetTrendMonthInsights>;
}

export interface AssetTrendReport extends AssetTrendSeries {
  insights: AssetTrendInsights;
}

interface TrendAccountAnchor {
  id: string;
  balanceCents: number;
  currency: CurrencyCode;
  includeInNetWorth: boolean;
  includeInTotalAssets: boolean;
}

/** 参与趋势统计的账户过滤（未归档 + 至少计入一项统计） */
export function filterTrendAccounts(accounts: readonly Account[]): TrendAccountAnchor[] {
  return accounts
    .filter((acc) => !acc.isArchived && (acc.includeInTotalAssets || acc.includeInNetWorth))
    .map((acc) => ({
      id: acc.id,
      balanceCents: acc.balanceCents,
      currency: normalizeCurrencyCode(acc.currency),
      includeInNetWorth: acc.includeInNetWorth,
      includeInTotalAssets: acc.includeInTotalAssets,
    }));
}

function convertTrendAmount(
  nativeMinor: number,
  currency: CurrencyCode,
  conversion?: AssetTrendCurrencyConversion
): number {
  if (!conversion || currency === conversion.baseCurrency) {
    return nativeMinor;
  }
  const rate =
    rateToBaseFromRatesPerBase(conversion.rates, conversion.baseCurrency, currency) ?? 1;
  return convertMinorUnits(nativeMinor, currency, conversion.baseCurrency, rate);
}

function summarizeBalances(
  anchors: readonly TrendAccountAnchor[],
  balances: ReadonlyMap<string, number>,
  conversion?: AssetTrendCurrencyConversion
): AssetTrendTotals {
  let netWorthCents = 0;
  let totalAssetsCents = 0;
  let totalLiabilitiesCents = 0;
  for (const anchor of anchors) {
    const balance = convertTrendAmount(
      balances.get(anchor.id) ?? 0,
      anchor.currency,
      conversion
    );
    if (anchor.includeInNetWorth) {
      netWorthCents += balance;
    }
    const counted = anchor.includeInTotalAssets || anchor.includeInNetWorth;
    if (anchor.includeInTotalAssets && balance >= 0) {
      totalAssetsCents += balance;
    }
    if (counted && balance < 0) {
      totalLiabilitiesCents += Math.abs(balance);
    }
  }
  return { netWorthCents, totalAssetsCents, totalLiabilitiesCents };
}

/** 由当前月键生成升序月份键区间（含两端） */
export function buildMonthKeyRange(startMonthKey: string, endMonthKey: string): string[] {
  const keys: string[] = [];
  let cursor = startMonthKey;
  // 防御：起点晚于终点时返回空
  while (cursor <= endMonthKey) {
    keys.push(cursor);
    cursor = shiftMonthKey(cursor, 1);
  }
  return keys;
}

/**
 * 锚点逆推回放：从当前余额出发，按 occurred_on 降序逐笔减去增量，
 * 每跨过一个月份边界就快照该月末（即「刚回放完该月最后一笔」后）的汇总值。
 * transactions 无需预排序（内部按 occurredOn 降序稳定排序，同日顺序不影响月末快照）。
 */
export function computeAssetTrendSeries(params: {
  accounts: readonly Account[];
  transactions: readonly AssetTrendTransaction[];
  currentMonthKey: string;
  range: AssetTrendRange;
  conversion?: AssetTrendCurrencyConversion;
}): AssetTrendSeries {
  const anchors = filterTrendAccounts(params.accounts);
  const anchorIds = new Set(anchors.map((a) => a.id));
  const balances = new Map<string, number>(anchors.map((a) => [a.id, a.balanceCents]));
  const current = summarizeBalances(anchors, balances, params.conversion);

  // 只回放参与账户相关的流水；无关账户流水不影响任何快照
  const relevant = params.transactions.filter(
    (tx) => anchorIds.has(tx.accountId) || (tx.toAccountId !== null && anchorIds.has(tx.toAccountId))
  );
  const sorted = [...relevant].sort((a, b) =>
    a.occurredOn < b.occurredOn ? 1 : a.occurredOn > b.occurredOn ? -1 : 0
  );

  const earliestMonthKey =
    sorted.length > 0 ? sorted[sorted.length - 1]!.occurredOn.slice(0, 7) : null;

  let startMonthKey: string;
  if (params.range === '6m') {
    startMonthKey = shiftMonthKey(params.currentMonthKey, -5);
  } else if (params.range === '12m') {
    startMonthKey = shiftMonthKey(params.currentMonthKey, -11);
  } else {
    startMonthKey =
      earliestMonthKey !== null && earliestMonthKey < params.currentMonthKey
        ? earliestMonthKey
        : params.currentMonthKey;
  }
  const monthKeys = buildMonthKeyRange(startMonthKey, params.currentMonthKey);
  const wanted = new Set(monthKeys);

  // snapshots[monthKey] = 该月月末余额：从锚点逐笔减去「该月之后」的全部增量
  const snapshots = new Map<string, AssetTrendTotals>();

  // 先按月聚合参与账户的净增量，再从锚点逐月回滚：
  // endOf(M) = 当前锚点 − Σ(delta of months > M)。
  const monthlyNet = new Map<string, Map<string, number>>();
  for (const tx of sorted) {
    let deltas: BalanceDelta[];
    try {
      deltas = computeBalanceDeltas(tx);
    } catch {
      continue; // 脏数据（如转账缺对端）跳过，不影响其余回放
    }
    const txMonth = tx.occurredOn.slice(0, 7);
    let bucket = monthlyNet.get(txMonth);
    if (!bucket) {
      bucket = new Map<string, number>();
      monthlyNet.set(txMonth, bucket);
    }
    for (const delta of deltas) {
      if (anchorIds.has(delta.accountId)) {
        bucket.set(delta.accountId, (bucket.get(delta.accountId) ?? 0) + delta.deltaCents);
      }
    }
  }

  // 若存在未来月份流水（occurred_on 晚于当前月），回滚前先从锚点扣除，防止全部历史月份整体偏移
  for (const [txMonth, bucket] of monthlyNet.entries()) {
    if (txMonth > params.currentMonthKey) {
      for (const [accountId, net] of bucket.entries()) {
        balances.set(accountId, (balances.get(accountId) ?? 0) - net);
      }
    }
  }

  // 从当前月向过去走：进入月份 M 时，balances 已减去所有 > M 月的增量（含未来月份），
  // 即 M 的月末值；定格后再减去 M 月自身增量，得到 M-1 的月末值。
  let cursorMonth = params.currentMonthKey;
  while (cursorMonth >= startMonthKey) {
    if (wanted.has(cursorMonth) && !snapshots.has(cursorMonth)) {
      snapshots.set(cursorMonth, summarizeBalances(anchors, balances, params.conversion));
    }
    const bucket = monthlyNet.get(cursorMonth);
    if (bucket) {
      for (const [accountId, net] of bucket.entries()) {
        balances.set(accountId, (balances.get(accountId) ?? 0) - net);
      }
    }
    cursorMonth = shiftMonthKey(cursorMonth, -1);
  }

  const points: AssetTrendPoint[] = monthKeys.map((monthKey) => {
    const snap = snapshots.get(monthKey) ?? current;
    return {
      monthKey,
      label: `${Number(monthKey.slice(5, 7))}月`,
      netWorthCents: snap.netWorthCents,
      totalAssetsCents: snap.totalAssetsCents,
      totalLiabilitiesCents: snap.totalLiabilitiesCents,
      isCurrent: monthKey === params.currentMonthKey,
    };
  });

  return {
    points,
    current,
    earliestMonthKey,
  };
}

/**
 * 计算指定月份的净资产变化归因：只统计参与净资产口径（未归档且 includeInNetWorth）的账户增量，
 * 用与趋势回放相同的 computeBalanceDeltas，确保收入/支出/退款/转账/调账贡献可核对。
 */
export function computeAssetMonthAttributions(params: {
  accounts: readonly Account[];
  transactions: readonly AssetTrendTransaction[];
  monthKeys: readonly string[];
  conversion?: AssetTrendCurrencyConversion;
}): Record<string, AssetMonthAttribution> {
  const anchors = filterTrendAccounts(params.accounts);
  const netWorthAccountIds = new Set(
    anchors.filter((anchor) => anchor.includeInNetWorth).map((anchor) => anchor.id)
  );
  const currencyById = new Map(anchors.map((anchor) => [anchor.id, anchor.currency]));
  const targetMonths = new Set(params.monthKeys);
  const out: Record<string, AssetMonthAttribution> = {};
  for (const monthKey of params.monthKeys) {
    out[monthKey] = {
      deltaCents: 0,
      incomeCents: 0,
      expenseCents: 0,
      refundCents: 0,
      transferCents: 0,
      adjustmentCents: 0,
      otherCents: 0,
      residualCents: 0,
    };
  }

  for (const tx of params.transactions) {
    const monthKey = tx.occurredOn.slice(0, 7);
    if (!targetMonths.has(monthKey)) continue;
    let deltas: BalanceDelta[];
    try {
      deltas = computeBalanceDeltas(tx);
    } catch {
      continue;
    }
    let contribution = 0;
    for (const delta of deltas) {
      if (netWorthAccountIds.has(delta.accountId)) {
        contribution += convertTrendAmount(
          delta.deltaCents,
          currencyById.get(delta.accountId) ?? 'CNY',
          params.conversion
        );
      }
    }
    if (contribution === 0) continue;
    const bucket = out[monthKey]!;
    bucket.deltaCents += contribution;
    switch (tx.type) {
      case 'income':
        bucket.incomeCents += contribution;
        break;
      case 'expense':
        bucket.expenseCents += contribution;
        break;
      case 'refund':
        bucket.refundCents += contribution;
        break;
      case 'transfer':
      case 'repayment':
        bucket.transferCents += contribution;
        break;
      case 'adjustment':
        bucket.adjustmentCents += contribution;
        break;
      default:
        bucket.otherCents += contribution;
        break;
    }
  }
  return out;
}

/**
 * 生成各月洞察：环比变化、净资产增长率（基期非正不计算）、资产负债率与变化来源及残差。
 */
export function buildAssetTrendInsights(params: {
  points: readonly AssetTrendPoint[];
  accounts: readonly Account[];
  transactions: readonly AssetTrendTransaction[];
  conversion?: AssetTrendCurrencyConversion;
}): AssetTrendInsights {
  const monthKeys = params.points.map((point) => point.monthKey);
  const attributions = computeAssetMonthAttributions({
    accounts: params.accounts,
    transactions: params.transactions,
    monthKeys,
    conversion: params.conversion,
  });
  const months: Record<string, AssetTrendMonthInsights> = {};
  for (let i = 0; i < params.points.length; i += 1) {
    const point = params.points[i]!;
    const prev = i > 0 ? params.points[i - 1]! : null;
    const deltaCents = prev ? point.netWorthCents - prev.netWorthCents : null;
    const growthPercent =
      prev && prev.netWorthCents > 0
        ? Math.round(((point.netWorthCents - prev.netWorthCents) / prev.netWorthCents) * 1000) /
          10
        : null;
    const debtRatioPercent =
      point.totalAssetsCents > 0
        ? Math.round((point.totalLiabilitiesCents / point.totalAssetsCents) * 1000) / 10
        : null;
    let attribution: AssetMonthAttribution | null = null;
    if (deltaCents !== null) {
      const base = attributions[point.monthKey]!;
      const explained =
        base.incomeCents +
        base.expenseCents +
        base.refundCents +
        base.transferCents +
        base.adjustmentCents +
        base.otherCents;
      attribution = { ...base, deltaCents, residualCents: deltaCents - explained };
    }
    months[point.monthKey] = {
      monthKey: point.monthKey,
      deltaCents,
      growthPercent,
      debtRatioPercent,
      attribution,
    };
  }
  return { months };
}