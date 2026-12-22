/**
 * 约束简报（Workflow B / C）：
 * - 单账户统计看板二级页：由账户详情标题栏右上角看板图标进入
 * - 趋势窗口：近 30 天逐日 / 近 12 月逐月切换（自绘 View 柱图），全部只读 SQL 聚合
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  describeAccountBalance,
  getAccountCategoryMeta,
} from '../src/features/accounts/rules';
import type { AccountDashboardFlowPoint } from '../src/features/analytics/account-dashboard-rules';
import { shouldShowDenseAxisLabel } from '../src/features/analytics/chart-axis-rules';
import {
  AccountDashboardCategorySection,
  AccountDashboardMonthlyTable,
} from '../src/features/analytics/components/AccountDashboardSections';
import {
  getAccountDashboardReport,
  type AccountDashboardData,
} from '../src/features/analytics/service';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { normalizeCurrencyCode } from '../src/shared/currency/currency';
import { hapticSelection } from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { isFullColorBrandIconName } from '../src/shared/ui/brand-icons';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../src/shared/ui/SlidingSegmentedControl';
import { useTheme } from '../src/theme/theme-context';

type TrendRange = '30d' | '12m';

const RANGE_OPTIONS: readonly SlidingSegmentOption<TrendRange>[] = [
  { value: '30d', label: '近30天' },
  { value: '12m', label: '近12月' },
];

const CHART_BAR_MAX_HEIGHT = 96;
const MONTHLY_TABLE_MONTHS = 6;

export default function AccountDashboardScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const { db, revision } = useDatabase();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{ accountId?: string | string[] }>();
  const rawAccountId = params.accountId;
  const accountId = (Array.isArray(rawAccountId) ? rawAccountId[0] : rawAccountId) ?? '';

  const [data, setData] = useState<AccountDashboardData | null>(null);
  const [loadedAccountId, setLoadedAccountId] = useState<string | null>(null);
  const [range, setRange] = useState<TrendRange>('12m');
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);
  const trendScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    void (async () => {
      const result = await getAccountDashboardReport(db, accountId);
      if (active) {
        setData(result);
        setLoadedAccountId(accountId);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, accountId, revision]);

  const loading = Boolean(accountId) && loadedAccountId !== accountId;
  const account = data && data.account.id === accountId ? data.account : null;
  const report = data && data.account.id === accountId ? data.report : null;

  const trendPoints: AccountDashboardFlowPoint[] = useMemo(() => {
    if (!report) return [];
    return range === '30d' ? report.dailyPoints : report.monthlyPoints;
  }, [report, range]);

  const selectedTrendPoint = useMemo(() => {
    if (trendPoints.length === 0) return null;
    return trendPoints.find((p) => p.key === selectedPointKey) ?? trendPoints[trendPoints.length - 1]!;
  }, [trendPoints, selectedPointKey]);

  const maxTrendCents = useMemo(() => {
    let peak = 0;
    for (const pt of trendPoints) {
      if (pt.outflowCents > peak) peak = pt.outflowCents;
      if (pt.inflowCents > peak) peak = pt.inflowCents;
    }
    return peak;
  }, [trendPoints]);

  const monthlyTablePoints = useMemo(
    () => (report ? report.monthlyPoints.slice(-MONTHLY_TABLE_MONTHS) : []),
    [report],
  );

  if (loading) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账户看板' }} />
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      </SafeScreen>
    );
  }

  if (!account || !report) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账户看板' }} />
        <View style={styles.center}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.base }}>
            账户不存在
          </Text>
        </View>
      </SafeScreen>
    );
  }

  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);
  const isFullColorBrand = isFullColorBrandIconName(account.icon);
  const accountCurrency = normalizeCurrencyCode(account.currency);
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, accountCurrency), amountsHidden);

  const flowLabels =
    account.templateType === 'lent'
      ? { inflow: '借出', outflow: '收回', totalInflow: '累计借出', totalOutflow: '累计收回' }
      : account.templateType === 'debt'
        ? { inflow: '还款', outflow: '借款', totalInflow: '累计已还', totalOutflow: '累计借款' }
        : { inflow: '流入', outflow: '流出', totalInflow: '累计流入', totalOutflow: '累计流出' };

  const showExpenseCategoriesSection =
    report.expenseCategories.length > 0 ||
    (account.templateType !== 'investment' &&
      account.templateType !== 'debt' &&
      account.templateType !== 'lent');
  const flowCells = [
    { label: flowLabels.totalInflow, cents: report.totals.inflowCents, color: theme.colors.income },
    { label: flowLabels.totalOutflow, cents: report.totals.outflowCents, color: theme.colors.expense },
    {
      label: '净流水',
      cents: report.totals.netCents,
      color: report.totals.netCents < 0 ? theme.colors.expense : theme.colors.text,
    },
  ];

  const metaParts = [categoryMeta.label];
  if (!account.includeInTotalAssets) {
    metaParts.push('不计入统计');
  } else if (!account.includeInNetWorth) {
    metaParts.push('不计入净资产');
  }
  if (!account.isSelectable && !account.isArchived) {
    metaParts.push('不可选');
  }
  if (account.isArchived) {
    metaParts.push('已归档');
  }

  const barHeight = (cents: number): number => {
    if (maxTrendCents <= 0 || cents <= 0) return 2;
    return Math.max(4, Math.round((cents / maxTrendCents) * CHART_BAR_MAX_HEIGHT));
  };

  const isDenseDaily = range === '30d';

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: `${account.name} · 看板` }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: theme.spacing.lg,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
          },
        ]}
      >
        <View
          style={[
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.lg,
              padding: theme.spacing.lg,
            },
          ]}
        >
          <View style={styles.identityTop}>
            <View
              style={[
                styles.iconCircle,
                isFullColorBrand
                  ? null
                  : {
                      backgroundColor:
                        account.kind === 'liability'
                          ? theme.colors.warningSubtle
                          : theme.colors.actionSubtle,
                      borderRadius: theme.radius.md,
                    },
              ]}
            >
              <AppIcon
                name={account.icon}
                size={isFullColorBrand ? 44 : 22}
                color={
                  account.kind === 'liability'
                    ? theme.colors.warningTextOnSubtle
                    : theme.colors.actionTextOnSubtle
                }
              />
            </View>
            <View style={styles.flex}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {account.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs, marginTop: 2 }}
              >
                {metaParts.join(' · ')}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: theme.spacing.lg }}>
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
              {balanceInfo.caption}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.tabular,
                {
                  color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
                  fontSize: theme.fontSize.hero,
                  fontWeight: theme.fontWeight.semibold,
                  marginTop: theme.spacing.xs,
                },
              ]}
            >
              {maskSensitiveAmount(balanceInfo.amountText, amountsHidden)}
            </Text>
          </View>
        </View>

        <View style={{ marginTop: theme.spacing.lg }}>
          <SectionHeader title="累计统计" right={`${report.totals.count} 笔`} />
          <View
            style={[
              theme.elevation.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                padding: theme.spacing.lg,
              },
            ]}
          >
            <View style={styles.kpiGrid}>
              {flowCells.map((cell) => (
                <View
                  key={cell.label}
                  accessible
                  accessibilityLabel={`${cell.label} ${maskAmount(cell.cents)}`}
                  style={styles.kpiItem}
                >
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    {cell.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.tabular,
                      {
                        color: cell.color,
                        fontSize: theme.fontSize.base,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: theme.spacing.xs,
                      },
                    ]}
                  >
                    {maskAmount(cell.cents)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={{ marginTop: theme.spacing.lg }}>
          <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {flowLabels.inflow} / {flowLabels.outflow}趋势
            </Text>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: theme.colors.expense }]} />
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {flowLabels.outflow}
                </Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: theme.colors.income }]} />
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {flowLabels.inflow}
                </Text>
              </View>
            </View>
          </View>

          <SlidingSegmentedControl
            options={RANGE_OPTIONS}
            value={range}
            onChange={(next) => {
              hapticSelection();
              setRange(next);
              setSelectedPointKey(null);
            }}
            fullWidth
            height={36}
            shape="rounded"
            trackTone="surfaceRaised"
            textSize="xs"
            style={{ marginBottom: theme.spacing.sm }}
          />

          <View
            style={[
              theme.elevation.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                paddingHorizontal: isDenseDaily ? theme.spacing.sm : theme.spacing.lg,
                paddingVertical: theme.spacing.lg,
              },
            ]}
          >
            {selectedTrendPoint ? (
              <View
                style={[
                  styles.selectedReadout,
                  { marginBottom: theme.spacing.sm, flexWrap: 'wrap', gap: 8 },
                ]}
              >
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {selectedTrendPoint.key}
                </Text>
                <Text style={[styles.tabular, { color: theme.colors.income, fontSize: theme.fontSize.sm }]}>
                  {flowLabels.inflow} {maskAmount(selectedTrendPoint.inflowCents)}
                </Text>
                <Text style={[styles.tabular, { color: theme.colors.expense, fontSize: theme.fontSize.sm }]}>
                  {flowLabels.outflow} {maskAmount(selectedTrendPoint.outflowCents)}
                </Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color:
                        selectedTrendPoint.inflowCents - selectedTrendPoint.outflowCents < 0
                          ? theme.colors.expense
                          : theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  净额 {maskAmount(selectedTrendPoint.inflowCents - selectedTrendPoint.outflowCents)}
                </Text>
              </View>
            ) : null}
            <ScrollView
              ref={trendScrollRef}
              horizontal={isDenseDaily}
              showsHorizontalScrollIndicator={false}
              onContentSizeChange={() => {
                if (isDenseDaily) {
                  trendScrollRef.current?.scrollToEnd({ animated: false });
                }
              }}
              contentContainerStyle={isDenseDaily ? { gap: 2, paddingHorizontal: 4 } : undefined}
            >
              <View style={[styles.chartRow, { gap: isDenseDaily ? 2 : 4 }]}>
                {trendPoints.map((pt, index) => {
                  const label = isDenseDaily
                    ? pt.label.replace('日', '')
                    : pt.label.replace('月', '');
                  const selected = selectedTrendPoint?.key === pt.key;
                  const showLabel = shouldShowDenseAxisLabel(index, trendPoints.length, selected);
                  return (
                    <Pressable
                      key={pt.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${pt.key}，${flowLabels.inflow} ${maskAmount(pt.inflowCents)}，${flowLabels.outflow} ${maskAmount(pt.outflowCents)}，净额 ${maskAmount(pt.inflowCents - pt.outflowCents)}`}
                      onPress={() => {
                        hapticSelection();
                        setSelectedPointKey(pt.key);
                      }}
                      style={[
                        styles.chartCol,
                        isDenseDaily ? { width: 22 } : null,
                        selected && {
                          backgroundColor: theme.colors.surfaceGrouped,
                          borderRadius: 6,
                        },
                      ]}
                    >
                      <View style={[styles.barsWrap, { gap: isDenseDaily ? 1 : 3 }]}>
                        <View
                          style={[
                            styles.bar,
                            {
                              width: isDenseDaily ? 4 : 10,
                              height: barHeight(pt.outflowCents),
                              backgroundColor:
                                pt.outflowCents > 0 ? theme.colors.expense : theme.colors.divider,
                            },
                          ]}
                        />
                        <View
                          style={[
                            styles.bar,
                            {
                              width: isDenseDaily ? 4 : 10,
                              height: barHeight(pt.inflowCents),
                              backgroundColor:
                                pt.inflowCents > 0 ? theme.colors.income : theme.colors.divider,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.tabular,
                          {
                            color: selected ? theme.colors.action : theme.colors.textMuted,
                            fontSize: theme.fontSize.xs,
                            fontWeight: selected
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                            marginTop: theme.spacing.sm,
                            height: 16,
                          },
                        ]}
                      >
                        {showLabel ? label : ''}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>

        {showExpenseCategoriesSection ? (
          <AccountDashboardCategorySection
            currency={accountCurrency}
            expenseCategories={report.expenseCategories}
            amountsHidden={amountsHidden}
          />
        ) : null}

        <AccountDashboardMonthlyTable
          currency={accountCurrency}
          points={monthlyTablePoints}
          flowLabels={flowLabels}
          amountsHidden={amountsHidden}
        />

        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.lg,
            paddingHorizontal: theme.spacing.xs,
          }}
        >
          流入 = 收入 + 转入 + 退款入账 + 收到还款；流出 = 支出 + 转出 + 转出还款（含还款手续费）；净流水 = 流入 − 流出。期初余额与未生成记录的平账不参与统计。退款始终按到账日计入流入，「退款处理」设置只影响看板的支出分类构成。
        </Text>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  identityTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  kpiGrid: { flexDirection: 'row', gap: 8 },
  kpiItem: { flex: 1, minWidth: 0 },
  legendRow: { flexDirection: 'row', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  selectedReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end' },
  chartCol: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  barsWrap: { height: CHART_BAR_MAX_HEIGHT, flexDirection: 'row', alignItems: 'flex-end' },
  bar: { borderRadius: 3 },
  tabular: { fontVariant: ['tabular-nums'] },
});
