import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMonthTitle } from '../../../../shared/date/date';
import { formatCentsToYuan } from '../../../../shared/money/money';
import { AppIcon } from '../../../../shared/ui/AppIcon';
import { SectionHeader } from '../../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../../theme/theme-context';
import { maskSensitiveAmount } from '../../../security/rules';
import type { CashflowReport } from '../types';

export interface CashflowSummaryCardProps {
  report: CashflowReport;
  amountsHidden: boolean;
}

export interface CashflowForecastCardProps {
  report: CashflowReport;
  amountsHidden: boolean;
  expandedMonth: string | null;
  onToggleMonth: (monthKey: string) => void;
}

function forecastKindLabel(kind: 'fixed_expense' | 'salary' | 'mortgage' | 'subscription'): string {
  if (kind === 'salary') return '月薪';
  if (kind === 'mortgage') return '房贷';
  if (kind === 'subscription') return '订阅';
  return '固定支出';
}

/** 年度固定支出与未来 12 个月预计结余总览卡。 */
export function CashflowSummaryCard({
  report,
  amountsHidden,
}: CashflowSummaryCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <SurfaceCard padding="md">
      <View style={styles.metricRow}>
        <View style={styles.flex}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            {report.annualFixedExpense.year} 年固定支出（含订阅与房贷）
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.text,
                fontSize: 20,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {maskSensitiveAmount(
              formatCentsToYuan(report.annualFixedExpense.totalCents),
              amountsHidden
            )}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            共 {report.annualFixedExpense.items.length} 项启用的固定支出计划
          </Text>
        </View>
      </View>
      <View
        style={[
          styles.divider,
          {
            backgroundColor: theme.colors.divider,
            height: theme.borderWidth.hairline,
            marginVertical: 12,
          },
        ]}
      />
      <View style={styles.metricRow}>
        <View style={styles.flex}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            未来 12 个月预计结余
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: report.totalNetCents >= 0 ? theme.colors.income : theme.colors.expense,
                fontSize: 20,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {report.totalNetCents >= 0 ? '+' : '-'}
            {maskSensitiveAmount(formatCentsToYuan(Math.abs(report.totalNetCents)), amountsHidden)}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            预计收入 {maskSensitiveAmount(formatCentsToYuan(report.totalIncomeCents), amountsHidden)}{' '}
            · 预计支出{' '}
            {maskSensitiveAmount(formatCentsToYuan(report.totalExpenseCents), amountsHidden)}
          </Text>
        </View>
      </View>
    </SurfaceCard>
  );
}

/** 未来 12 个月现金流预测（可展开每月明细）与当前自然年固定支出构成。 */
export function CashflowForecastCard({
  report,
  amountsHidden,
  expandedMonth,
  onToggleMonth,
}: CashflowForecastCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const currentMonthKey = report.todayIso.slice(0, 7);

  return (
    <>
      <View>
        <SectionHeader title="未来 12 个月现金流预测" />
        <SurfaceCard>
          {report.months.map((month, idx) => {
            const expanded = expandedMonth === month.monthKey;
            const isCurrent = month.monthKey === currentMonthKey;
            const label = `${formatMonthTitle(month.monthKey)}${isCurrent ? '（本月）' : ''}`;
            return (
              <View key={month.monthKey}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${label}，预计结余 ${maskSensitiveAmount(
                    formatCentsToYuan(month.netCents),
                    amountsHidden
                  )}，${expanded ? '收起' : '展开'}明细`}
                  accessibilityState={{ expanded }}
                  onPress={() => onToggleMonth(month.monthKey)}
                  style={({ pressed }) => [
                    styles.monthRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <View style={styles.flex}>
                    <Text
                      style={{
                        color: theme.colors.text,
                        fontSize: 14,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {label}
                    </Text>
                    <Text
                      style={[
                        styles.tabular,
                        { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                      ]}
                    >
                      收{' '}
                      {maskSensitiveAmount(formatCentsToYuan(month.incomeCents), amountsHidden)} ·
                      支{' '}
                      {maskSensitiveAmount(formatCentsToYuan(month.expenseCents), amountsHidden)} ·
                      累计 {month.cumulativeNetCents < 0 ? '-' : ''}
                      {maskSensitiveAmount(
                        formatCentsToYuan(Math.abs(month.cumulativeNetCents)),
                        amountsHidden
                      )}
                    </Text>
                  </View>
                  <View style={styles.monthRight}>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color:
                            month.netCents >= 0 ? theme.colors.income : theme.colors.expense,
                          fontSize: 14,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {month.netCents >= 0 ? '+' : '-'}
                      {maskSensitiveAmount(
                        formatCentsToYuan(Math.abs(month.netCents)),
                        amountsHidden
                      )}
                    </Text>
                    <AppIcon
                      name={expanded ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={theme.colors.placeholder}
                    />
                  </View>
                </Pressable>
                {expanded ? (
                  <View
                    style={{
                      backgroundColor: theme.colors.surfaceGrouped,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      gap: 6,
                    }}
                  >
                    {month.items.length === 0 ? (
                      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                        本月无预计收支
                      </Text>
                    ) : (
                      month.items.map((item, itemIdx) => (
                        <View
                          key={`${item.planId}_${item.occurredOn}_${itemIdx}`}
                          style={styles.forecastItemRow}
                        >
                          <View style={styles.flex}>
                            <Text
                              numberOfLines={1}
                              style={{
                                color: theme.colors.text,
                                fontSize: 12,
                                fontWeight: theme.fontWeight.semibold,
                              }}
                            >
                              {item.name} · {forecastKindLabel(item.kind)}
                            </Text>
                            <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                              {item.occurredOn.slice(5)} ·{' '}
                              {item.direction === 'income' ? '收入' : '支出'}
                            </Text>
                          </View>
                          <Text
                            style={[
                              styles.tabular,
                              {
                                color:
                                  item.direction === 'income'
                                    ? theme.colors.income
                                    : theme.colors.expense,
                                fontSize: 12,
                                fontWeight: theme.fontWeight.semibold,
                              },
                            ]}
                          >
                            {item.direction === 'income' ? '+' : '-'}
                            {maskSensitiveAmount(
                              formatCentsToYuan(item.amountCents),
                              amountsHidden
                            )}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}
                {idx < report.months.length - 1 ? (
                  <View
                    style={[
                      styles.rowDivider,
                      {
                        backgroundColor: theme.colors.divider,
                        height: theme.borderWidth.hairline,
                      },
                    ]}
                  />
                ) : null}
              </View>
            );
          })}
        </SurfaceCard>
      </View>

      {report.annualFixedExpense.items.length > 0 ? (
        <View>
          <SectionHeader title={`${report.annualFixedExpense.year} 年固定支出构成`} />
          <SurfaceCard>
            {report.annualFixedExpense.items.map((item, idx) => (
              <View key={item.planId}>
                <View style={styles.annualRow}>
                  <View style={styles.flex}>
                    <Text
                      style={{
                        color: theme.colors.text,
                        fontSize: 12,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {item.name}
                    </Text>
                    <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 1 }}>
                      {item.isSubscription
                        ? '订阅'
                        : item.kind === 'mortgage'
                          ? '房贷还款'
                          : '固定支出'}{' '}
                      · {item.occurrences} 次
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: 14,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskSensitiveAmount(formatCentsToYuan(item.totalCents), amountsHidden)}
                  </Text>
                </View>
                {idx < report.annualFixedExpense.items.length - 1 ? (
                  <View
                    style={[
                      styles.rowDivider,
                      {
                        backgroundColor: theme.colors.divider,
                        height: theme.borderWidth.hairline,
                      },
                    ]}
                  />
                ) : null}
              </View>
            ))}
          </SurfaceCard>
        </View>
      ) : null}

      <Text style={{ color: theme.colors.textMuted, fontSize: 12, lineHeight: 17 }}>
        预测口径：仅统计启用中的周期支出、订阅、月薪与房贷计划，已入账的当前周期不重复计算；房贷按分段利率计划推算，实际金额以银行账单为准。
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  metricRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divider: {},
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  monthRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  forecastItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 3,
  },
  annualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowDivider: { marginHorizontal: 14 },
  tabular: { fontVariant: ['tabular-nums'] },
});
