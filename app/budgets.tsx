/**
 * 可选预算管理页：
 * - 默认关闭由用户手动开启；含月度总预算、二级分类预算、剩余日均可用与近 6 月预算复盘；
 * - 预算限额按自然月写入快照，后续调整不追溯改写历史月份。
 */
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  getBudgetConfig,
  getMonthlyCategoryExpenses,
  saveBudgetConfig,
} from '../src/features/budgets';
import { BudgetCategoryBudgetList } from '../src/features/budgets/components/BudgetCategoryBudgetList';
import {
  BudgetMonthlyReview,
  type BudgetReviewItem,
} from '../src/features/budgets/components/BudgetMonthlyReview';
import { BudgetTotalCard } from '../src/features/budgets/components/BudgetTotalCard';
import {
  computeBudgetProgress,
  computeDailyBudgetAllowance,
  DEFAULT_BUDGET_CONFIG,
  withBudgetMonthSnapshot,
} from '../src/features/budgets/rules';
import type { BudgetConfig } from '../src/features/budgets/types';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { useCurrency } from '../src/features/currency';
import { useSecurity } from '../src/features/security/security-context';
import { getDateRangeSummary } from '../src/features/transactions';
import {
  getCurrentMonthKey,
  getMonthDateRange,
  getTodayIsoDate,
} from '../src/shared/date/date';
import {
  getCurrencyDecimals,
  getCurrencyMeta,
} from '../src/shared/currency/currency';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import {
  centsToInputString,
  parseYuanToCents,
  truncateExcessDecimalsInput,
} from '../src/shared/money/money';
import { BottomSheet, type BottomSheetHandle } from '../src/shared/ui/BottomSheet';
import { Button } from '../src/shared/ui/Button';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SettingSwitchRow } from '../src/shared/ui/SettingRow';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

type EditBudgetTarget =
  | { kind: 'total'; title: string; currentCents: number }
  | { kind: 'category' | 'sub'; categoryId: string; title: string; currentCents: number };

export default function BudgetsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const monthKey = getCurrentMonthKey();
  const todayIso = getTodayIsoDate();
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<BudgetConfig>(DEFAULT_BUDGET_CONFIG);
  const [monthSpentCents, setMonthSpentCents] = useState(0);
  const [rootSpentMap, setRootSpentMap] = useState<Record<string, number>>({});
  const [childSpentMap, setChildSpentMap] = useState<Record<string, number>>({});
  const [expenseCategories, setExpenseCategories] = useState<Category[]>([]);
  const [reviewItems, setReviewItems] = useState<BudgetReviewItem[]>([]);
  const [pageError, setPageError] = useState<string | null>(null);

  const sheetRef = useRef<BottomSheetHandle>(null);
  const [editTarget, setEditTarget] = useState<EditBudgetTarget | null>(null);
  const { baseCurrency } = useCurrency();
  const [amountInput, setAmountInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { start, end } = getMonthDateRange(monthKey);
        const [cfg, summary, expenses, cats] = await Promise.all([
          getBudgetConfig(db),
          getDateRangeSummary(db, start, end),
          getMonthlyCategoryExpenses(db, monthKey),
          listCategories(db),
        ]);
        let resolved = cfg;
        if (cfg.enabled) {
          resolved = withBudgetMonthSnapshot(cfg, monthKey);
          if (resolved.monthlyPlans[monthKey] !== cfg.monthlyPlans[monthKey]) {
            await saveBudgetConfig(db, resolved);
          }
        }
        if (!active) return;
        setConfig(resolved);
        setMonthSpentCents(Math.max(0, summary.expenseCents));
        setRootSpentMap(expenses.byRoot);
        setChildSpentMap(expenses.byCategory);
        setExpenseCategories(
          cats.filter((c) => !c.isArchived && c.type === 'expense').sort((a, b) => {
            const aParent = a.parentId ?? a.id;
            const bParent = b.parentId ?? b.id;
            if (aParent !== bParent) return aParent.localeCompare(bParent);
            if (a.parentId === null && b.parentId !== null) return -1;
            if (a.parentId !== null && b.parentId === null) return 1;
            return a.sortOrder - b.sortOrder;
          })
        );
      } catch (err) {
        if (active) {
          setPageError(err instanceof Error ? err.message : '读取预算数据失败');
        }
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, monthKey, revision]);

  useEffect(() => {
    let active = true;
    const planKeys = Object.keys(config.monthlyPlans)
      .filter((key) => key < monthKey)
      .sort()
      .reverse()
      .slice(0, 6);
    void (async () => {
      await Promise.resolve();
      if (!config.enabled || planKeys.length === 0) {
        if (active) setReviewItems([]);
        return;
      }
      try {
        const items = await Promise.all(
          planKeys.map(async (key) => {
            const plan = config.monthlyPlans[key]!;
            const { start, end } = getMonthDateRange(key);
            const summary = await getDateRangeSummary(db, start, end);
            return {
              monthKey: key,
              plan,
              spentCents: Math.max(0, summary.expenseCents),
            } satisfies BudgetReviewItem;
          })
        );
        if (active) setReviewItems(items);
      } catch {
        if (active) setReviewItems([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [config.enabled, config.monthlyPlans, db, monthKey, revision]);

  const persist = useCallback(
    async (next: BudgetConfig) => {
      setPageError(null);
      const withSnapshot = withBudgetMonthSnapshot(next, monthKey);
      try {
        await saveBudgetConfig(db, withSnapshot);
        setConfig(withSnapshot);
        notifyChange();
      } catch (err) {
        hapticWarning();
        setPageError(err instanceof Error ? err.message : '保存预算失败');
      }
    },
    [db, monthKey, notifyChange]
  );

  const roots = useMemo(
    () => expenseCategories.filter((cat) => cat.parentId === null),
    [expenseCategories]
  );
  const childrenByRoot = useMemo(() => {
    const map: Record<string, Category[]> = {};
    for (const cat of expenseCategories) {
      if (cat.parentId) {
        const list = map[cat.parentId] ?? (map[cat.parentId] = []);
        list.push(cat);
      }
    }
    return map;
  }, [expenseCategories]);

  const totalProgress = useMemo(
    () =>
      computeBudgetProgress({
        budgetCents: config.monthlyTotalCents,
        spentCents: monthSpentCents,
        warningPercent: config.warningPercent,
      }),
    [config.monthlyTotalCents, config.warningPercent, monthSpentCents]
  );

  const dailyAllowance = useMemo(
    () =>
      config.enabled
        ? computeDailyBudgetAllowance({
            budgetCents: config.monthlyTotalCents,
            spentCents: monthSpentCents,
            monthKey,
            todayIso,
          })
        : null,
    [config.enabled, config.monthlyTotalCents, monthKey, monthSpentCents, todayIso]
  );

  const openEditor = (target: EditBudgetTarget) => {
    hapticLight();
    setEditTarget(target);
    setAmountInput(
      target.currentCents > 0 ? centsToInputString(target.currentCents, baseCurrency) : ''
    );
    setInputError(null);
  };

  const handleSaveAmount = async () => {
    if (!editTarget) return;
    const trimmed = amountInput.trim();
    let nextCents = 0;
    if (trimmed.length > 0) {
      const parsed = parseYuanToCents(trimmed, baseCurrency);
      if (parsed === null) {
        hapticWarning();
        setInputError(`请输入非负数字（${baseCurrency}，符合该币种小数位）`);
        return;
      }
      nextCents = parsed;
    }
    Keyboard.dismiss();

    let next: BudgetConfig;
    if (editTarget.kind === 'total') {
      next = { ...config, monthlyTotalCents: nextCents };
    } else if (editTarget.kind === 'category') {
      const nextMap = { ...config.categoryBudgetsCents };
      if (nextCents > 0) nextMap[editTarget.categoryId] = nextCents;
      else delete nextMap[editTarget.categoryId];
      next = { ...config, categoryBudgetsCents: nextMap };
    } else {
      const nextMap = { ...config.subCategoryBudgetsCents };
      if (nextCents > 0) nextMap[editTarget.categoryId] = nextCents;
      else delete nextMap[editTarget.categoryId];
      next = { ...config, subCategoryBudgetsCents: nextMap };
    }
    await persist(next);
    hapticSuccess();
    sheetRef.current?.dismiss();
  };

  return (
    <SafeScreen
      edges={['left', 'right']}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen options={{ title: '预算管理' }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          },
        ]}
      >
        {!loaded ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.action} />
          </View>
        ) : (
          <>
            <SurfaceCard>
              <SettingSwitchRow
                title="启用月度预算"
                subtitle="开启后对照当月支出、二级预算与每日可用金额，退款按高级设置处理"
                value={config.enabled}
                onValueChange={(v) => {
                  hapticLight();
                  void persist({ ...config, enabled: v });
                }}
              />
            </SurfaceCard>

            {pageError ? (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: theme.colors.expense, fontSize: 12, marginTop: 10 }}
              >
                {pageError}
              </Text>
            ) : null}

            {config.enabled ? (
              <>
                <BudgetTotalCard
                  monthKey={monthKey}
                  config={config}
                  totalProgress={totalProgress}
                  dailyAllowance={dailyAllowance}
                  amountsHidden={amountsHidden}
                  onEditTotal={() =>
                    openEditor({
                      kind: 'total',
                      title: '月度总预算',
                      currentCents: config.monthlyTotalCents,
                    })
                  }
                  onChangeWarning={(pct) => {
                    hapticLight();
                    void persist({ ...config, warningPercent: pct });
                  }}
                />

                <SectionHeader title="分类预算 · 选填" style={{ marginTop: 16 }} />
                <SurfaceCard>
                  {roots.length === 0 ? (
                    <Text
                      style={{
                        color: theme.colors.textMuted,
                        fontSize: 14,
                        padding: 16,
                      }}
                    >
                      暂无支出分类
                    </Text>
                  ) : (
                    <BudgetCategoryBudgetList
                      roots={roots}
                      childrenByRoot={childrenByRoot}
                      categoryBudgetsCents={config.categoryBudgetsCents}
                      subCategoryBudgetsCents={config.subCategoryBudgetsCents}
                      rootSpentMap={rootSpentMap}
                      childSpentMap={childSpentMap}
                      warningPercent={config.warningPercent}
                      onEditBudget={(cat, kind) =>
                        openEditor({
                          kind,
                          categoryId: cat.id,
                          title: `${cat.name}月预算`,
                          currentCents:
                            (kind === 'sub'
                              ? config.subCategoryBudgetsCents[cat.id]
                              : config.categoryBudgetsCents[cat.id]) ?? 0,
                        })
                      }
                    />
                  )}
                </SurfaceCard>

                {reviewItems.length > 0 ? (
                  <>
                    <SectionHeader title="月度复盘 · 最近 6 个月" style={{ marginTop: 16 }} />
                    <BudgetMonthlyReview items={reviewItems} />
                  </>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      <BottomSheet
        ref={sheetRef}
        visible={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title={editTarget?.title ?? '设置预算'}
        subtitle="留空保存即取消该项预算"
        backdropLabel="关闭预算编辑"
        expandable={false}
        avoidKeyboard
        includeBottomInset={false}
        footer={
          <View
            style={[
              styles.sheetFooter,
              {
                borderTopColor: theme.colors.divider,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            <Button
              label="取消"
              variant="secondary"
              onPress={() => sheetRef.current?.dismiss()}
              style={styles.flex}
            />
            <Button label="保存" onPress={() => void handleSaveAmount()} style={styles.flex} />
          </View>
        }
      >
        <View style={{ padding: 16 }}>
          <View
            style={[
              styles.amountRow,
              { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
            ]}
          >
            <Text style={[styles.currency, { color: theme.colors.textSecondary }]}>
              {getCurrencyMeta(baseCurrency).symbol}
            </Text>
            <TextInput
              accessibilityLabel="预算金额"
              value={amountInput}
              onChangeText={(text) => {
                setAmountInput(truncateExcessDecimalsInput(text, baseCurrency));
                setInputError(null);
              }}
              inputMode="decimal"
              keyboardType="decimal-pad"
              placeholder={getCurrencyDecimals(baseCurrency) === 0 ? '0' : '0.00'}
              placeholderTextColor={theme.colors.placeholder}
              autoFocus
              style={[styles.amountInput, styles.tabular, { color: theme.colors.text }]}
            />
          </View>
          {inputError ? (
            <Text style={{ color: theme.colors.expense, fontSize: 12, marginTop: 8 }}>
              {inputError}
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    paddingVertical: 36,
    alignItems: 'center',
  },
  amountRow: {
    height: 50,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  currency: {
    fontSize: 18,
    fontWeight: '600',
    marginRight: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 24,
    fontWeight: '600',
    includeFontPadding: false,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
