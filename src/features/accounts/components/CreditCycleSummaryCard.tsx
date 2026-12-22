import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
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
  currency?: CurrencyCode;
  amountsHidden: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  canRepay: boolean;
  onShiftCycle: (delta: number) => void;
  onPressRepay: () => void;
}

export function CreditCycleSummaryCard({
  cycle,
  currency,
  amountsHidden,
  canGoPrev,
  canGoNext,
  canRepay,
  onShiftCycle,
  onPressRepay,
}: CreditCycleSummaryCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const displayCurrency = normalizeCurrencyCode(currency);
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, displayCurrency), amountsHidden);
  const statementLines: readonly { key: string; label: string; cents: number; color: string }[] = [
    { key: 'expense', label: '消费总额', cents: cycle.expenseCents, color: theme.colors.text },
    {
      key: 'refund',
      label: '退款抵扣',
      cents: cycle.refundCents,
      color: cycle.refundCents > 0 ? theme.colors.income : theme.colors.textSecondary,
    },
    { key: 'net', label: '本期消费净额', cents: cycle.netCents, color: theme.colors.text },
    {
      key: 'repaid',
      label: '已抵扣还款',
      cents: cycle.repaidCents,
      color: cycle.repaidCents > 0 ? theme.colors.action : theme.colors.textSecondary,
    },
  ];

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

      <View style={{ marginTop: theme.spacing.md }}>
        {statementLines.map((line, index) => (
          <View key={line.key}>
            {index > 0 ? <InsetDivider inset={0} /> : null}
            <View
              accessible
              accessibilityLabel={`${line.label} ${maskAmount(line.cents)}`}
              style={styles.statementRow}
            >
              <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
                {line.label}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  styles.statementAmount,
                  {
                    color: line.color,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {maskAmount(line.cents)}
              </Text>
            </View>
          </View>
        ))}
        <InsetDivider inset={0} />
        <View
          accessible
          accessibilityLabel={`剩余待还 ${maskAmount(cycle.remainingCents)}`}
          style={styles.dueRow}
        >
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            剩余待还
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.tabular,
              styles.statementAmount,
              {
                color: cycle.remainingCents > 0 ? theme.colors.expense : theme.colors.text,
                fontSize: theme.fontSize.xxl,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {maskAmount(cycle.remainingCents)}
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
  cycleHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cycleNavBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  cycleTitleWrap: { flex: 1, alignItems: 'center' },
  statementRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  dueRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  statementAmount: { flexShrink: 1, textAlign: 'right' },
  settledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
