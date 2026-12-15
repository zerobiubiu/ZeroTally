/**
 * 约束简报（Workflow B / C）：
 * - 资产变化趋势分析二级页：由资产页净资产总览卡点击数据区进入，视觉语言与账务分析页同套令牌
 * - 信息层级：主（当前净资产大数字 + 环比变化）、次（月末净资产柱图，点按某月看三项明细）、弱（口径说明）
 * - 周期切换：近 6 月 / 近 12 月 / 全部（自绘 View 柱图，与账务分析同款实现，不新增图表依赖）
 * - 数据口径：以当前余额为锚点用流水按月逆推回放；平账 / 初始余额无流水，历史点不含其影响（页脚声明）
 */
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import type { AssetTrendRange, AssetTrendSeries } from '../src/features/analytics/asset-trend-rules';
import { getAssetTrendReport } from '../src/features/analytics/service';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { formatMonthTitle } from '../src/shared/date/date';
import { hapticLight, hapticSelection } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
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

export default function AssetTrendScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision } = useDatabase();
  const { amountsHidden, toggleAmountsHidden } = useSecurity();

  const [range, setRange] = useState<AssetTrendRange>('12m');
  const [series, setSeries] = useState<AssetTrendSeries | null>(null);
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

  // 选中月环比：在下方明细卡展示选中月相对其前一月的变化
  const selectedMonthOverMonth = useMemo(() => {
    if (!selectedPoint || points.length === 0) {
      return null;
    }
    const idx = points.findIndex((p) => p.monthKey === selectedPoint.monthKey);
    if (idx <= 0) {
      return null;
    }
    const prev = points[idx - 1]!;
    return {
      deltaCents: selectedPoint.netWorthCents - prev.netWorthCents,
      prevLabel: formatMonthTitle(prev.monthKey),
    };
  }, [points, selectedPoint]);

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
        contentContainerStyle={{
          padding: theme.spacing.lg,
          paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
        }}
      >
        <SlidingSegmentedControl
          options={RANGE_OPTIONS}
          value={range}
          onChange={(next) => {
            setRange(next);
            setSelectedMonthKey(null);
          }}
          fullWidth
          height={42}
          shape="rounded"
          trackTone="surfaceRaised"
          textSize="sm"
          style={{ marginBottom: theme.spacing.md }}
        />

        {/* 当前净资产 hero 卡 + 环比变化 */}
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
              </Text>
            </View>
          ) : null}
        </View>

        {/* 月末净资产柱图（点按某月查看该月三项明细） */}
        <View style={{ marginTop: theme.spacing.lg }}>
          <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              月末净资产趋势
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>点按柱查看当月明细</Text>
          </View>

          {points.length === 0 ? (
            <EmptyState icon="trending-up-outline" title="暂无账户数据" />
          ) : (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: 14,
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
                  {points.map((pt) => {
                    const selected = selectedPoint?.monthKey === pt.monthKey;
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
                          isDense ? { width: 34 } : null,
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
                              fontSize: isDense ? 10 : theme.fontSize.xs,
                              fontWeight: selected
                                ? theme.fontWeight.semibold
                                : theme.fontWeight.regular,
                              marginTop: theme.spacing.sm,
                            },
                          ]}
                        >
                          {compactLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          )}
        </View>

        {/* 选中月三项明细 */}
        {selectedPoint ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: 14,
                padding: theme.spacing.lg,
                marginTop: theme.spacing.lg,
              },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {formatMonthTitle(selectedPoint.monthKey)}
                {selectedPoint.isCurrent ? '（至今）' : '末'}
              </Text>
              {selectedMonthOverMonth ? (
                <Text
                  style={[
                    styles.tabular,
                    {
                      color:
                        selectedMonthOverMonth.deltaCents >= 0
                          ? theme.colors.income
                          : theme.colors.expense,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  环比{' '}
                  {maskSensitiveAmount(
                    `${selectedMonthOverMonth.deltaCents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(selectedMonthOverMonth.deltaCents))}`,
                    amountsHidden
                  )}
                </Text>
              ) : null}
            </View>
            <View style={[styles.kpiGrid, { marginTop: theme.spacing.md }]}>
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  净资产
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color:
                        selectedPoint.netWorthCents < 0 ? theme.colors.expense : theme.colors.text,
                      fontSize: theme.fontSize.lg,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: theme.spacing.xs,
                    },
                  ]}
                >
                  {maskSensitiveAmount(
                    formatCentsToYuan(selectedPoint.netWorthCents),
                    amountsHidden
                  )}
                </Text>
              </View>
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  总资产
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.text,
                      fontSize: theme.fontSize.lg,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: theme.spacing.xs,
                    },
                  ]}
                >
                  {maskSensitiveAmount(
                    formatCentsToYuan(selectedPoint.totalAssetsCents),
                    amountsHidden
                  )}
                </Text>
              </View>
              <View style={styles.kpiItem}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  总负债
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[
                    styles.tabular,
                    {
                      color:
                        selectedPoint.totalLiabilitiesCents > 0
                          ? theme.colors.expense
                          : theme.colors.text,
                      fontSize: theme.fontSize.lg,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: theme.spacing.xs,
                    },
                  ]}
                >
                  {maskSensitiveAmount(
                    formatCentsToYuan(selectedPoint.totalLiabilitiesCents),
                    amountsHidden
                  )}
                </Text>
              </View>
            </View>
          </View>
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
    minWidth: 40,
    minHeight: 40,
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
  sectionHeader: {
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
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
});