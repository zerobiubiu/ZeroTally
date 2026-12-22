/**
 * 账目详情顶部头部与金额主视觉区：
 * - 头部含类型/分类图标徽章、主标题、类型标签、退款进度标注及关闭按钮
 * - 金额主视觉常驻拖拽热区，支持隐私金额遮罩与退款汇总胶囊
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { formatAdjustmentKindLabel } from '../rules';
import type { TransactionListItem, TransactionType } from '../types';
import { formatLedgerAmount } from './transaction-row-presentation';

const TYPE_BADGE_LABEL: Record<TransactionType, string> = {
  expense: '支出',
  income: '收入',
  transfer: '转账',
  refund: '退款',
  repayment: '还款',
  adjustment: '调账',
};

export interface TransactionDetailHeaderProps {
  item: TransactionListItem;
  amountsHidden: boolean;
  onPressClose: () => void;
}

export function TransactionDetailHeader({
  item,
  amountsHidden,
  onPressClose,
}: TransactionDetailHeaderProps): React.JSX.Element {
  const { theme } = useTheme();

  const isTransfer = item.type === 'transfer';
  const isRefund = item.type === 'refund';
  const isRepayment = item.type === 'repayment';
  const isAdjustment = item.type === 'adjustment';
  const isExpense = item.type === 'expense';
  const hasRefund = isExpense && item.refundedCents > 0;
  const remainingRefundableCents = isExpense
    ? Math.max(0, item.amountCents - item.refundedCents)
    : 0;
  const overRefundedCents = isExpense ? Math.max(0, item.refundedCents - item.amountCents) : 0;

  const categoryTitle = item.categoryParentName
    ? `${item.categoryParentName} · ${item.categoryName ?? ''}`
    : (item.categoryName ?? '未分类');

  const headerTitle = isTransfer
    ? `${item.accountName} → ${item.toAccountName ?? '未知账户'}`
    : isRepayment
      ? `还款 · ${item.accountName}`
      : isRefund
        ? `退款 · ${item.categoryName ?? '支出'}`
        : isAdjustment
          ? `${formatAdjustmentKindLabel(item.adjustmentKind)} · ${item.accountName}`
          : item.feeOfId
            ? '还款手续费'
            : categoryTitle;

  let amountColor = theme.colors.expense;
  let badgeBg = theme.colors.expenseSubtle;
  let badgeFg = theme.colors.expenseTextOnSubtle;
  // 分类图标恒线框：存量全彩 brand: 仅在渲染时映射，不改数据
  let iconName = toCategoryLineIcon(item.categoryIcon ?? 'pricetag-outline');

  if (item.type === 'income') {
    amountColor = theme.colors.income;
    badgeBg = theme.colors.incomeSubtle;
    badgeFg = theme.colors.incomeTextOnSubtle;
  } else if (isRefund) {
    amountColor = item.offsetRefunds ? theme.colors.textSecondary : theme.colors.income;
    badgeBg = theme.colors.warningSubtle;
    badgeFg = theme.colors.warningTextOnSubtle;
    iconName = 'return-down-back-outline';
  } else if (isRepayment) {
    amountColor = theme.colors.transfer;
    badgeBg = theme.colors.actionSubtle;
    badgeFg = theme.colors.actionTextOnSubtle;
    iconName = 'cash-outline';
  } else if (isAdjustment) {
    amountColor = (item.adjustmentDeltaCents ?? 0) > 0 ? theme.colors.income : theme.colors.expense;
    badgeBg = theme.colors.transferSubtle;
    badgeFg = theme.colors.transferTextOnSubtle;
    iconName =
      item.adjustmentKind === 'interest'
        ? 'trending-up-outline'
        : item.adjustmentKind === 'opening'
          ? 'flag-outline'
          : 'options-outline';
  } else if (isTransfer) {
    amountColor = theme.colors.transfer;
    badgeBg = theme.colors.transferSubtle;
    badgeFg = theme.colors.transferTextOnSubtle;
    iconName = 'swap-horizontal-outline';
  }

  const currency = normalizeCurrencyCode(item.accountCurrency ?? item.currency);
  const amountText = formatLedgerAmount(item);
  const amount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, currency), amountsHidden);

  return (
    <View>
      {/* 头部：图标 + 分类/方向 + 类型标签 + 关闭 */}
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.md,
            borderBottomColor: theme.colors.border,
            borderBottomWidth: theme.borderWidth.hairline,
          },
        ]}
      >
        <View style={styles.headerLeft}>
          <View
            style={[
              styles.iconBadge,
              { backgroundColor: badgeBg, borderRadius: theme.radius.full },
            ]}
          >
            <AppIcon name={iconName} size={20} color={badgeFg} />
          </View>
          <View style={styles.headerTitleWrap}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {headerTitle}
            </Text>
            <View style={styles.headerSubRow}>
              <View
                style={[
                  styles.typeTag,
                  { backgroundColor: badgeBg, borderRadius: theme.radius.sm },
                ]}
              >
                <Text
                  style={{
                    color: badgeFg,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {isRefund && item.offsetRefunds ? '退款 · 冲减原支出' : TYPE_BADGE_LABEL[item.type]}
                </Text>
              </View>
              {hasRefund ? (
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.warningTextOnSubtle,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                      marginLeft: theme.spacing.sm,
                    },
                  ]}
                >
                  {overRefundedCents > 0
                    ? '已退款'
                    : remainingRefundableCents === 0
                      ? '已全额退款'
                      : '部分已退'}
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          onPress={onPressClose}
          hitSlop={10}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="close" size={22} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      {/* 金额主视觉常驻顶部拖拽热区，既稳定层级又提供宽大上下拖拽手感 */}
      <View
        style={[
          styles.amountHero,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.md,
            paddingBottom: theme.spacing.sm,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.tabular,
            {
              color: amountColor,
              fontSize: theme.fontSize.hero,
              fontWeight: theme.fontWeight.semibold,
            },
          ]}
        >
          {maskSensitiveAmount(amountText, amountsHidden)}
        </Text>

        {hasRefund ? (
          <View
            style={[
              styles.refundSummaryPill,
              {
                backgroundColor: theme.colors.warningSubtle,
                borderRadius: theme.radius.full,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.warningTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {item.offsetRefunds
                ? `原额 ${amount(item.amountCents)} · 已退 ${amount(item.refundedCents)}`
                : overRefundedCents > 0
                  ? `已退 ${amount(item.refundedCents)} · 多退 ${amount(overRefundedCents)}`
                  : `已退 ${amount(item.refundedCents)} · 实付 ${amount(remainingRefundableCents)}`}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  typeTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountHero: {
    alignItems: 'center',
  },
  refundSummaryPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
