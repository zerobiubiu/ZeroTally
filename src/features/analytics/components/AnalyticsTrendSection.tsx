import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type {
  AnalyticsKind,
  AnalyticsScope,
  AnalyticsTrendPoint,
  ScopedAnalyticsReport,
} from '../types';
import {
  CHART_BAR_MAX_HEIGHT,
  DAILY_BAR_MAX_HEIGHT,
  analyticsStyles as styles,
} from './AnalyticsStyles';

interface AnalyticsTrendSectionProps {
  scope: AnalyticsScope;
  kind: AnalyticsKind;
  report: ScopedAnalyticsReport | null;
  amountsHidden: boolean;
  todayIso: string;
  effectiveSelectedDayKey: string | null;
  selectedDayPoint: AnalyticsTrendPoint | null;
  onSelectDay: (dayKey: string) => void;
  onDrillDownDay: (dayKey: string) => void;
  onDrillDownTrendPoint: (pointKey: string) => void;
}

/**
 * 账务分析主趋势看板：
 * - 按月模式：全月 1..末日单日交互柱图 + 日均虚线参考线 + 当日拆解与一键看明细
 * - 按年/全部模式：可下钻月份/年份的双柱对比趋势图
 */
export function AnalyticsTrendSection({
  scope,
  kind,
  report,
  amountsHidden,
  todayIso,
  effectiveSelectedDayKey,
  selectedDayPoint,
  onSelectDay,
  onDrillDownDay,
  onDrillDownTrendPoint,
}: AnalyticsTrendSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const money = (cents: number): string =>
    maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

  const isDailyTrend = report?.trendGranularity === 'day';
  const isDenseYearTrend = scope === 'year';
  const barFillColor = kind === 'expense' ? theme.colors.expense : theme.colors.income;
  const daysCount = isDailyTrend ? (report?.trendPoints.length ?? 0) : 0;

  const maxDailyCents = useMemo(() => {
    if (!report || report.trendGranularity !== 'day') {
      return 0;
    }
    let peak = 0;
    for (const pt of report.trendPoints) {
      const val = kind === 'expense' ? pt.expenseCents : pt.incomeCents;
      if (val > peak) {
        peak = val;
      }
    }
    return peak;
  }, [kind, report]);

  const maxTrendCents = useMemo(() => {
    if (!report || report.trendGranularity === 'day') {
      return 0;
    }
    let peak = 0;
    for (const pt of report.trendPoints) {
      if (pt.expenseCents > peak) peak = pt.expenseCents;
      if (pt.incomeCents > peak) peak = pt.incomeCents;
    }
    return peak;
  }, [report]);

  const dailyAvgLineBottom = useMemo(() => {
    if (
      !isDailyTrend ||
      kind !== 'expense' ||
      !report ||
      report.dailyAvgExpenseCents <= 0 ||
      maxDailyCents <= 0 ||
      report.dailyAvgExpenseCents >= maxDailyCents
    ) {
      return null;
    }
    return Math.round((report.dailyAvgExpenseCents / maxDailyCents) * DAILY_BAR_MAX_HEIGHT);
  }, [isDailyTrend, kind, maxDailyCents, report]);

  if (isDailyTrend) {
    return (
      <View style={{ marginTop: theme.spacing.lg }}>
        <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {kind === 'expense' ? '本月单日支出' : '本月单日收入'}
          </Text>
          <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 11 }]}>
            {kind === 'expense' && (report?.dailyAvgExpenseCents ?? 0) > 0
              ? `日均 ${money(report?.dailyAvgExpenseCents ?? 0)}`
              : '点按任意日期查看当日拆解'}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: 14,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.md,
            },
          ]}
        >
          {maxDailyCents <= 0 ? (
            <View style={styles.dailyEmptyWrap}>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
                {kind === 'expense' ? '本月暂无单日支出记录' : '本月暂无单日收入记录'}
              </Text>
            </View>
          ) : (
            <>
              {/* 一屏总览全月 1..末日柱图 + 虚线日均参考线 */}
              <View style={styles.dailyPlotWrap}>
                {dailyAvgLineBottom !== null ? (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.avgRefLine,
                      {
                        bottom: dailyAvgLineBottom + 20,
                        borderColor: theme.colors.borderStrong,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.avgRefTag,
                        {
                          color: theme.colors.textMuted,
                          backgroundColor: theme.colors.surfaceRaised,
                        },
                      ]}
                    >
                      日均
                    </Text>
                  </View>
                ) : null}

                <View style={styles.dailyBarsRow}>
                  {(report?.trendPoints ?? []).map((pt, idx) => {
                    const dayNum = idx + 1;
                    const val = kind === 'expense' ? pt.expenseCents : pt.incomeCents;
                    const selected = pt.key === effectiveSelectedDayKey;
                    const isToday = pt.key === todayIso;
                    const barHeight =
                      val > 0
                        ? Math.max(4, Math.round((val / maxDailyCents) * DAILY_BAR_MAX_HEIGHT))
                        : 2;
                    const showTick =
                      selected || dayNum === 1 || dayNum === daysCount || dayNum % 5 === 0;

                    return (
                      <Pressable
                        key={pt.key}
                        accessibilityRole="button"
                        accessibilityLabel={`${pt.label}，${kind === 'expense' ? '支出' : '收入'} ${money(Math.max(0, val))}`}
                        accessibilityState={{ selected }}
                        onPress={() => {
                          hapticSelection();
                          onSelectDay(pt.key);
                        }}
                        style={[
                          styles.dailyCol,
                          selected && {
                            backgroundColor: theme.colors.surfaceGrouped,
                            borderRadius: 6,
                          },
                        ]}
                      >
                        <View style={styles.dailyBarSlot}>
                          <View
                            style={[
                              styles.dailyBar,
                              {
                                height: barHeight,
                                backgroundColor: val > 0 ? barFillColor : theme.colors.divider,
                                opacity: val > 0 ? (selected ? 1 : 0.48) : 0.7,
                              },
                            ]}
                          />
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.tabular,
                            {
                              color: selected
                                ? theme.colors.action
                                : isToday
                                  ? theme.colors.text
                                  : theme.colors.textMuted,
                              fontSize: 10,
                              fontWeight:
                                selected || isToday
                                  ? theme.fontWeight.semibold
                                  : theme.fontWeight.regular,
                              marginTop: 4,
                              height: 14,
                            },
                          ]}
                        >
                          {showTick ? String(dayNum) : ''}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* 选中日期拆解条 + 一键直达当日明细 */}
              {selectedDayPoint ? (
                <View
                  style={[
                    styles.selectedDayPanel,
                    {
                      borderTopColor: theme.colors.divider,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      marginTop: theme.spacing.sm,
                      paddingTop: theme.spacing.md,
                    },
                  ]}
                >
                  <View style={styles.selectedDayHeader}>
                    <View style={styles.selectedDayTitleRow}>
                      <Text
                        style={{
                          color: theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        {formatDaySectionTitle(selectedDayPoint.key, todayIso)}
                      </Text>
                      <Text
                        style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}
                      >
                        {selectedDayPoint.transactionCount ?? 0} 笔
                      </Text>
                    </View>

                    {(selectedDayPoint.transactionCount ?? 0) > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`查看 ${selectedDayPoint.key} 明细`}
                        onPress={() => onDrillDownDay(selectedDayPoint.key)}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.dayDetailBtn,
                          {
                            backgroundColor: theme.colors.actionSurface,
                            borderRadius: theme.radius.full,
                          },
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <Text
                          style={{
                            color: theme.colors.actionTextOnSubtle,
                            fontSize: 11,
                            fontWeight: theme.fontWeight.semibold,
                          }}
                        >
                          看明细
                        </Text>
                        <AppIcon
                          name="chevron-forward"
                          size={12}
                          color={theme.colors.actionTextOnSubtle}
                        />
                      </Pressable>
                    ) : null}
                  </View>

                  <View style={styles.selectedDayMetrics}>
                    <View style={styles.selectedDayMetricCell}>
                      <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>当日支出</Text>
                      <Text
                        style={[
                          styles.tabular,
                          {
                            color:
                              selectedDayPoint.expenseCents > 0
                                ? theme.colors.expense
                                : theme.colors.textMuted,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                            marginTop: 2,
                          },
                        ]}
                      >
                        {money(selectedDayPoint.expenseCents)}
                      </Text>
                    </View>
                    <View style={styles.selectedDayMetricCell}>
                      <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>当日收入</Text>
                      <Text
                        style={[
                          styles.tabular,
                          {
                            color:
                              selectedDayPoint.incomeCents > 0
                                ? theme.colors.income
                                : theme.colors.textMuted,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                            marginTop: 2,
                          },
                        ]}
                      >
                        {money(selectedDayPoint.incomeCents)}
                      </Text>
                    </View>
                    <View style={styles.selectedDayMetricCell}>
                      <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>当日结余</Text>
                      <Text
                        style={[
                          styles.tabular,
                          {
                            color: theme.colors.text,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                            marginTop: 2,
                          },
                        ]}
                      >
                        {money(selectedDayPoint.balanceCents)}
                      </Text>
                    </View>
                  </View>
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <View style={{ marginTop: theme.spacing.lg }}>
      <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {report?.trendTitle ?? '收支趋势'}
        </Text>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.colors.expense }]} />
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>支出</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: theme.colors.income }]} />
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>收入</Text>
          </View>
        </View>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderRadius: 14,
            paddingHorizontal: isDenseYearTrend ? theme.spacing.sm : theme.spacing.lg,
            paddingVertical: theme.spacing.lg,
          },
        ]}
      >
        <View style={[styles.chartRow, { gap: isDenseYearTrend ? 2 : 4 }]}>
          {(report?.trendPoints ?? []).map((pt) => {
            const expHeight =
              maxTrendCents > 0 && pt.expenseCents > 0
                ? Math.max(4, Math.round((pt.expenseCents / maxTrendCents) * CHART_BAR_MAX_HEIGHT))
                : 2;
            const incHeight =
              maxTrendCents > 0 && pt.incomeCents > 0
                ? Math.max(4, Math.round((pt.incomeCents / maxTrendCents) * CHART_BAR_MAX_HEIGHT))
                : 2;

            const compactLabel = isDenseYearTrend ? pt.label.replace('月', '') : pt.label;

            return (
              <Pressable
                key={pt.key}
                accessibilityRole="button"
                accessibilityLabel={`${pt.label}，支出 ${money(pt.expenseCents)}，收入 ${money(pt.incomeCents)}`}
                onPress={() => {
                  hapticLight();
                  onDrillDownTrendPoint(pt.key);
                }}
                style={({ pressed }) => [
                  styles.chartCol,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <View style={[styles.barsWrap, { gap: isDenseYearTrend ? 1.5 : 3 }]}>
                  <View
                    style={[
                      styles.bar,
                      {
                        width: isDenseYearTrend ? 5 : 10,
                        height: expHeight,
                        backgroundColor:
                          pt.expenseCents > 0 ? theme.colors.expense : theme.colors.divider,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.bar,
                      {
                        width: isDenseYearTrend ? 5 : 10,
                        height: incHeight,
                        backgroundColor:
                          pt.incomeCents > 0 ? theme.colors.income : theme.colors.divider,
                      },
                    ]}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.textMuted,
                      fontSize: isDenseYearTrend ? 11 : theme.fontSize.xs,
                      fontWeight: theme.fontWeight.regular,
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
      </View>
    </View>
  );
}
