import React, { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { AnalyticsScope, MetricDelta, ScopedAnalyticsReport } from '../types';
import { analyticsStyles as styles } from './AnalyticsStyles';

function formatDeltaBadge(
  label: string,
  delta: MetricDelta,
  amountsHidden: boolean
): string | null {
  if (delta.changePercent !== null) {
    const sign = delta.changePercent > 0 ? '+' : '';
    return `${label} ${sign}${delta.changePercent.toFixed(1)}%`;
  }
  if (delta.deltaCents === 0) {
    return `${label} 持平`;
  }
  const sign = delta.deltaCents > 0 ? '+' : '-';
  const formatted = maskSensitiveAmount(
    formatCentsToYuan(Math.abs(delta.deltaCents)),
    amountsHidden
  );
  return `${label} ${sign}${formatted}`;
}

interface AnalyticsSummaryCardProps {
  scope: AnalyticsScope;
  periodTitle: string;
  report: ScopedAnalyticsReport | null;
  amountsHidden: boolean;
  isDailyTrend: boolean;
  onShiftPeriod: (delta: -1 | 1) => void;
  onOpenPeriodPicker: () => void;
  onJumpToPeakDay: (occurredOn: string) => void;
}

/**
 * 账务分析顶部周期对照卡：
 * 支出、收入、结余并列，用来看这一期的结果；环比/同比、日均、结余率与峰值日是这一页才有的分析层。
 * 下方「支出分析 / 收入分析」才决定柱图和分类排行看哪一边。
 */
export function AnalyticsSummaryCard({
  scope,
  periodTitle,
  report,
  amountsHidden,
  isDailyTrend,
  onShiftPeriod,
  onOpenPeriodPicker,
  onJumpToPeakDay,
}: AnalyticsSummaryCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const money = (cents: number): string =>
    maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

  const comparisonBadges = useMemo(() => {
    const cmp = report?.comparison;
    if (!cmp) {
      return [] as { key: string; text: string; tone: 'up' | 'down' | 'flat' }[];
    }
    const result: { key: string; text: string; tone: 'up' | 'down' | 'flat' }[] = [];
    const pushItem = (
      key: string,
      prefix: string,
      delta: MetricDelta,
      increaseIsExpense: boolean
    ) => {
      const text = formatDeltaBadge(prefix, delta, amountsHidden);
      if (!text) return;
      const tone =
        delta.deltaCents === 0
          ? 'flat'
          : increaseIsExpense
            ? delta.deltaCents > 0
              ? 'up'
              : 'down'
            : delta.deltaCents > 0
              ? 'down'
              : 'up';
      result.push({ key, text, tone });
    };

    pushItem('prev-exp', `支出${cmp.previous.label}`, cmp.previous.expenseDelta, true);
    if (
      cmp.yearOverYear &&
      (cmp.yearOverYear.expenseCents !== 0 || (report?.summary.expenseCents ?? 0) !== 0)
    ) {
      pushItem('yoy-exp', `支出${cmp.yearOverYear.label}`, cmp.yearOverYear.expenseDelta, true);
    }
    if (cmp.previous.incomeCents > 0 || (report?.summary.incomeCents ?? 0) > 0) {
      pushItem('prev-inc', `收入${cmp.previous.label}`, cmp.previous.incomeDelta, false);
    }
    if (cmp.yearOverYear && (cmp.yearOverYear.incomeCents > 0 || (report?.summary.incomeCents ?? 0) > 0)) {
      pushItem('yoy-inc', `收入${cmp.yearOverYear.label}`, cmp.yearOverYear.incomeDelta, false);
    }
    return result;
  }, [amountsHidden, report]);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: 16,
          padding: theme.spacing.lg,
        },
      ]}
    >
      {scope === 'all' ? (
        <View style={styles.allHeader}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {periodTitle}
          </Text>
          {report?.dateRangeLabel ? (
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  marginTop: theme.spacing.xs,
                },
              ]}
            >
              {report.dateRangeLabel}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.periodRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={scope === 'month' ? '上一个月' : '上一年'}
            onPress={() => {
              hapticLight();
              onShiftPeriod(-1);
            }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.periodArrow,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="chevron-back" size={20} color={theme.colors.text} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`选择${scope === 'month' ? '月份' : '年份'}，当前 ${periodTitle}`}
            onPress={onOpenPeriodPicker}
            hitSlop={8}
            style={({ pressed }) => [
              styles.periodCenterBtn,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {periodTitle}
            </Text>
            <AppIcon name="chevron-down" size={14} color={theme.colors.textMuted} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={scope === 'month' ? '下一个月' : '下一年'}
            onPress={() => {
              hapticLight();
              onShiftPeriod(1);
            }}
            hitSlop={8}
            style={({ pressed }) => [
              styles.periodArrow,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="chevron-forward" size={20} color={theme.colors.text} />
          </Pressable>
        </View>
      )}

      <View style={[styles.kpiGrid, { marginTop: theme.spacing.lg }]}>
        <View
          accessible
          accessibilityLabel={`支出 ${money(report?.summary.expenseCents ?? 0)}`}
          style={styles.kpiItem}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>支出</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.expense,
                fontSize: theme.fontSize.xl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {money(report?.summary.expenseCents ?? 0)}
          </Text>
        </View>
        <View
          accessible
          accessibilityLabel={`收入 ${money(report?.summary.incomeCents ?? 0)}`}
          style={styles.kpiItem}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>收入</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.income,
                fontSize: theme.fontSize.xl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {money(report?.summary.incomeCents ?? 0)}
          </Text>
        </View>
        <View
          accessible
          accessibilityLabel={`结余 ${money(report?.summary.balanceCents ?? 0)}`}
          style={styles.kpiItem}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>结余</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.xl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {money(report?.summary.balanceCents ?? 0)}
          </Text>
        </View>
      </View>

      {/* 环比 / 同比紧凑胶囊 */}
      {comparisonBadges.length > 0 ? (
        <View style={[styles.deltaStrip, { marginTop: theme.spacing.md }]}>
          {comparisonBadges.map((badge) => {
            const bg =
              badge.tone === 'up'
                ? theme.colors.expenseSubtle
                : badge.tone === 'down'
                  ? theme.colors.actionSurface
                  : theme.colors.chipInactive;
            const fg =
              badge.tone === 'up'
                ? theme.colors.expenseTextOnSubtle
                : badge.tone === 'down'
                  ? theme.colors.action
                  : theme.colors.textMuted;
            return (
              <View
                key={badge.key}
                style={[styles.deltaChip, { backgroundColor: bg, borderRadius: 8 }]}
              >
                <Text
                  style={[
                    styles.tabular,
                    { color: fg, fontSize: 12, fontWeight: theme.fontWeight.semibold },
                  ]}
                >
                  {badge.text}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View
        style={[
          styles.subMetaRow,
          {
            borderTopColor: theme.colors.divider,
            borderTopWidth: 1,
            marginTop: theme.spacing.md,
            paddingTop: theme.spacing.md,
          },
        ]}
      >
        <View style={styles.subMetaItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            日均支出
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {money(report?.dailyAvgExpenseCents ?? 0)}
          </Text>
        </View>

        <View style={styles.subMetaItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            结余率
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {report && report.savingsRatePercent !== null ? `${report.savingsRatePercent}%` : '-'}
          </Text>
        </View>

        <View style={styles.subMetaItem}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            单笔均价
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {money(report?.highlights.avgExpensePerTxCents ?? 0)}
          </Text>
        </View>
      </View>

      {report && report.highlights.activeExpenseDays > 0 ? (
        <View
          style={[
            styles.highlightFootnote,
            {
              backgroundColor: theme.colors.surfaceGrouped,
              borderRadius: 10,
              marginTop: theme.spacing.md,
            },
          ]}
        >
          <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
            消费 {report.highlights.activeExpenseDays} 天 · 流水 {report.summary.transactionCount} 笔
          </Text>
          {report.highlights.peakExpenseDay ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="定位峰值消费日"
              disabled={!isDailyTrend}
              onPress={() => {
                if (isDailyTrend && report.highlights.peakExpenseDay) {
                  hapticSelection();
                  onJumpToPeakDay(report.highlights.peakExpenseDay.occurredOn);
                }
              }}
              style={({ pressed }) => [
                pressed && isDailyTrend && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={[
                  styles.tabular,
                  {
                    color: isDailyTrend ? theme.colors.action : theme.colors.textSecondary,
                    fontSize: 12,
                    fontWeight: isDailyTrend
                      ? theme.fontWeight.semibold
                      : theme.fontWeight.regular,
                  },
                ]}
              >
                峰值 {report.highlights.peakExpenseDay.occurredOn.slice(5)}（
                {money(report.highlights.peakExpenseDay.totalCents)}）
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
