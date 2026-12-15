import type { SqlExecutor } from '../../db/types';
import { getMonthDateRange } from '../../shared/date/date';
import type { TraceStep } from '../../shared/diagnostics/logger';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import { getAppSetting, setAppSetting } from '../settings/repository';
import { BUDGET_CONFIG_SETTING_KEY, parseBudgetConfig } from './rules';
import type { BudgetConfig, MonthlyBudgetPlan } from './types';

interface CategoryNetExpenseRow {
  root_category_id: string;
  category_id: string;
  net_cents: number | null;
}

export interface MonthlyBudgetExpenses {
  /** 一级分类（含其下全部二级）净支出，负值归零 */
  byRoot: Record<string, number>;
  /** 每个叶子/直接挂账分类的净支出，负值归零 */
  byCategory: Record<string, number>;
}

export async function getBudgetConfig(db: SqlExecutor): Promise<BudgetConfig> {
  const raw = await getAppSetting(db, BUDGET_CONFIG_SETTING_KEY);
  return parseBudgetConfig(raw);
}

export async function saveBudgetConfig(
  db: SqlExecutor,
  config: BudgetConfig
): Promise<void> {
  const normalized = parseBudgetConfig(JSON.stringify(config));
  await setAppSetting(db, BUDGET_CONFIG_SETTING_KEY, JSON.stringify(normalized), undefined, {
    module: 'budgets',
    event: 'budget_config_updated',
  });
}

function stripRemovedCategoryBudgets(
  budgets: Record<string, number>,
  removedCategoryIds: ReadonlySet<string>
): { next: Record<string, number>; removedCents: number; changed: boolean } {
  const next: Record<string, number> = {};
  let removedCents = 0;
  let changed = false;
  for (const [catId, amountCents] of Object.entries(budgets)) {
    if (removedCategoryIds.has(catId)) {
      changed = true;
      removedCents += amountCents;
    } else {
      next[catId] = amountCents;
    }
  }
  return { next, removedCents, changed };
}

/**
 * 删除分类树时在当前事务内联动清理或合并迁移 `budget_config_v1` 中对应的分类预算：
 * - 一级分类预算：被删 ID 从 `categoryBudgetsCents` 移除，若提供有效目标一级分类则合并到目标；
 * - 二级分类预算与历史月快照：移除指向被删分类的条目，不做错误合并；
 * - 历史快照里的旧分类预算同步剔除，避免复盘指向不存在的分类。
 */
export async function reconcileBudgetConfigOnCategoryDelete(
  tx: SqlExecutor,
  params: {
    removedCategoryIds: ReadonlySet<string>;
    targetRootCategoryId: string | null;
    updatedAt: string;
    mergeInto?: TraceStep;
  }
): Promise<boolean> {
  const raw = await getAppSetting(tx, BUDGET_CONFIG_SETTING_KEY);
  if (raw === null) {
    return false;
  }
  const config = parseBudgetConfig(raw);
  const rootResult = stripRemovedCategoryBudgets(
    config.categoryBudgetsCents,
    params.removedCategoryIds
  );
  const nextRootBudgets = rootResult.next;
  if (
    params.targetRootCategoryId &&
    !params.removedCategoryIds.has(params.targetRootCategoryId) &&
    rootResult.removedCents > 0
  ) {
    const existingTarget = nextRootBudgets[params.targetRootCategoryId] ?? 0;
    nextRootBudgets[params.targetRootCategoryId] = Math.min(
      MAX_AMOUNT_CENTS,
      existingTarget + rootResult.removedCents
    );
  }
  const subResult = stripRemovedCategoryBudgets(
    config.subCategoryBudgetsCents,
    params.removedCategoryIds
  );
  let monthlyChanged = false;
  const nextMonthlyPlans: Record<string, MonthlyBudgetPlan> = {};
  for (const [monthKey, plan] of Object.entries(config.monthlyPlans)) {
    const planRoots = stripRemovedCategoryBudgets(
      plan.categoryBudgetsCents,
      params.removedCategoryIds
    );
    const planSubs = stripRemovedCategoryBudgets(
      plan.subCategoryBudgetsCents,
      params.removedCategoryIds
    );
    if (planRoots.changed || planSubs.changed) {
      monthlyChanged = true;
      nextMonthlyPlans[monthKey] = {
        ...plan,
        categoryBudgetsCents: planRoots.next,
        subCategoryBudgetsCents: planSubs.next,
      };
    } else {
      nextMonthlyPlans[monthKey] = plan;
    }
  }
  if (!rootResult.changed && !subResult.changed && !monthlyChanged) {
    return false;
  }
  await setAppSetting(
    tx,
    BUDGET_CONFIG_SETTING_KEY,
    JSON.stringify({
      ...config,
      categoryBudgetsCents: nextRootBudgets,
      subCategoryBudgetsCents: subResult.next,
      monthlyPlans: nextMonthlyPlans,
    }),
    params.updatedAt,
    {
      module: 'budgets',
      event: 'budget_config_updated',
      mergeInto: params.mergeInto,
    }
  );
  return true;
}

/**
 * 统计指定月份按一级/叶子分类聚合的净支出（退款按归类抵扣；负值归零）。
 * 同一份参数化查询同时支撑一级预算、二级预算与月度复盘。
 */
export async function getMonthlyCategoryExpenses(
  db: SqlExecutor,
  monthKey: string
): Promise<MonthlyBudgetExpenses> {
  const { start, end } = getMonthDateRange(monthKey);
  const rows = await db.getAll<CategoryNetExpenseRow>(
    `SELECT
       COALESCE(c.parent_id, c.id) AS root_category_id,
       c.id AS category_id,
       SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents WHEN t.type = 'refund' THEN -t.amount_cents ELSE 0 END) AS net_cents
     FROM transactions t
     INNER JOIN categories c ON c.id = t.category_id
     WHERE t.type IN ('expense', 'refund')
       AND t.occurred_on >= ?
       AND t.occurred_on <= ?
     GROUP BY COALESCE(c.parent_id, c.id), c.id`,
    [start, end]
  );

  const rootRaw: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  for (const row of rows) {
    const net = row.net_cents ?? 0;
    rootRaw[row.root_category_id] = (rootRaw[row.root_category_id] ?? 0) + net;
    byCategory[row.category_id] = net;
  }
  const byRoot: Record<string, number> = {};
  for (const [rootId, net] of Object.entries(rootRaw)) {
    byRoot[rootId] = Math.max(0, net);
  }
  for (const catId of Object.keys(byCategory)) {
    byCategory[catId] = Math.max(0, byCategory[catId]!);
  }
  return { byRoot, byCategory };
}

/** 统计指定月份按一级支出分类聚合的净支出（兼容既有调用）。 */
export async function getMonthlyRootCategoryExpenses(
  db: SqlExecutor,
  monthKey: string
): Promise<Record<string, number>> {
  return (await getMonthlyCategoryExpenses(db, monthKey)).byRoot;
}
