import type { SqlExecutor } from '../../db/types';
import type { TraceStep } from '../../shared/diagnostics/logger';
import { reconcileBudgetConfigOnCategoryDelete } from '../budgets/repository';
import { parseRecurringPlans, RECURRING_PLANS_SETTING_KEY } from '../recurring/rules';
import {
  getAppSetting,
  parseSettleCategoryMemory,
  setAppSetting,
  SETTLE_CATEGORY_MEMORY_KEY,
} from '../settings/repository';
import type { Category, CategoryType } from './types';

/** 清理引用待删分类树（含子分类）的快捷记账模板，避免物理删分类触发 SQLite 外键错误 */
export async function deleteTemplatesUnderCategory(
  tx: SqlExecutor,
  id: string,
  step: TraceStep
): Promise<void> {
  const templates = await tx.getAll<Record<string, unknown>>(
    `SELECT * FROM quick_templates
     WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
    [id, id]
  );
  step('清理引用该分类的快捷模板', { templates });
  await tx.run(
    `DELETE FROM quick_templates
     WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
    [id, id]
  );
}

/**
 * 物理删除分类树时在当前事务内联动迁移/清理 app_settings 业务引用：
 * - recurring_plans_v1：有目标分类则迁移 categoryId，否则停用计划并清空 categoryId；
 * - budget_config_v1：清理或合并迁移 categoryBudgetsCents；
 * - settle_category_memory_v1：清空指向待删分类树的记忆条目。
 */
export async function reconcileCategorySettingsOnDelete(
  tx: SqlExecutor,
  params: {
    removedCategoryIds: ReadonlySet<string>;
    targetCategory: Category | null;
    sourceType: CategoryType;
    now: string;
    mergeInto: TraceStep;
  }
): Promise<void> {
  const { removedCategoryIds, targetCategory, sourceType, now, mergeInto } = params;

  const rawPlans = await getAppSetting(tx, RECURRING_PLANS_SETTING_KEY);
  if (rawPlans !== null) {
    const plans = parseRecurringPlans(rawPlans);
    let plansChanged = false;
    const nextPlans = plans.map((plan) => {
      if (plan.categoryId === null || !removedCategoryIds.has(plan.categoryId)) {
        return plan;
      }
      plansChanged = true;
      return targetCategory
        ? { ...plan, categoryId: targetCategory.id, updatedAt: now }
        : { ...plan, enabled: false, categoryId: null, updatedAt: now };
    });
    if (plansChanged) {
      await setAppSetting(tx, RECURRING_PLANS_SETTING_KEY, JSON.stringify(nextPlans), now, {
        module: 'recurring',
        event: 'recurring_plans_reconciled_on_category_delete',
        mergeInto,
      });
    }
  }

  await reconcileBudgetConfigOnCategoryDelete(tx, {
    removedCategoryIds,
    targetRootCategoryId:
      targetCategory && sourceType === 'expense'
        ? (targetCategory.parentId ?? targetCategory.id)
        : null,
    updatedAt: now,
    mergeInto,
  });

  const rawMemory = await getAppSetting(tx, SETTLE_CATEGORY_MEMORY_KEY);
  if (rawMemory !== null) {
    const memory = parseSettleCategoryMemory(rawMemory);
    const clearIncome =
      memory.incomeCategoryId !== null && removedCategoryIds.has(memory.incomeCategoryId);
    const clearExpense =
      memory.expenseCategoryId !== null && removedCategoryIds.has(memory.expenseCategoryId);
    if (clearIncome || clearExpense) {
      await setAppSetting(
        tx,
        SETTLE_CATEGORY_MEMORY_KEY,
        JSON.stringify({
          incomeCategoryId: clearIncome ? null : memory.incomeCategoryId,
          expenseCategoryId: clearExpense ? null : memory.expenseCategoryId,
        }),
        now,
        { event: 'settle_category_memory_updated', mergeInto }
      );
    }
  }
}
