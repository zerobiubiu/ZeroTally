import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMonthTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { OptionChip } from '../../../shared/ui/OptionChip';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { BudgetConfig, BudgetProgress, DailyBudgetAllowance } from '../types';

const WARN_OPTIONS = [70, 80, 90] as const;

export interface BudgetTotalCardProps {
  monthKey: string;
  config: BudgetConfig;
  totalProgress: BudgetProgress | null;
  dailyAllowance: DailyBudgetAllowance | null;
  amountsHidden: boolean;
  onEditTotal: () => void;
  onChangeWarning: (percent: number) => void;
}

/** 月度总预算进度、每日可用金额与预警阈值卡。 */
export function BudgetTotalCard({
  monthKey,
  config,
  totalProgress,
  dailyAllowance,
  amountsHidden,
  onEditTotal,
  onChangeWarning,
}: BudgetTotalCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const statusColor = (status: 'safe' | 'warning' | 'exceeded'): string =>
    status === 'exceeded'
      ? theme.colors.expense
      : status === 'warning'
        ? theme.colors.warning
        : theme.colors.action;

  return (
    <>
      <SectionHeader title={`${formatMonthTitle(monthKey)}总预算`} style={{ marginTop: 16 }} />
      <SurfaceCard>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="设置月度总预算"
          onPress={onEditTotal}
          style={({ pressed }) => [
            styles.totalBlock,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <View style={styles.betweenRow}>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>
              月度总预算
            </Text>
            <View style={styles.editHintRow}>
              <Text
                style={[
                  styles.tabular,
                  {
                    color:
                      config.monthlyTotalCents > 0
                        ? theme.colors.text
                        : theme.colors.placeholder,
                    fontSize: 18,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {config.monthlyTotalCents > 0
                  ? maskSensitiveAmount(
                      formatCentsToYuan(config.monthlyTotalCents),
                      amountsHidden
                    )
                  : '点击设置'}
              </Text>
              <AppIcon name="chevron-forward" size={16} color={theme.colors.placeholder} />
            </View>
          </View>

          {totalProgress ? (
            <View style={{ marginTop: 12 }}>
              <View style={[styles.progressTrack, { backgroundColor: theme.colors.chipInactive }]}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(100, totalProgress.usedPercent)}%`,
                      backgroundColor: statusColor(totalProgress.status),
                    },
                  ]}
                />
              </View>
              <View style={[styles.betweenRow, { marginTop: 8 }]}>
                <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
                  已用{' '}
                  {maskSensitiveAmount(
                    formatCentsToYuan(totalProgress.spentCents),
                    amountsHidden
                  )}{' '}
                  （{totalProgress.usedPercent}%）
                </Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: statusColor(totalProgress.status),
                      fontSize: 12,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {totalProgress.remainingCents >= 0 ? '剩余 ' : '超支 '}
                  {maskSensitiveAmount(
                    formatCentsToYuan(Math.abs(totalProgress.remainingCents)),
                    amountsHidden
                  )}
                </Text>
              </View>
              {dailyAllowance ? (
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.textSecondary,
                      fontSize: 12,
                      marginTop: 6,
                    },
                  ]}
                >
                  {dailyAllowance.remainingCents < 0
                    ? `本月超出预算 ${maskSensitiveAmount(
                        formatCentsToYuan(Math.abs(dailyAllowance.remainingCents)),
                        amountsHidden
                      )} · 距月底还有 ${dailyAllowance.daysLeft} 天`
                    : `本月剩余 ${dailyAllowance.daysLeft} 天 · 今日可用 ${maskSensitiveAmount(
                        formatCentsToYuan(dailyAllowance.dailyAvailableCents),
                        amountsHidden
                      )}`}
                </Text>
              ) : null}
            </View>
          ) : null}
        </Pressable>

        <InsetDivider />

        <View style={styles.warnRow}>
          <Text style={{ color: theme.colors.textSecondary, fontSize: 14 }}>预警阈值</Text>
          <View style={styles.warnChips}>
            {WARN_OPTIONS.map((pct) => (
              <OptionChip
                key={pct}
                label={`${pct}%`}
                selected={config.warningPercent === pct}
                tabular
                onPress={() => onChangeWarning(pct)}
              />
            ))}
          </View>
        </View>
      </SurfaceCard>
    </>
  );
}

const styles = StyleSheet.create({
  totalBlock: {
    padding: 16,
  },
  betweenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  editHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  progressTrack: {
    height: 7,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 9999,
  },
  warnRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  warnChips: {
    flexDirection: 'row',
    gap: 6,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
