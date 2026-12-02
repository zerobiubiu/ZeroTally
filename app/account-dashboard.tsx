/**
 * 约束简报（Workflow B / C）：
 * - 单账户统计看板二级页：由账户详情标题栏右上角「看板」按钮进入，视觉语言与账务分析 / 资产趋势同套令牌
 * - 信息层级：主（账户身份卡余额）、次（累计流入 / 流出 / 净流水 KPI 与收支趋势柱图）、弱（分类构成 / 月度对照 / 口径说明）
 * - 数据口径：account-dashboard-rules 纯规则——转账 / 还款按账户视角方向计流入流出（与详情流水行一致），
 *   退款抵扣流出；平账 / 初始余额无流水不参与（页脚声明）；全部只读 SQL 聚合，零写入
 * - 趋势窗口：近 30 天逐日 / 近 12 月逐月切换（自绘 View 柱图，与账务分析同款实现，不新增图表依赖）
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
import {
  getAccountDashboardReport,
  type AccountDashboardData,
} from '../src/features/analytics/service';
import type { AccountDashboardFlowPoint } from '../src/features/analytics/account-dashboard-rules';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { hapticSelection } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { isFullColorBrandIconName, toCategoryLineIcon } from '../src/shared/ui/brand-icons';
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
/** 月度收支对照表展示最近月数 */
const MONTHLY_TABLE_MONTHS = 6;

export default function AccountDashboardScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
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
    if (!accountId) {
      return;
    }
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

  // 账户切换后旧数据自然失效（键控派生，无需 effect 内同步清空）
  const loading = Boolean(accountId) && loadedAccountId !== accountId;
  const account = data && data.account.id === accountId ? data.account : null;
  const report = data && data.account.id === accountId ? data.report : null;

  const trendPoints: AccountDashboardFlowPoint[] = useMemo(() => {
    if (!report) {
      return [];
    }
    return range === '30d' ? report.dailyPoints : report.monthlyPoints;
  }, [report, range]);

  const selectedTrendPoint = useMemo(() => {
    if (trendPoints.length === 0) {
      return null;
    }
    return trendPoints.find((p) => p.key === selectedPointKey) ?? null;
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
    [report]
  );
  const monthlyTableHasFlow = monthlyTablePoints.some(
    (pt) => pt.inflowCents !== 0 || pt.outflowCents !== 0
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
  const maskAmount = (cents: number) => maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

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
    if (maxTrendCents <= 0 || cents <= 0) {
      return 2;
    }
    return Math.max(4, Math.round((cents / maxTrendCents) * CHART_BAR_MAX_HEIGHT));
  };

  const isDenseDaily = range === '30d';
  const showYearInMonthlyLabel =
    monthlyTablePoints.length >= 2 &&
    monthlyTablePoints[0]!.key.slice(0, 4) !==
      monthlyTablePoints[monthlyTablePoints.length - 1]!.key.slice(0, 4);

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: `${account.name} · 看板` }} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: theme.spacing.lg,
          paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
        }}
      >
        {/* 账户身份卡：图标 + 名称 + 类型与开关标签 + 当前余额（负债正数待还口径） */}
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
                // 全彩品牌图标满幅去壳；线框 / 普通图标保留语义色底壳（照账户详情口径）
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
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  marginTop: 2,
                }}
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

        {/* 关键统计：累计流入 / 流出 / 净流水 / 笔数（账户视角口径） */}
        <View style={{ marginTop: theme.spacing.lg }}>
          <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              累计统计（全部历史）
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
              {report.totals.count} 笔
            </Text>
          </View>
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
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {flowLabels.totalInflow}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.income,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {maskAmount(report.totals.inflowCents)}
                </Text>
              </View>
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {flowLabels.totalOutflow}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.expense,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {maskAmount(report.totals.outflowCents)}
                </Text>
              </View>
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  净流水
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color:
                        report.totals.netCents < 0 ? theme.colors.expense : theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    },
                  ]}
                >
                  {maskAmount(report.totals.netCents)}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* 流入 / 流出趋势柱图：近 30 天逐日 / 近 12 月逐月切换 */}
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
              <View style={[styles.selectedReadout, { marginBottom: theme.spacing.sm }]}>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {selectedTrendPoint.key}
                </Text>
                <Text style={[styles.tabular, { color: theme.colors.income, fontSize: theme.fontSize.xs }]}>
                  {flowLabels.inflow} {maskAmount(selectedTrendPoint.inflowCents)}
                </Text>
                <Text style={[styles.tabular, { color: theme.colors.expense, fontSize: theme.fontSize.xs }]}>
                  {flowLabels.outflow} {maskAmount(selectedTrendPoint.outflowCents)}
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
                {trendPoints.map((pt) => {
                  const label = isDenseDaily
                    ? pt.label.replace('日', '')
                    : pt.label.replace('月', '');
                  const selected = selectedTrendPoint?.key === pt.key;
                  return (
                    <Pressable
                      key={pt.key}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${pt.key}，${flowLabels.inflow} ${maskAmount(pt.inflowCents)}，${flowLabels.outflow} ${maskAmount(pt.outflowCents)}`}
                      onPress={() => {
                        hapticSelection();
                        setSelectedPointKey((prev) => (prev === pt.key ? null : pt.key));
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
                            fontSize: isDenseDaily ? 9 : theme.fontSize.xs,
                            fontWeight: selected
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                            marginTop: theme.spacing.sm,
                          },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>

        {/* 支出分类构成：本账户支出按一级分类净额 Top 5 占比横条（不支持消费的模板无记录时不展示空卡） */}
        {showExpenseCategoriesSection ? (
          <View style={{ marginTop: theme.spacing.lg }}>
            <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                支出分类构成
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>全部历史 · 退款已抵扣</Text>
            </View>

            {report.expenseCategories.length === 0 ? (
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
                {report.expenseCategories.map((item, idx) => (
                  <View
                    key={item.categoryId}
                    accessibilityLabel={`${item.name}，${maskAmount(item.totalCents)}，占比 ${item.percentage.toFixed(1)}%`}
                    style={[
                      styles.rankRow,
                      {
                        borderBottomColor: theme.colors.divider,
                        borderBottomWidth:
                          idx < report.expenseCategories.length - 1 ? StyleSheet.hairlineWidth : 0,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.catBadge,
                        {
                          backgroundColor: theme.colors.expenseSubtle,
                          borderRadius: theme.radius.sm,
                        },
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
                              width: `${Math.max(2, Math.min(100, item.percentage))}%`,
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
        ) : null}

        {/* 月度收支对照：近 6 月每月流入 / 流出 / 净额精简表 */}
        <View style={{ marginTop: theme.spacing.lg }}>
          <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              月度{flowLabels.inflow}/{flowLabels.outflow}对照（近 6 月）
            </Text>
          </View>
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
            {monthlyTableHasFlow ? (
              monthlyTablePoints.map((pt, idx) => {
                const net = pt.inflowCents - pt.outflowCents;
                const monthLabel = showYearInMonthlyLabel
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
                        borderTopWidth: idx === 0 ? 0 : StyleSheet.hairlineWidth,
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

        {/* 口径说明 */}
        <Text
          style={{
            color: theme.colors.placeholder,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.lg,
            paddingHorizontal: theme.spacing.xs,
          }}
        >
          口径：流入 = 收入 + 转入 + 退款入账 + 收到还款；流出 = 支出 + 转出 + 转出还款（含还款手续费）；净流水 = 流入 − 流出。期初余额与未生成记录的平账不参与统计。
        </Text>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiItem: {
    flex: 1,
    minWidth: 0,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  selectedReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  chartCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
  },
  barsWrap: {
    height: CHART_BAR_MAX_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  bar: {
    borderRadius: 3,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  catBadge: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankValueGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  progressTrack: {
    height: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    gap: 8,
  },
  tableHeaderRow: {
    minHeight: 32,
  },
  tableMonthCol: {
    width: 44,
  },
  tableValueCol: {
    flex: 1,
    textAlign: 'right',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});