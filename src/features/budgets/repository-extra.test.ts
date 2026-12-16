import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { createCategory, listCategories } from '../categories/service';
import { setRefundAccountingMode } from '../settings/repository';
import { createRefundTransaction, createTransaction } from '../transactions/service';
import {
  getBudgetConfig,
  getMonthlyCategoryExpenses,
  reconcileBudgetConfigOnCategoryDelete,
  saveBudgetConfig,
} from './repository';
import {
  computeDailyBudgetAllowance,
  DEFAULT_BUDGET_CONFIG,
  parseBudgetConfig,
  withBudgetMonthSnapshot,
} from './rules';
import type { BudgetConfig } from './types';

describe('budgets 二级预算、每日可用与跨月快照', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('解析配置兼容旧版并过滤非法二级预算与月度快照，最多保留 24 个月', () => {
    const parsed = parseBudgetConfig(
      JSON.stringify({
        enabled: true,
        monthlyTotalCents: 100000.9,
        categoryBudgetsCents: { cat_exp_food: 50000, bad: -1, '': 100 },
        subCategoryBudgetsCents: { cat_child_1: 20000, zero: 0, huge: 9e15 },
        warningPercent: 90,
        monthlyPlans: {
          '2026-11': {
            monthlyTotalCents: 80000,
            warningPercent: 70,
            categoryBudgetsCents: { cat_exp_food: 40000 },
            subCategoryBudgetsCents: { cat_child_1: 10000 },
          },
          '2026-13': { monthlyTotalCents: 1 },
          'bad': { monthlyTotalCents: 1 },
        },
      })
    );
    expect(parsed).toEqual({
      enabled: true,
      monthlyTotalCents: 100000,
      categoryBudgetsCents: { cat_exp_food: 50000 },
      subCategoryBudgetsCents: { cat_child_1: 20000 },
      warningPercent: 90,
      monthlyPlans: {
        '2026-11': {
          monthlyTotalCents: 80000,
          warningPercent: 70,
          categoryBudgetsCents: { cat_exp_food: 40000 },
          subCategoryBudgetsCents: { cat_child_1: 10000 },
        },
      },
    });

    const legacy = parseBudgetConfig(
      JSON.stringify({ enabled: true, monthlyTotalCents: 50000, categoryBudgetsCents: { cat_exp_food: 10000 }, warningPercent: 80 })
    );
    expect(legacy.subCategoryBudgetsCents).toEqual({});
    expect(legacy.monthlyPlans).toEqual({});

    let config: BudgetConfig = { ...DEFAULT_BUDGET_CONFIG, enabled: true };
    for (let index = 0; index < 26; index += 1) {
      const year = 2025 + Math.floor(index / 12);
      const month = (index % 12) + 1;
      const key = `${year}-${String(month).padStart(2, '0')}`;
      config = withBudgetMonthSnapshot(
        {
          ...config,
          monthlyTotalCents: (index + 1) * 1000,
          subCategoryBudgetsCents: { cat_child_1: (index + 1) * 100 },
        },
        key
      );
    }
    expect(Object.keys(config.monthlyPlans)).toHaveLength(24);
    expect(config.monthlyPlans['2025-01']).toBeUndefined();
    expect(config.monthlyPlans['2025-02']).toBeUndefined();
    expect(config.monthlyPlans['2025-03']).toBeDefined();
    expect(config.monthlyPlans['2026-12']?.monthlyTotalCents ?? 0).toBeGreaterThan(0);
  });

  it('每日可用：剩余天数含今天，超支为 0，非当月或非法输入返回 null', () => {
    expect(
      computeDailyBudgetAllowance({
        budgetCents: 300000,
        spentCents: 100000,
        monthKey: '2026-11',
        todayIso: '2026-11-21',
      })
    ).toEqual({ remainingCents: 200000, daysLeft: 10, dailyAvailableCents: 20000 });

    expect(
      computeDailyBudgetAllowance({
        budgetCents: 300000,
        spentCents: 350000,
        monthKey: '2026-11',
        todayIso: '2026-11-21',
      })
    ).toEqual({ remainingCents: -50000, daysLeft: 10, dailyAvailableCents: 0 });

    expect(
      computeDailyBudgetAllowance({
        budgetCents: 0,
        spentCents: 0,
        monthKey: '2026-11',
        todayIso: '2026-11-21',
      })
    ).toBeNull();
    expect(
      computeDailyBudgetAllowance({
        budgetCents: 100000,
        spentCents: 0,
        monthKey: '2026-10',
        todayIso: '2026-11-21',
      })
    ).toBeNull();
    expect(
      computeDailyBudgetAllowance({
        budgetCents: 100000,
        spentCents: 0,
        monthKey: '2026-11',
        todayIso: '2026-11-31',
      })
    ).toBeNull();
  });

  it('按月统计分类净支出（含二级子类与退款抵扣），并随分类删除清理预算与快照', async () => {
    const categories = await listCategories(db);
    const food = categories.find((cat) => cat.id === 'cat_exp_food')!;
    expect(food.parentId).toBeNull();
    const coffee = await createCategory(db, {
      name: '咖啡茶饮',
      type: 'expense',
      icon: 'cafe-outline',
      color: '#B45309',
      parentId: food.id,
    });

    const coffeeExpense = await createTransaction(db, {
      type: 'expense',
      amountCents: 5000,
      categoryId: coffee.id,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-10',
    });
    await createRefundTransaction(db, {
      originalTransactionId: coffeeExpense.id,
      amountCents: 1200,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      occurredOn: '2026-12-12',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 2000,
      categoryId: food.id,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-15',
    });
    await createTransaction(db, {
      type: 'expense',
      amountCents: 7000,
      categoryId: coffee.id,
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-12-01',
    });

    expect((await getMonthlyCategoryExpenses(db, '2026-11')).byRoot[food.id]).toBe(7000);
    await setRefundAccountingMode(db, 'offset');
    const nov = await getMonthlyCategoryExpenses(db, '2026-11');
    expect(nov.byRoot[food.id]).toBe(5000 - 1200 + 2000);
    expect(nov.byCategory[coffee.id]).toBe(5000 - 1200);
    expect(nov.byCategory[food.id]).toBe(2000);
    expect(nov.byRoot[coffee.id]).toBeUndefined();
    const dec = await getMonthlyCategoryExpenses(db, '2026-12');
    expect(dec.byRoot[food.id]).toBe(7000);

    await saveBudgetConfig(db, {
      enabled: true,
      monthlyTotalCents: 100000,
      categoryBudgetsCents: { [food.id]: 20000, other_root: 3000 },
      subCategoryBudgetsCents: { [coffee.id]: 20000, other_child: 5000 },
      warningPercent: 85,
      monthlyPlans: {
        '2026-10': {
          monthlyTotalCents: 90000,
          warningPercent: 80,
          categoryBudgetsCents: { [food.id]: 18000, other_root: 3000 },
          subCategoryBudgetsCents: { [coffee.id]: 15000, other_child: 5000 },
        },
        '2026-11': {
          monthlyTotalCents: 100000,
          warningPercent: 85,
          categoryBudgetsCents: { [food.id]: 20000 },
          subCategoryBudgetsCents: { [coffee.id]: 20000 },
        },
      },
    });

    // 删除二级分类：移除其二级预算与快照引用，一级预算不受影响
    const changed = await db.withTransaction((tx) =>
      reconcileBudgetConfigOnCategoryDelete(tx, {
        removedCategoryIds: new Set([coffee.id]),
        targetRootCategoryId: null,
        updatedAt: '2026-11-30T00:00:00.000Z',
      })
    );
    expect(changed).toBe(true);
    const afterChild = await getBudgetConfig(db);
    expect(afterChild.subCategoryBudgetsCents).toEqual({ other_child: 5000 });
    expect(afterChild.categoryBudgetsCents).toEqual({ [food.id]: 20000, other_root: 3000 });
    expect(afterChild.monthlyPlans['2026-10']?.subCategoryBudgetsCents).toEqual({
      other_child: 5000,
    });
    expect(afterChild.monthlyPlans['2026-11']?.subCategoryBudgetsCents).toEqual({});

    // 删除一级分类并合并到目标：一级预算迁移到目标，快照中只清理不迁移
    const changedRoot = await db.withTransaction((tx) =>
      reconcileBudgetConfigOnCategoryDelete(tx, {
        removedCategoryIds: new Set([food.id]),
        targetRootCategoryId: 'cat_exp_other',
        updatedAt: '2026-12-01T00:00:00.000Z',
      })
    );
    expect(changedRoot).toBe(true);
    const afterRoot = await getBudgetConfig(db);
    expect(afterRoot.categoryBudgetsCents).toEqual({
      cat_exp_other: 20000,
      other_root: 3000,
    });
    expect(afterRoot.monthlyPlans['2026-10']?.categoryBudgetsCents).toEqual({
      other_root: 3000,
    });

    // 再次执行无变化则返回 false
    const noChange = await db.withTransaction((tx) =>
      reconcileBudgetConfigOnCategoryDelete(tx, {
        removedCategoryIds: new Set([food.id]),
        targetRootCategoryId: 'cat_exp_other',
        updatedAt: '2026-12-01T00:00:00.000Z',
      })
    );
    expect(noChange).toBe(false);
  });
});
