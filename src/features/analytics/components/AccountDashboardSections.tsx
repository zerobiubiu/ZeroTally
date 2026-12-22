import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type {
  AccountDashboardCategoryShare,
  AccountDashboardFlowPoint,
} from '../account-dashboard-rules';

export function AccountDashboardCategorySection({
  expenseCategories,
  currency,
  amountsHidden,
}: {
  expenseCategories: readonly AccountDashboardCategoryShare[];
  currency: CurrencyCode;
  amountsHidden: boolean;
}): React.JSX.Element {
  const { theme } = useTheme();
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, currency), amountsHidden);

  return (
    <View style={{ marginTop: theme.spacing.lg }}>
      <SectionHeader title="支出分类构成" right="全部历史" />

      {expenseCategories.length === 0 ? (
        <EmptyState icon="pie-chart-outline" title="暂无支出记录" />
      ) : (
        <View
          style={[
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.lg,
              paddingHorizontal: theme.spacing.lg,
              paddingVertical: theme.spacing.xs,
            },
          ]}
        >
          {expenseCategories.map((item, idx) => (
            <View
              key={item.categoryId}
              accessibilityLabel={`${item.name}，${maskAmount(item.totalCents)}，占比 ${item.percentage.toFixed(1)}%`}
              style={[
                styles.rankRow,
                {
                  borderBottomColor: theme.colors.divider,
                  borderBottomWidth: idx < expenseCategories.length - 1 ? 1 : 0,
                },
              ]}
            >
              <View
                style={[
                  styles.catBadge,
                  { backgroundColor: theme.colors.expenseSubtle, borderRadius: theme.radius.sm },
                ]}
              >
                <AppIcon
                  name={toCategoryLineIcon(item.icon)}
                  size={18}
                  color={theme.colors.expenseTextOnSubtle}
                />
              </View>
              <View style={styles.flex}>
                <View style={styles.rankTop}>
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      color: theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      marginLeft: theme.spacing.xs,
                    }}
                  >
                    {item.count} 笔
                  </Text>
                  <View style={styles.rankValueGroup}>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {maskAmount(item.totalCents)}
                    </Text>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.textMuted,
                          fontSize: theme.fontSize.xs,
                          marginLeft: theme.spacing.sm,
                          minWidth: 42,
                          textAlign: 'right',
                        },
                      ]}
                    >
                      {item.percentage.toFixed(1)}%
                    </Text>
                  </View>
                </View>
                <View
                  style={[
                    styles.progressTrack,
                    {
                      backgroundColor: theme.colors.surfaceGrouped,
                      borderRadius: theme.radius.full,
                      marginTop: theme.spacing.sm,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${item.totalCents > 0 ? Math.max(2, item.percentage) : 0}%`,
                        backgroundColor: theme.colors.expense,
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export function AccountDashboardMonthlyTable({
  points,
  flowLabels,
  currency,
  amountsHidden,
}: {
  points: readonly AccountDashboardFlowPoint[];
  flowLabels: { inflow: string; outflow: string };
  currency: CurrencyCode;
  amountsHidden: boolean;
}): React.JSX.Element {
  const { theme } = useTheme();
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, currency), amountsHidden);
  const hasFlow = points.some((pt) => pt.inflowCents !== 0 || pt.outflowCents !== 0);
  const showYear =
    points.length >= 2 &&
    points[0]!.key.slice(0, 4) !== points[points.length - 1]!.key.slice(0, 4);

  return (
    <View style={{ marginTop: theme.spacing.lg }}>
      <SectionHeader title={`近 6 个月${flowLabels.inflow}与${flowLabels.outflow}`} />
      <View
        style={[
          theme.elevation.card,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderRadius: theme.radius.lg,
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: theme.spacing.sm,
          },
        ]}
      >
        <View style={[styles.tableRow, styles.tableHeaderRow]}>
          <Text style={[styles.tableMonthCol, { color: theme.colors.textMuted, fontSize: theme.fontSize.xs }]}>
            月份
          </Text>
          <Text style={[styles.tableValueCol, { color: theme.colors.textMuted, fontSize: theme.fontSize.xs }]}>
            {flowLabels.inflow}
          </Text>
          <Text style={[styles.tableValueCol, { color: theme.colors.textMuted, fontSize: theme.fontSize.xs }]}>
            {flowLabels.outflow}
          </Text>
          <Text style={[styles.tableValueCol, { color: theme.colors.textMuted, fontSize: theme.fontSize.xs }]}>
            净额
          </Text>
        </View>
        {hasFlow ? (
          points.map((pt, idx) => {
            const net = pt.inflowCents - pt.outflowCents;
            const monthLabel = showYear
              ? `${pt.key.slice(2, 4)}/${Number(pt.key.slice(5, 7))}`
              : `${Number(pt.key.slice(5, 7))}月`;
            return (
              <View
                key={pt.key}
                accessibilityLabel={`${pt.key}，${flowLabels.inflow} ${maskAmount(pt.inflowCents)}，${flowLabels.outflow} ${maskAmount(pt.outflowCents)}，净额 ${maskAmount(net)}`}
                style={[
                  styles.tableRow,
                  {
                    borderTopColor: theme.colors.divider,
                    borderTopWidth: idx === 0 ? 0 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.tabular,
                    styles.tableMonthCol,
                    { color: theme.colors.textSecondary, fontSize: theme.fontSize.sm },
                  ]}
                >
                  {monthLabel}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    styles.tableValueCol,
                    { color: theme.colors.income, fontSize: theme.fontSize.sm },
                  ]}
                >
                  {maskAmount(pt.inflowCents)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    styles.tableValueCol,
                    { color: theme.colors.expense, fontSize: theme.fontSize.sm },
                  ]}
                >
                  {maskAmount(pt.outflowCents)}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    styles.tableValueCol,
                    {
                      color: net < 0 ? theme.colors.expense : theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {maskAmount(net)}
                </Text>
              </View>
            );
          })
        ) : (
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.sm,
              textAlign: 'center',
              paddingVertical: theme.spacing.lg,
            }}
          >
            近 6 月暂无流水
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rankRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 },
  catBadge: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  rankTop: { flexDirection: 'row', alignItems: 'center' },
  rankValueGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  progressTrack: { height: 6, overflow: 'hidden' },
  progressFill: { height: 6 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 40, gap: 8 },
  tableHeaderRow: { minHeight: 32 },
  tableMonthCol: { width: 44 },
  tableValueCol: { flex: 1, textAlign: 'right' },
  tabular: { fontVariant: ['tabular-nums'] },
});
