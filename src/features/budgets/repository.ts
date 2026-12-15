import type { SqlExecutor } from '../../db/types';
import { getMonthDateRange } from '../../shared/date/date';
import type { TraceStep } from '../../shared/diagnostics/logger';
import { MAX_AMOUNT_CENTS } from '../../shared/money/money';
import { getAppSetting, setAppSetting } from '../settings/repository';
import { BUDGET_CONFIG_SETTING_KEY, parseBudgetConfig } from './rules';
import type { BudgetConfig } from './types';

interface CategoryNetExpenseRow {
  root_category_id: string;
  net_cents: number | null;
}

export async function getBudgetConfig(db: SqlExecutor): Promise<BudgetConfig> {
  const raw = await getAppSetting(db, BUDGET_CONFIG_SETTING_KEY);
  return parseBudgetConfig(raw);
}

export async function saveBudgetConfig(
  db: SqlExecutor,
  config: BudgetConfig
): Promise<void> {
  await setAppSetting(db, BUDGET_CONFIG_SETTING_KEY, JSON.stringify(config), undefined, {
    module: 'budgets',
    event: 'budget_config_updated',
  });
}

/**
 * 删除分类树时在当前事务内联动清理或合并迁移 `budget_config_v1` 中对应的分类预算：
 * - 被删分类 ID（含子分类）从 `categoryBudgetsCents` 中移除；
 * - 若提供了有效目标一级分类 `targetRootCategoryId`，将被删预算金额累加并入目标一级分类（上限钳制为 MAX_AMOUNT_CENTS）。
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
  const nextBudgets: Record<string, number> = {};
  let migratedCents = 0;
  let changed = false;

  for (const [catId, amountCents] of Object.entries(config.categoryBudgetsCents)) {
    if (params.removedCategoryIds.has(catId)) {
      migratedCents += amountCents;
      changed = true;
    } else {
      nextBudgets[catId] = amountCents;
    }
  }
  if (!changed) {
    return false;
  }

  if (
    params.targetRootCategoryId &&
    !params.removedCategoryIds.has(params.targetRootCategoryId) &&
    migratedCents > 0
  ) {
    const existingTarget = nextBudgets[params.targetRootCategoryId] ?? 0;
    nextBudgets[params.targetRootCategoryId] = Math.min(
      MAX_AMOUNT_CENTS,
      existingTarget + migratedCents
    );
  }

  await setAppSetting(
    tx,
    BUDGET_CONFIG_SETTING_KEY,
    JSON.stringify({ ...config, categoryBudgetsCents: nextBudgets }),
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
 * 统计指定月份按一级支出分类聚合的净支出（同月退款自动抵扣所属一级分类支出）。
 */
export async function getMonthlyRootCategoryExpenses(
  db: SqlExecutor,
  monthKey: string
): Promise<Record<string, number>> {
  const { start, end } = getMonthDateRange(monthKey);
  const rows = await db.getAll<CategoryNetExpenseRow>(
    `SELECT
       COALESCE(c.parent_id, c.id) AS root_category_id,
       SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents WHEN t.type = 'refund' THEN -t.amount_cents ELSE 0 END) AS net_cents
     FROM transactions t
     INNER JOIN categories c ON c.id = t.category_id
     WHERE t.type IN ('expense', 'refund')
       AND t.occurred_on >= ?
       AND t.occurred_on <= ?
     GROUP BY COALESCE(c.parent_id, c.id)`,
    [start, end]
  );

  const map: Record<string, number> = {};
  for (const row of rows) {
    map[row.root_category_id] = Math.max(0, row.net_cents ?? 0);
  }
  return map;
}
