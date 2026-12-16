import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { TransactionRow } from './TransactionRow';
import type { TransactionListInteractions } from './useTransactionListInteractions';
import type { DailyTransactionSection, LedgerPeriodMode, TransactionListItem } from '../types';

export type LedgerFlatRow =
  | {
      kind: 'header';
      key: string;
      occurredOn: string;
      expenseCents: number;
      incomeCents: number;
    }
  | {
      kind: 'item';
      key: string;
      item: TransactionListItem;
      isFirstInDay: boolean;
      isLastInDay: boolean;
    };

export function flattenLedgerSections(sections: readonly DailyTransactionSection[]): LedgerFlatRow[] {
  const rows: LedgerFlatRow[] = [];
  for (const section of sections) {
    rows.push({
      kind: 'header',
      key: `h-${section.occurredOn}`,
      occurredOn: section.occurredOn,
      expenseCents: section.expenseCents,
      incomeCents: section.incomeCents,
    });
    section.items.forEach((item, idx) =>
      rows.push({
        kind: 'item',
        key: item.id,
        item,
        isFirstInDay: idx === 0,
        isLastInDay: idx === section.items.length - 1,
      })
    );
  }
  return rows;
}

export interface LedgerFlatRowItemProps {
  row: LedgerFlatRow;
  periodMode: LedgerPeriodMode;
  balanceDays: ReadonlySet<string>;
  amountsHidden: boolean;
  showRowNote: boolean;
  interactions: TransactionListInteractions;
  isFocused: boolean;
  isDrawerOpen: boolean;
  onToggleDayBalance: (day: string) => void;
}

/** 明细页扁平列表行：日期分组头（含日小计切换）或单笔交易卡片 */
export function LedgerFlatRowItem({
  row,
  periodMode,
  balanceDays,
  amountsHidden,
  showRowNote,
  interactions,
  isFocused,
  isDrawerOpen,
  onToggleDayBalance,
}: LedgerFlatRowItemProps): React.JSX.Element {
  const { theme } = useTheme();

  if (row.kind === 'header') {
    const showBalance = balanceDays.has(row.occurredOn);
    const hasDayTotals = row.expenseCents !== 0 || row.incomeCents > 0;
    const dayBalanceCents = row.incomeCents - row.expenseCents;
    const rawDayBalanceText =
      dayBalanceCents > 0
        ? `+${formatCentsToYuan(dayBalanceCents)}`
        : dayBalanceCents < 0
          ? `-${formatCentsToYuan(-dayBalanceCents)}`
          : formatCentsToYuan(0);
    const displayDayBalance = maskSensitiveAmount(rawDayBalanceText, amountsHidden);
    const displayDayExpense = maskSensitiveAmount(
      formatCentsToYuan(row.expenseCents),
      amountsHidden
    );
    const displayDayIncome = maskSensitiveAmount(
      formatCentsToYuan(row.incomeCents),
      amountsHidden
    );
    return (
      <View style={{ marginTop: theme.spacing.xl, marginBottom: theme.spacing.sm }}>
        <View style={styles.sectionHeader}>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {formatDaySectionTitle(row.occurredOn, undefined, {
              showYear: periodMode === 'all',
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
              onPress={() => onToggleDayBalance(row.occurredOn)}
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
                  {row.expenseCents !== 0 ? (
                    <Text
                      style={[
                        styles.tabular,
                        { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                      ]}
                    >
                      支 {displayDayExpense}
                    </Text>
                  ) : null}
                  {row.incomeCents > 0 ? (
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
      </View>
    );
  }

  return (
    <View
      style={[
        styles.itemShell,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderTopLeftRadius: row.isFirstInDay ? theme.radius.lg : 0,
          borderTopRightRadius: row.isFirstInDay ? theme.radius.lg : 0,
          borderBottomLeftRadius: row.isLastInDay ? theme.radius.lg : 0,
          borderBottomRightRadius: row.isLastInDay ? theme.radius.lg : 0,
        },
      ]}
    >
      <TransactionRow
        item={row.item}
        onPress={interactions.handleInspect}
        onEdit={interactions.handleEdit}
        onCopy={interactions.handleCopy}
        onRefund={interactions.handleRefund}
        onDelete={interactions.handleDelete}
        isSwipeOpen={isFocused && !isDrawerOpen && interactions.openSwipeId === row.item.id}
        onSwipeOpen={interactions.handleSwipeOpen}
        onSwipeClose={interactions.handleSwipeClose}
        pressMenuControls={interactions.pressMenuControls}
        showDivider={!row.isLastInDay}
        showNote={showRowNote}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
  },
  sectionTotals: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 32,
    paddingVertical: 6,
    paddingLeft: 12,
  },
  itemShell: {
    overflow: 'hidden',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
