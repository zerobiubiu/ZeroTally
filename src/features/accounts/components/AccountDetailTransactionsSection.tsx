import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { TransactionRow } from '../../transactions/components/TransactionRow';
import type { TransactionListInteractions } from '../../transactions/components/useTransactionListInteractions';
import { DEFAULT_LEDGER_PAGE_SIZE } from '../../transactions/pagination-rules';
import type { DailyTransactionSection } from '../../transactions/types';
import { accountDetailStyles as styles } from './AccountDetailStyles';

interface AccountDetailTransactionsSectionProps {
  accountId: string;
  transactionCount: number;
  currency?: CurrencyCode;
  sections: readonly DailyTransactionSection[];
  balanceDays: ReadonlySet<string>;
  todayIso: string;
  showYearInSections: boolean;
  amountsHidden: boolean;
  hasMoreTx: boolean;
  loadingMoreTx: boolean;
  interactions: TransactionListInteractions;
  onToggleDayBalance: (day: string) => void;
  showRowNote?: boolean;
}

/**
 * 账户详情页按日分组流水列表与懒加载页脚。
 */
export function AccountDetailTransactionsSection({
  accountId,
  transactionCount,
  currency,
  sections,
  balanceDays,
  todayIso,
  showYearInSections,
  amountsHidden,
  hasMoreTx,
  loadingMoreTx,
  interactions,
  onToggleDayBalance,
  showRowNote = true,
}: AccountDetailTransactionsSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const displayCurrency = normalizeCurrencyCode(currency);
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, displayCurrency), amountsHidden);

  if (transactionCount === 0) {
    return (
      <View style={{ marginTop: theme.spacing.xl }}>
        <EmptyState icon="swap-horizontal-outline" title="暂无流水" />
      </View>
    );
  }

  return (
    <View style={{ marginTop: theme.spacing.lg, gap: theme.spacing.lg }}>
      {sections.map((section) => {
        const showBalance = balanceDays.has(section.occurredOn);
        const hasDayTotals = section.expenseCents !== 0 || section.incomeCents > 0;
        const dayBalanceCents = section.incomeCents - section.expenseCents;
        const rawDayBalanceText =
          dayBalanceCents > 0
            ? `+${formatCentsToYuan(dayBalanceCents, displayCurrency)}`
            : dayBalanceCents < 0
              ? `-${formatCentsToYuan(-dayBalanceCents, displayCurrency)}`
              : formatCentsToYuan(0, displayCurrency);
        const displayDayBalance = maskSensitiveAmount(rawDayBalanceText, amountsHidden);
        const displayDayExpense = maskAmount(section.expenseCents);
        const displayDayIncome = maskAmount(section.incomeCents);

        return (
          <View key={section.occurredOn}>
            <View style={[styles.sectionHeader, { marginBottom: theme.spacing.sm }]}>
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {formatDaySectionTitle(section.occurredOn, todayIso, {
                  showYear: showYearInSections,
                })}
              </Text>
              {hasDayTotals ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.sectionTotals,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    showBalance
                      ? `当日结余 ${displayDayBalance}，点按切换为收支显示`
                      : '当日收支小计，点按切换为结余显示'
                  }
                  hitSlop={10}
                  onPress={() => onToggleDayBalance(section.occurredOn)}
                >
                  {showBalance ? (
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color:
                            dayBalanceCents > 0
                              ? theme.colors.income
                              : dayBalanceCents < 0
                                ? theme.colors.expense
                                : theme.colors.textMuted,
                          fontSize: theme.fontSize.xs,
                        },
                      ]}
                    >
                      结余 {displayDayBalance}
                    </Text>
                  ) : (
                    <>
                      {section.expenseCents !== 0 ? (
                        <Text
                          style={[
                            styles.tabular,
                            { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                          ]}
                        >
                          支 {displayDayExpense}
                        </Text>
                      ) : null}
                      {section.incomeCents > 0 ? (
                        <Text
                          style={[
                            styles.tabular,
                            { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                          ]}
                        >
                          收 {displayDayIncome}
                        </Text>
                      ) : null}
                    </>
                  )}
                </Pressable>
              ) : null}
            </View>

            <View
              style={[
                styles.listCard,
                theme.elevation.card,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: theme.radius.lg,
                },
              ]}
            >
              {section.items.map((item, idx) => (
                <TransactionRow
                  key={item.id}
                  item={item}
                  perspectiveAccountId={accountId}
                  onPress={interactions.handleInspect}
                  onEdit={interactions.handleEdit}
                  onCopy={interactions.handleCopy}
                  onRefund={interactions.handleRefund}
                  onDelete={interactions.handleDelete}
                  isSwipeOpen={interactions.openSwipeId === item.id}
                  onSwipeOpen={interactions.handleSwipeOpen}
                  onSwipeClose={interactions.handleSwipeClose}
                  pressMenuControls={interactions.pressMenuControls}
                  showDivider={idx < section.items.length - 1}
                  showNote={showRowNote}
                />
              ))}
            </View>
          </View>
        );
      })}

      {loadingMoreTx ? (
        <View style={styles.lazyFooter}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      ) : !hasMoreTx && transactionCount >= DEFAULT_LEDGER_PAGE_SIZE ? (
        <Text style={[styles.lazyEndText, { color: theme.colors.placeholder }]}>
          已加载全部历史流水
        </Text>
      ) : null}
    </View>
  );
}
