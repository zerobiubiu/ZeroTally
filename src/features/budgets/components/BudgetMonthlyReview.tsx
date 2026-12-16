import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatMonthTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { computeBudgetProgress } from '../rules';
import type { MonthlyBudgetPlan } from '../types';

export interface BudgetReviewItem {
  monthKey: string;
  plan: MonthlyBudgetPlan;
  spentCents: number;
}

/** 按月展示保存下来的预算方案与实际净支出，避免新预算改动篡改历史结果。 */
export function BudgetMonthlyReview({ items }: { items: readonly BudgetReviewItem[] }): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  return (
    <SurfaceCard>
      {items.map((item, idx) => {
        const { plan, spentCents, monthKey } = item;
        const progress = computeBudgetProgress({
          budgetCents: plan.monthlyTotalCents,
          spentCents,
          warningPercent: plan.warningPercent,
        });
        const categoryCount =
          Object.keys(plan.categoryBudgetsCents).length +
          Object.keys(plan.subCategoryBudgetsCents).length;
        const statusColor =
          progress?.status === 'exceeded'
            ? theme.colors.expense
            : progress?.status === 'warning'
              ? theme.colors.warning
              : theme.colors.action;
        return (
          <View key={monthKey}>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text
                  style={{
                    color: theme.colors.text,
                    fontSize: 14,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {formatMonthTitle(monthKey)}
                </Text>
                <Text
                  style={[
                    styles.tabular,
                    { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                  ]}
                >
                  预算{' '}
                  {plan.monthlyTotalCents > 0
                    ? maskSensitiveAmount(
                        formatCentsToYuan(plan.monthlyTotalCents),
                        amountsHidden
                      )
                    : '未设总预算'}{' '}
                  · 净支出{' '}
                  {maskSensitiveAmount(formatCentsToYuan(spentCents), amountsHidden)}
                </Text>
                {categoryCount > 0 ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 1 }}>
                    分类预算 {categoryCount} 项
                  </Text>
                ) : null}
              </View>
              {progress ? (
                <View style={styles.right}>
                  <AppIcon
                    name={
                      progress.status === 'exceeded'
                        ? 'alert-circle-outline'
                        : progress.status === 'warning'
                          ? 'warning-outline'
                          : 'checkmark-circle-outline'
                    }
                    size={15}
                    color={statusColor}
                  />
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: statusColor,
                        fontSize: 12,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {progress.remainingCents >= 0 ? '结余 ' : '超支 '}
                    {maskSensitiveAmount(
                      formatCentsToYuan(Math.abs(progress.remainingCents)),
                      amountsHidden
                    )}
                  </Text>
                </View>
              ) : null}
            </View>
            {idx < items.length - 1 ? (
              <View
                style={[
                  styles.divider,
                  { backgroundColor: theme.colors.divider, height: theme.borderWidth.hairline },
                ]}
              />
            ) : null}
          </View>
        );
      })}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  divider: { marginHorizontal: 16 },
  tabular: { fontVariant: ['tabular-nums'] },
});
