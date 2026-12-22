/**
 * 常用推荐计算模型与纯规则（独立于 React Native 运行时，供服务层与 Vitest 单测复用）：
 * - 候选：近 30 天活跃收支流水按「类型 + 分类 + 金额 + 账户」四元组聚合（金额保持精确匹配，保证一键入账金额真实）；
 * - 加权模型：近 7 天（含今天）每笔权重 3、8–14 天前每笔权重 2、15–30 天前每笔权重 1，
 *   等价得分 = 总次数 + 2 × 近 7 天次数 + 1 × 8–14 天次数；
 * - 常用门槛：窗口内至少出现 2 次；按得分降序、总次数降序、最近发生日期降序、四元组签名升序稳定排序；
 * - 签名口径：type + categoryId + accountId + amountCents 四元组；
 * - 与任一活跃自定义模板同签名的推荐视为「已覆盖」，从推荐中剔除；
 * - 推荐列表内部按同签名去重（保留先出现者，即排名更高项）；
 * - 扇形极速入口补位：优先自定义模板，不足以填满容量时用推荐补足。
 */
import { normalizeCurrencyCode, type CurrencyCode } from '../../shared/currency/currency';
import { shiftIsoDate } from '../../shared/date/date';
import { MAX_RADIAL_QUICK_ITEMS } from './radial-menu-rules';
import type { QuickRecommendationCandidate, QuickRecordButtonItem } from './types';

/** 推荐统计窗口（含今日共 30 个自然日） */
export const RECOMMENDATION_WINDOW_DAYS = 30;
/** 近期加权窗口：近 7 天（含今天）每笔权重 3 */
export const RECOMMENDATION_RECENT_DAYS = 7;
/** 中期加权窗口：8–14 天前每笔权重 2 */
export const RECOMMENDATION_MID_DAYS = 14;
/** 同一模式窗口内至少出现 2 次才算「常用」 */
export const MIN_RECOMMENDED_USAGE = 2;
/** 推荐返回上限（面板展示前 2 条，扇形与批量追加条最多取用 8 条） */
export const MAX_RECOMMENDATIONS = 8;

/** 相对基础权重 1 的额外加分：近 7 天 +2（总权重 3），8–14 天 +1（总权重 2） */
const RECENT_EXTRA_WEIGHT = 2;
const MID_EXTRA_WEIGHT = 1;

export interface RecommendationWindow {
  /** 窗口起始日（含），即今天减 29 天 */
  sinceIso: string;
  /** 窗口截止日（含），即今天；未来日期流水不参与推荐 */
  untilIso: string;
  /** 近 7 天起始日（含），即今天减 6 天 */
  recentStartIso: string;
  /** 8–14 天档起始日（含），即今天减 13 天；上界为 recentStartIso 前一日 */
  midStartIso: string;
}

/** 解析推荐窗口与分档边界：近 7 天 = [今天-6, 今天]，8–14 天 = [今天-13, 今天-7] */
export function resolveRecommendationWindow(todayIso: string): RecommendationWindow {
  return {
    sinceIso: shiftIsoDate(todayIso, -(RECOMMENDATION_WINDOW_DAYS - 1)),
    untilIso: todayIso,
    recentStartIso: shiftIsoDate(todayIso, -(RECOMMENDATION_RECENT_DAYS - 1)),
    midStartIso: shiftIsoDate(todayIso, -(RECOMMENDATION_MID_DAYS - 1)),
  };
}

/** 覆盖判定只读取四元组字段；额外展示字段（名称/备注等）不参与签名 */
export type QuickButtonSignatureSource = Pick<
  QuickRecordButtonItem,
  'type' | 'categoryId' | 'accountId' | 'amountCents'
>;

/** 生成推荐覆盖判定的四元组签名（type|categoryId|accountId|amountCents） */
export function quickButtonSignature(item: QuickButtonSignatureSource): string {
  return `${item.type}|${item.categoryId}|${item.accountId}|${item.amountCents}`;
}

/** 加权频次得分：近 7 天每笔 3 分、8–14 天前每笔 2 分、其余窗口内每笔 1 分 */
export function recommendationScore(
  candidate: Pick<QuickRecommendationCandidate, 'usageCount' | 'recentCount' | 'midCount'>
): number {
  return (
    candidate.usageCount +
    RECENT_EXTRA_WEIGHT * candidate.recentCount +
    MID_EXTRA_WEIGHT * candidate.midCount
  );
}

function compareRecommendationCandidates(
  a: QuickRecommendationCandidate,
  b: QuickRecommendationCandidate
): number {
  const scoreDiff = recommendationScore(b) - recommendationScore(a);
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  if (b.usageCount !== a.usageCount) {
    return b.usageCount - a.usageCount;
  }
  if (a.lastOccurredOn !== b.lastOccurredOn) {
    return a.lastOccurredOn < b.lastOccurredOn ? 1 : -1;
  }
  const signatureA = quickButtonSignature(a.item);
  const signatureB = quickButtonSignature(b.item);
  return signatureA < signatureB ? -1 : signatureA > signatureB ? 1 : 0;
}

/**
 * 常用推荐排名：先过滤窗口内不足 2 次的偶发模式，再按加权模型稳定排序，
 * 复用覆盖过滤（剔除活跃模板同签名并去重）后截取 limit 项。
 */
export function rankRecommendedQuickButtons(
  candidates: readonly QuickRecommendationCandidate[],
  activeTemplates: readonly QuickButtonSignatureSource[],
  limit: number = MAX_RECOMMENDATIONS
): QuickRecordButtonItem[] {
  if (limit <= 0) {
    return [];
  }
  const ranked = candidates
    .filter((candidate) => candidate.usageCount >= MIN_RECOMMENDED_USAGE)
    .sort(compareRecommendationCandidates)
    .map((candidate) => candidate.item);
  return filterUncoveredRecommendations(ranked, activeTemplates).slice(0, limit);
}

/** 冷启动推荐模板定义：分类缺失/停用时跳过；金额为固定建议值（分） */
export interface StarterQuickTemplateSpec {
  categoryId: string;
  amountCents: number;
}

/**
 * 默认推荐模板：无高频常用推荐时展示的日常起步快捷项，顺序即展示优先级。
 * 金额仅作为可一键入账/常驻的初始建议（堂食外卖 ¥20、公交地铁 ¥5、水果零饮 ¥15、日用百货 ¥30、食材调料 ¥30）。
 */
export const STARTER_QUICK_TEMPLATE_SPECS: readonly StarterQuickTemplateSpec[] = [
  { categoryId: 'cat_exp_food_lunch', amountCents: 2000 },
  { categoryId: 'cat_exp_transport_metro', amountCents: 500 },
  { categoryId: 'cat_exp_food_drinks', amountCents: 1500 },
  { categoryId: 'cat_exp_shopping_daily', amountCents: 3000 },
  { categoryId: 'cat_exp_food_dinner', amountCents: 3000 },
];

export interface StarterQuickTemplateCategory {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export interface StarterQuickTemplateContext {
  categories: readonly StarterQuickTemplateCategory[];
  expenseAccount: { id: string; name: string; currency?: CurrencyCode } | null;
}

/**
 * 构建冷启动推荐模板：仅在窗口内没有高频常用推荐时由服务层调用；
 * 跳过缺失/停用分类，无可用支出账户时返回空；输出仍复用模板覆盖过滤与上限截断。
 */
export function buildStarterRecommendedQuickButtons(
  context: StarterQuickTemplateContext,
  activeTemplates: readonly QuickButtonSignatureSource[],
  limit: number = MAX_RECOMMENDATIONS
): QuickRecordButtonItem[] {
  const account = context.expenseAccount;
  if (!account || limit <= 0) {
    return [];
  }
  const categoryById = new Map(context.categories.map((category) => [category.id, category]));
  const starters: QuickRecordButtonItem[] = [];
  for (const spec of STARTER_QUICK_TEMPLATE_SPECS) {
    const category = categoryById.get(spec.categoryId);
    if (!category) {
      continue;
    }
    starters.push({
      id: `sugg_expense_${category.id}_${spec.amountCents}_${account.id}`,
      source: 'suggested',
      name: category.name,
      type: 'expense',
      amountCents: spec.amountCents,
      categoryId: category.id,
      categoryName: category.name,
      categoryIcon: category.icon,
      categoryColor: category.color,
      accountId: account.id,
      accountName: account.name,
      currency: normalizeCurrencyCode(account.currency),
      note: '',
    });
  }
  return filterUncoveredRecommendations(starters, activeTemplates).slice(0, limit);
}

/**
 * 过滤常用推荐：剔除已被活跃自定义模板覆盖的签名，并对推荐内部同签名去重。
 * 保持入参顺序（由排名规则给出的加权得分降序），不做任何排序。
 */
export function filterUncoveredRecommendations(
  recommendations: readonly QuickRecordButtonItem[],
  activeTemplates: readonly QuickButtonSignatureSource[]
): QuickRecordButtonItem[] {
  const seen = new Set(activeTemplates.map(quickButtonSignature));
  const result: QuickRecordButtonItem[] = [];
  for (const item of recommendations) {
    const signature = quickButtonSignature(item);
    if (seen.has(signature)) {
      continue;
    }
    seen.add(signature);
    result.push(item);
  }
  return result;
}

/**
 * 扇形长按菜单补位：自定义模板优先，不足以填满 capacity（默认扇形最大 5 项）时用推荐补足。
 * 推荐已由覆盖过滤保证与模板签名互斥，此处不再二次去重。
 */
export function fillRadialQuickItems(
  custom: readonly QuickRecordButtonItem[],
  recommendations: readonly QuickRecordButtonItem[],
  capacity: number = MAX_RADIAL_QUICK_ITEMS
): QuickRecordButtonItem[] {
  if (custom.length >= capacity) {
    return custom.slice(0, capacity);
  }
  return [...custom, ...recommendations.slice(0, capacity - custom.length)];
}
