import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { TransactionRow } from './TransactionRow';
import type { TransactionPressMenuControls } from './useTransactionListInteractions';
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
  /** 由列表页按当前日提前算好，避免任一日切换时新建 Set 导致全部行重渲染 */
  showBalance: boolean;
  amountsHidden: boolean;
  showRowNote: boolean;
  /** 由列表页结合焦点/抽屉/当前左滑项提前算好 */
  isSwipeOpen: boolean;
  pressMenuControls: TransactionPressMenuControls;
  onToggleDayBalance: (day: string) => void;
  onPress: (item: TransactionListItem) => void;
  onEdit: (item: TransactionListItem) => void;
  onCopy: (item: TransactionListItem) => void;
  onRefund: (item: TransactionListItem) => void;
  onDelete: (item: TransactionListItem) => void;
  onSwipeOpen: (id: string) => void;
  onSwipeClose: (id: string) => void;
}

/** 明细页扁平列表行：日期分组头（含日小计切换）或单笔交易卡片 */
function LedgerFlatRowItemImpl({
  row,
  periodMode,
  showBalance,
  amountsHidden,
  showRowNote,
  isSwipeOpen,
  pressMenuControls,
  onToggleDayBalance,
  onPress,
  onEdit,
  onCopy,
  onRefund,
  onDelete,
  onSwipeOpen,
  onSwipeClose,
}: LedgerFlatRowItemProps): React.JSX.Element {
  const { theme } = useTheme();

  if (row.kind === 'header') {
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
        onPress={onPress}
        onEdit={onEdit}
        onCopy={onCopy}
        onRefund={onRefund}
        onDelete={onDelete}
        isSwipeOpen={isSwipeOpen}
        onSwipeOpen={onSwipeOpen}
        onSwipeClose={onSwipeClose}
        pressMenuControls={pressMenuControls}
        showDivider={!row.isLastInDay}
        showNote={showRowNote}
      />
    </View>
  );
}

/**
 * 分页追加或刷新时 `flattenLedgerSections` 会重建行包装对象，但同一笔交易的 `row.item` 引用保持不变；
 * 按语义字段比较可避免浅比较因包装对象身份变化而让可见行全部重渲染，同时保证日小计结余、首尾圆角等真实变化及时更新。
 */
function areLedgerFlatRowItemPropsEqual(
  previous: LedgerFlatRowItemProps,
  next: LedgerFlatRowItemProps
): boolean {
  if (
    previous.periodMode !== next.periodMode ||
    previous.showBalance !== next.showBalance ||
    previous.amountsHidden !== next.amountsHidden ||
    previous.showRowNote !== next.showRowNote ||
    previous.isSwipeOpen !== next.isSwipeOpen ||
    previous.pressMenuControls !== next.pressMenuControls ||
    previous.onToggleDayBalance !== next.onToggleDayBalance ||
    previous.onPress !== next.onPress ||
    previous.onEdit !== next.onEdit ||
    previous.onCopy !== next.onCopy ||
    previous.onRefund !== next.onRefund ||
    previous.onDelete !== next.onDelete ||
    previous.onSwipeOpen !== next.onSwipeOpen ||
    previous.onSwipeClose !== next.onSwipeClose
  ) {
    return false;
  }

  const previousRow = previous.row;
  const nextRow = next.row;
  if (previousRow.kind !== nextRow.kind || previousRow.key !== nextRow.key) {
    return false;
  }
  if (previousRow.kind === 'header') {
    return (
      nextRow.kind === 'header' &&
      previousRow.occurredOn === nextRow.occurredOn &&
      previousRow.expenseCents === nextRow.expenseCents &&
      previousRow.incomeCents === nextRow.incomeCents
    );
  }
  return (
    nextRow.kind === 'item' &&
    previousRow.item === nextRow.item &&
    previousRow.isFirstInDay === nextRow.isFirstInDay &&
    previousRow.isLastInDay === nextRow.isLastInDay
  );
}

export const LedgerFlatRowItem = React.memo(
  LedgerFlatRowItemImpl,
  areLedgerFlatRowItemPropsEqual
);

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
