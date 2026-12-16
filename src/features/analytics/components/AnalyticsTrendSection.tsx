import React, { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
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
import { shouldShowDenseAxisLabel } from '../chart-axis-rules';
import {
  CHART_BAR_MAX_HEIGHT,
  DAILY_BAR_MAX_HEIGHT,
  analyticsStyles as styles,
} from './AnalyticsStyles';

/** 共用零轴，超额退款导致的负支出向下画；两端为非零小额保留最小柱高。 */
function makeBarScale(points: readonly AnalyticsTrendPoint[], dailyKind: AnalyticsKind | null) {
  const height = dailyKind ? DAILY_BAR_MAX_HEIGHT : CHART_BAR_MAX_HEIGHT;
  let min = 0;
  let max = 0;
  for (const point of points) {
    if (dailyKind !== 'income') {
      min = Math.min(min, point.expenseCents);
      max = Math.max(max, point.expenseCents);
    }
    if (dailyKind !== 'expense') max = Math.max(max, point.incomeCents);
  }
  const zeroBottom = min < 0
    ? Math.max(4, Math.min(height - 4, Math.round((-min / (max - min)) * height)))
    : 0;

  function offset(cents: number): number {
    if (cents === 0) return 0;
    return cents < 0
      ? -Math.round((cents / min) * zeroBottom)
      : Math.round((cents / max) * (height - zeroBottom));
  }

  function barStyle(cents: number) {
    const barHeight = cents === 0 ? 2 : Math.max(4, Math.abs(offset(cents)));
    return { height: barHeight, bottom: cents < 0 ? zeroBottom - barHeight : zeroBottom };
  }

  return { min, max, zeroBottom, offset, barStyle };
}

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

  const scale = useMemo(
    () => makeBarScale(report?.trendPoints ?? [], isDailyTrend ? kind : null),
    [isDailyTrend, kind, report]
  );
  const zeroLine = scale.zeroBottom > 0 ? (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: scale.zeroBottom,
        height: 1,
        backgroundColor: theme.colors.borderStrong,
      }}
    />
  ) : null;

  if (isDailyTrend) {
    const dailyAvg = kind === 'expense' ? report.dailyAvgExpenseCents : 0;
    const dailyAvgLineBottom = dailyAvg !== 0 && dailyAvg > scale.min && dailyAvg < scale.max
      ? scale.zeroBottom + scale.offset(dailyAvg)
      : null;
    const hasEntries = (kind === 'expense' ? report.expenseByAccount : report.incomeByAccount).length > 0;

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
          <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
            {dailyAvg !== 0
              ? `日均 ${money(dailyAvg)}`
              : '点按任意日期查看当日拆解'}
          </Text>
        </View>

        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: 16,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.md,
            },
          ]}
        >
          {!hasEntries ? (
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
                    const showTick =
                      selected || dayNum === 1 || dayNum === daysCount || dayNum % 5 === 0;

                    return (
                      <Pressable
                        key={pt.key}
                        accessibilityRole="button"
                        accessibilityLabel={`${pt.label}，${kind === 'expense' ? '支出' : '收入'} ${money(val)}`}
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
                          {zeroLine}
                          <View
                            style={[
                              styles.dailyBar,
                              scale.barStyle(val),
                              {
                                backgroundColor: val !== 0 ? barFillColor : theme.colors.divider,
                                opacity: val !== 0 ? (selected ? 1 : 0.48) : 0.7,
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
                              fontSize: 12,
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
                      borderTopWidth: 1,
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
                            fontSize: 12,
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
                      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>当日支出</Text>
                      <Text
                        style={[
                          styles.tabular,
                          {
                            color:
                              selectedDayPoint.expenseCents !== 0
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
                      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>当日收入</Text>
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
                      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>当日结余</Text>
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
            borderRadius: 16,
            paddingHorizontal: isDenseYearTrend ? theme.spacing.sm : theme.spacing.lg,
            paddingVertical: theme.spacing.lg,
          },
        ]}
      >
        <View style={[styles.chartRow, { gap: isDenseYearTrend ? 2 : 4 }]}>
          {(report?.trendPoints ?? []).map((pt, index, allPoints) => {
            const compactLabel = isDenseYearTrend ? pt.label.replace('月', '') : pt.label;
            const showLabel = shouldShowDenseAxisLabel(index, allPoints.length, false);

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
                  {zeroLine}
                  <View
                    style={[
                      styles.bar,
                      scale.barStyle(pt.expenseCents),
                      {
                        width: isDenseYearTrend ? 5 : 10,
                        backgroundColor:
                          pt.expenseCents !== 0 ? theme.colors.expense : theme.colors.divider,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.bar,
                      scale.barStyle(pt.incomeCents),
                      {
                        width: isDenseYearTrend ? 5 : 10,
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
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.regular,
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
      </View>
    </View>
  );
}
