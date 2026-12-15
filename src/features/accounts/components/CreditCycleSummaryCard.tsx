import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { CreditCycleDetail } from '../../transactions/service';
import { formatBillingCycleLabel } from '../rules/billing-cycle-rules';

function formatMonthDay(isoDate: string): string {
  return `${Number(isoDate.slice(5, 7))}月${Number(isoDate.slice(8, 10))}日`;
}

export interface CreditCycleSummaryCardProps {
  cycle: CreditCycleDetail['cycle'];
  amountsHidden: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  canRepay: boolean;
  onShiftCycle: (delta: number) => void;
  onPressRepay: () => void;
}

export function CreditCycleSummaryCard({
  cycle,
  amountsHidden,
  canGoPrev,
  canGoNext,
  canRepay,
  onShiftCycle,
  onPressRepay,
}: CreditCycleSummaryCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

  return (
    <SurfaceCard padding="lg">
      <View style={styles.cycleHeaderRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="上一期"
          hitSlop={10}
          disabled={!canGoPrev}
          onPress={() => onShiftCycle(-1)}
          style={({ pressed }) => [
            styles.cycleNavBtn,
            !canGoPrev && { opacity: theme.opacity.disabled },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="chevron-back" size={18} color={theme.colors.textSecondary} />
        </Pressable>

        <View style={styles.cycleTitleWrap}>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {`${formatBillingCycleLabel(cycle)} · ${cycle.issued ? '已出账' : '未出账（本期）'}`}
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                marginTop: 2,
              },
            ]}
          >
            {`${cycle.startDate} 至 ${cycle.endDate}${
              cycle.dueDate ? ` · 还款日 ${formatMonthDay(cycle.dueDate)}` : ''
            }`}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="下一期"
          hitSlop={10}
          disabled={!canGoNext}
          onPress={() => onShiftCycle(1)}
          style={({ pressed }) => [
            styles.cycleNavBtn,
            !canGoNext && { opacity: theme.opacity.disabled },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
        </Pressable>
      </View>

      <View style={[styles.kpiRow, { marginTop: theme.spacing.lg }]}>
        <View style={styles.flex}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            剩余待还
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: cycle.remainingCents > 0 ? theme.colors.expense : theme.colors.income,
                fontSize: theme.fontSize.xxl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 4,
              },
            ]}
          >
            {maskAmount(cycle.remainingCents)}
          </Text>
        </View>

        <View style={styles.flex}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            本期消费净额
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.xxl,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 4,
              },
            ]}
          >
            {maskAmount(cycle.netCents)}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.breakdownBar,
          {
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
            marginTop: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
            paddingHorizontal: theme.spacing.md,
          },
        ]}
      >
        <View style={styles.breakdownCol}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>消费总额</Text>
          <Text
            numberOfLines={1}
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
            {maskAmount(cycle.expenseCents)}
          </Text>
        </View>

        <View style={styles.breakdownCol}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>退款抵扣</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.tabular,
              {
                color: cycle.refundCents > 0 ? theme.colors.income : theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {maskAmount(cycle.refundCents)}
          </Text>
        </View>

        <View style={styles.breakdownCol}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>已抵扣还款</Text>
          <Text
            numberOfLines={1}
            style={[
              styles.tabular,
              {
                color: cycle.repaidCents > 0 ? theme.colors.action : theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {maskAmount(cycle.repaidCents)}
          </Text>
        </View>
      </View>

      {canRepay ? (
        <View style={{ marginTop: theme.spacing.lg }}>
          <Button label="去还这一期" onPress={onPressRepay} />
        </View>
      ) : cycle.netCents > 0 && cycle.remainingCents === 0 ? (
        <View
          style={[
            styles.settledBadge,
            {
              backgroundColor: theme.colors.incomeSubtle,
              borderRadius: theme.radius.md,
              marginTop: theme.spacing.md,
            },
          ]}
        >
          <AppIcon name="checkmark-circle" size={16} color={theme.colors.incomeTextOnSubtle} />
          <Text
            style={{
              color: theme.colors.incomeTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            本期已结清
          </Text>
        </View>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cycleHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cycleNavBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  cycleTitleWrap: { flex: 1, alignItems: 'center' },
  kpiRow: { flexDirection: 'row', gap: 16 },
  breakdownBar: { flexDirection: 'row', gap: 8 },
  breakdownCol: { flex: 1, minWidth: 0 },
  settledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
