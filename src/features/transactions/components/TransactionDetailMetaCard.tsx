/**
 * 账目详情结构化字段卡片：
 * - 按交易类型（转账、还款、调账、支出/收入/退款）呈现账户、分类、归属账期、手续费、日期、备注与记录时间
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { TransactionListItem } from '../types';

function formatLocalTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 16).replace('T', ' ');
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

export interface TransactionDetailMetaCardProps {
  item: TransactionListItem;
  repaymentFeeCents: number;
  amountsHidden: boolean;
}

export function TransactionDetailMetaCard({
  item,
  repaymentFeeCents,
  amountsHidden,
}: TransactionDetailMetaCardProps): React.JSX.Element {
  const { theme } = useTheme();

  const isTransfer = item.type === 'transfer';
  const isRefund = item.type === 'refund';
  const isRepayment = item.type === 'repayment';
  const isAdjustment = item.type === 'adjustment';
  const categoryTitle = item.categoryParentName
    ? `${item.categoryParentName} · ${item.categoryName ?? ''}`
    : (item.categoryName ?? '未分类');

  return (
    <View
      style={[
        styles.metaCard,
        {
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.spacing.md,
        },
      ]}
    >
      {isTransfer ? (
        <>
          <MetaRow label="转出账户" value={item.accountName} showDivider />
          <MetaRow label="转入账户" value={item.toAccountName ?? '未知账户'} showDivider />
          {item.counterparty ? (
            <MetaRow label="往来对方" value={item.counterparty} showDivider />
          ) : null}
        </>
      ) : isRepayment ? (
        <>
          <MetaRow label="信用账户" value={item.accountName} showDivider />
          <MetaRow
            label="付款来源"
            value={
              item.toAccountName
                ? `${item.toAccountName}（付款账户转入）`
                : '无账户支出（直接还款）'
            }
            mutedValue={!item.toAccountName}
            showDivider
          />
          {item.cycleStatementDate ? (
            <MetaRow label="归属账期" value={`${item.cycleStatementDate} 出账`} showDivider />
          ) : null}
          {repaymentFeeCents > 0 ? (
            <MetaRow
              label="还款手续费"
              value={maskSensitiveAmount(formatCentsToYuan(repaymentFeeCents), amountsHidden)}
              tabular
              showDivider
            />
          ) : null}
        </>
      ) : isAdjustment ? (
        <>
          <MetaRow label="变动账户" value={item.accountName} showDivider />
          <MetaRow
            label="调账类型"
            value={
              item.adjustmentKind === 'interest'
                ? '利息入账'
                : item.adjustmentKind === 'opening'
                  ? '建户期初余额'
                  : '余额平账'
            }
            showDivider
          />
          {item.balanceBeforeCents !== null ? (
            <MetaRow
              label="调整前余额"
              value={maskSensitiveAmount(formatCentsToYuan(item.balanceBeforeCents), amountsHidden)}
              tabular
              showDivider
            />
          ) : null}
          {item.balanceAfterCents !== null ? (
            <MetaRow
              label="调整后余额"
              value={maskSensitiveAmount(formatCentsToYuan(item.balanceAfterCents), amountsHidden)}
              tabular
              showDivider
            />
          ) : null}
          <MetaRow label="统计口径" value="仅变动余额，不计入月度收支" mutedValue showDivider />
        </>
      ) : (
        <>
          <MetaRow
            label={
              isRefund ? '退款账户' : item.type === 'income' ? '收款账户' : '付款账户'
            }
            value={item.accountName}
            showDivider
          />
          <MetaRow label="分类" value={categoryTitle} showDivider />
        </>
      )}
      <MetaRow label="日期" value={formatDaySectionTitle(item.occurredOn)} showDivider />
      <MetaRow label="备注" value={item.note || '无'} mutedValue={!item.note} showDivider />
      <MetaRow
        label="记录时间"
        value={formatLocalTimestamp(item.createdAt)}
        tabular
        showDivider={false}
      />
    </View>
  );
}

interface MetaRowProps {
  label: string;
  value: string;
  mutedValue?: boolean;
  tabular?: boolean;
  showDivider: boolean;
}

function MetaRow({
  label,
  value,
  mutedValue = false,
  tabular = false,
  showDivider,
}: MetaRowProps): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.metaRow,
        {
          borderBottomColor: theme.colors.border,
          borderBottomWidth: showDivider ? theme.borderWidth.hairline : 0,
        },
      ]}
    >
      <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>{label}</Text>
      <Text
        numberOfLines={3}
        style={[
          styles.metaValue,
          tabular && styles.tabular,
          {
            color: mutedValue ? theme.colors.textMuted : theme.colors.text,
            fontSize: theme.fontSize.sm,
            fontWeight: mutedValue ? theme.fontWeight.regular : theme.fontWeight.semibold,
          },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  metaCard: {},
  metaRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 16,
  },
  metaValue: {
    flex: 1,
    textAlign: 'right',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
