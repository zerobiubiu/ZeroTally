/**
 * 约束简报（Workflow B / C）：
 * - 资产变化趋势分析二级页：由资产页净资产总览卡点击数据区进入，视觉语言与账务分析页同套令牌
 * - 信息层级：主（当前净资产大数字 + 环比变化）、次（时间范围跟在趋势图上，默认展开最近一个月的明细）、弱（口径说明）
 * - 周期切换：近 6 月 / 近 12 月 / 全部只改变柱图窗口，不改变顶部当前净资产（自绘 View 柱图，不新增图表依赖）
 * - 数据口径：以当前余额为锚点用流水按月逆推回放；平账 / 初始余额无流水，历史点不含其影响（页脚声明）
 */
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import type { AssetTrendRange, AssetTrendReport } from '../src/features/analytics/asset-trend-rules';
import { shouldShowDenseAxisLabel } from '../src/features/analytics/chart-axis-rules';
import { getAssetTrendReport } from '../src/features/analytics/service';
import { AssetTrendInsightsCard } from '../src/features/analytics/components/AssetTrendInsightsCard';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { formatMonthTitle } from '../src/shared/date/date';
import { hapticLight, hapticSelection } from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../src/shared/ui/SlidingSegmentedControl';
import { useTheme } from '../src/theme/theme-context';

const RANGE_OPTIONS: readonly SlidingSegmentOption<AssetTrendRange>[] = [
  { value: '6m', label: '近6月' },
  { value: '12m', label: '近12月' },
  { value: 'all', label: '全部' },
];

const CHART_BAR_MAX_HEIGHT = 96;

function formatPercent(value: number): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
}

export default function AssetTrendScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const { db, revision } = useDatabase();
  const { amountsHidden, toggleAmountsHidden } = useSecurity();

  const [range, setRange] = useState<AssetTrendRange>('12m');
  const [series, setSeries] = useState<AssetTrendReport | null>(null);
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const chartScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await getAssetTrendReport(db, range);
      if (active) {
        setSeries(data);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, range, revision]);

  const points = useMemo(() => series?.points ?? [], [series]);
  const selectedPoint = useMemo(() => {
    if (points.length === 0) {
      return null;
    }
    return (
      points.find((p) => p.monthKey === selectedMonthKey) ?? points[points.length - 1]!
    );
  }, [points, selectedMonthKey]);

  // Hero 卡环比：始终反映本月相对上月的当前净资产变化，不随点选历史月混淆口径
  const currentMonthOverMonth = useMemo(() => {
    if (points.length < 2) {
      return null;
    }
    const latest = points[points.length - 1]!;
    const prev = points[points.length - 2]!;
    return {
      deltaCents: latest.netWorthCents - prev.netWorthCents,
      prevLabel: formatMonthTitle(prev.monthKey),
    };
  }, [points]);

  const currentGrowthPercent = useMemo(() => {
    if (points.length < 2) return null;
    const latestKey = points[points.length - 1]!.monthKey;
    return series?.insights.months[latestKey]?.growthPercent ?? null;
  }, [points, series]);

  const selectedInsights = useMemo(() => {
    if (!selectedPoint) return null;
    return series?.insights.months[selectedPoint.monthKey] ?? null;
  }, [selectedPoint, series]);

  // 柱高映射：以 0 为基线按绝对值比例缩放（颜色区分正负净资产），避免全负净资产区间出现负债越深柱越矮的倒置现象
  const maxAbsCents = useMemo(() => {
    let peak = 0;
    for (const p of points) {
      const abs = Math.abs(p.netWorthCents);
      if (abs > peak) peak = abs;
    }
    return peak;
  }, [points]);

  const barHeight = (cents: number): number => {
    if (maxAbsCents <= 0 || cents === 0) {
      return 4;
    }
    return Math.max(4, Math.round((Math.abs(cents) / maxAbsCents) * CHART_BAR_MAX_HEIGHT));
  };

  const isDense = points.length > 12;
  const showYearInLabel = useMemo(() => {
    if (points.length < 2) {
      return false;
    }
    return points[0]!.monthKey.slice(0, 4) !== points[points.length - 1]!.monthKey.slice(0, 4);
  }, [points]);

  const handleSelectMonth = (monthKey: string) => {
    hapticSelection();
    setSelectedMonthKey(monthKey);
  };

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen
        options={{
          title: '资产变化趋势',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={amountsHidden ? '显示金额' : '隐藏金额'}
              hitSlop={10}
              onPress={() => {
                hapticLight();
                toggleAmountsHidden();
              }}
              style={({ pressed }) => [
                styles.headerIconBtn,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon
                name={amountsHidden ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={theme.colors.text}
              />
            </Pressable>
          ),
        }}
      />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: theme.spacing.lg,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
          },
        ]}
      >
        {/* 当前净资产不随下方时间范围改变 */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.heroBg,
              borderRadius: theme.radius.lg,
              padding: theme.spacing.lg,
            },
          ]}
        >
          <Text style={{ color: theme.colors.heroSubtext, fontSize: theme.fontSize.xs }}>
            当前净资产
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.heroText,
                fontSize: theme.fontSize.hero,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {maskSensitiveAmount(
              formatCentsToYuan(series?.current.netWorthCents ?? 0),
              amountsHidden
            )}
          </Text>
          {currentMonthOverMonth ? (
            <View style={[styles.deltaRow, { marginTop: theme.spacing.sm }]}>
              <AppIcon
                name={
                  currentMonthOverMonth.deltaCents >= 0
                    ? 'trending-up-outline'
                    : 'trending-down-outline'
                }
                size={14}
                color={theme.colors.heroSubtext}
              />
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.heroSubtext,
                    fontSize: theme.fontSize.xs,
                    marginLeft: 4,
                  },
                ]}
              >
                本月较{currentMonthOverMonth.prevLabel}{' '}
                {maskSensitiveAmount(
                  `${currentMonthOverMonth.deltaCents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(currentMonthOverMonth.deltaCents))}`,
                  amountsHidden
                )}
                {currentGrowthPercent !== null
                  ? ` · 增长率 ${formatPercent(currentGrowthPercent)}`
                  : ''}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 月末净资产柱图（点按某月查看该月三项明细） */}
        <View style={{ marginTop: theme.spacing.lg }}>
          <SectionHeader title="月末净资产" right="点按柱切换月份" />
          <SlidingSegmentedControl
            options={RANGE_OPTIONS}
            value={range}
            onChange={(next) => {
              setRange(next);
              setSelectedMonthKey(null);
            }}
            fullWidth
            height={48}
            shape="rounded"
            trackTone="surfaceRaised"
            textSize="sm"
            style={{ marginBottom: theme.spacing.sm }}
          />

          {points.length === 0 ? (
            <EmptyState icon="trending-up-outline" title="暂无账户数据" />
          ) : (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: 16,
                  paddingHorizontal: isDense ? theme.spacing.sm : theme.spacing.lg,
                  paddingVertical: theme.spacing.lg,
                },
              ]}
            >
              <ScrollView
                ref={chartScrollRef}
                horizontal={isDense}
                showsHorizontalScrollIndicator={false}
                onContentSizeChange={() => {
                  if (isDense) {
                    chartScrollRef.current?.scrollToEnd({ animated: false });
                  }
                }}
                contentContainerStyle={isDense ? { gap: 6, paddingHorizontal: 4 } : undefined}
              >
                <View style={[styles.chartRow, { gap: isDense ? 4 : 4 }]}>
                  {points.map((pt, index) => {
                    const selected = selectedPoint?.monthKey === pt.monthKey;
                    const showLabel = shouldShowDenseAxisLabel(index, points.length, selected);
                    const compactLabel = showYearInLabel
                      ? `${pt.monthKey.slice(2, 4)}/${Number(pt.monthKey.slice(5, 7))}`
                      : pt.label;
                    return (
                      <Pressable
                        key={pt.monthKey}
                        accessibilityRole="button"
                        accessibilityLabel={`${formatMonthTitle(pt.monthKey)}末，净资产 ${maskSensitiveAmount(formatCentsToYuan(pt.netWorthCents), amountsHidden)}`}
                        accessibilityState={{ selected }}
                        onPress={() => handleSelectMonth(pt.monthKey)}
                        style={({ pressed }) => [
                          styles.chartCol,
                          isDense ? { width: 44 } : null,
                          selected && {
                            backgroundColor: theme.colors.surfaceGrouped,
                            borderRadius: 8,
                          },
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <View style={styles.barsWrap}>
                          <View
                            style={[
                              styles.bar,
                              {
                                width: isDense ? 8 : 12,
                                height: barHeight(pt.netWorthCents),
                                backgroundColor:
                                  pt.netWorthCents < 0 ? theme.colors.expense : theme.colors.action,
                                opacity: selected ? 1 : 0.72,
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
                          {showLabel ? compactLabel : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}
        </View>

        {selectedPoint ? (
          <AssetTrendInsightsCard
            point={selectedPoint}
            insights={selectedInsights}
            amountsHidden={amountsHidden}
          />
        ) : null}

        {/* 口径说明 */}
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.lg,
            paddingHorizontal: 4,
            lineHeight: 18,
          }}
        >
          按当前账户余额逆推全量流水回放；与资产页总览卡同口径（归档与未计入账户剔除）。
          期初余额与未勾选生成记录的平账不产生流水，历史各月不回溯其余额调整影响。
        </Text>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  card: {},
  headerIconBtn: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  deltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
});