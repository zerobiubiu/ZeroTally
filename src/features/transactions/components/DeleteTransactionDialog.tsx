/**
 * 约束简报（Workflow B）：
 * - 信息层级：主（删除标题 + 右侧玫红「删除」主按钮）、次（待删账目预览摘要卡：分类/转账方向、带符号金额、账户与日期）、弱（关联退款连带提示与左侧「取消」）
 * - 复用范围：统一服务于明细左滑删除、账户详情左滑删除、详情浮窗删除与编辑页顶部删除
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatDaySectionTitle } from '../../../shared/date/date';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { formatCentsToYuan, formatTransactionAmount } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useTheme } from '../../../theme/theme-context';
import { formatAdjustmentKindLabel } from '../rules';
import type { TransactionListItem } from '../types';

export interface DeleteTransactionDialogProps {
  item: TransactionListItem | null;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteTransactionDialog({
  item,
  loading = false,
  error = null,
  onCancel,
  onConfirm,
}: DeleteTransactionDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  if (!item) {
    return null;
  }

  const isTransfer = item.type === 'transfer';
  const isRefund = item.type === 'refund';
  const isRepayment = item.type === 'repayment';
  const isAdjustment = item.type === 'adjustment';
  const hasLinkedRefunds = item.type === 'expense' && item.refundedCents > 0;
  const currency = normalizeCurrencyCode(item.accountCurrency ?? item.currency);
  const toCurrency = normalizeCurrencyCode(item.toAccountCurrency ?? currency);

  const categoryTitle = item.categoryParentName
    ? `${item.categoryParentName} · ${item.categoryName ?? ''}`
    : (item.categoryName ?? '未分类');

  const itemTitle = isTransfer
    ? `${item.accountName} → ${item.toAccountName ?? '未知账户'}`
    : isRepayment
      ? `还款 · ${item.accountName}`
      : isRefund
        ? `退款 · ${item.categoryName ?? '支出'}`
        : isAdjustment
          ? `${formatAdjustmentKindLabel(item.adjustmentKind)} · ${item.accountName}`
          : categoryTitle;

  const amountColor = isAdjustment
    ? (item.adjustmentDeltaCents ?? 0) > 0
      ? theme.colors.income
      : theme.colors.expense
    : item.type === 'expense'
      ? theme.colors.expense
      : item.type === 'income' || item.type === 'refund'
        ? theme.colors.income
        : theme.colors.transfer;

  const iconBg = isTransfer || isAdjustment
    ? theme.colors.transferSubtle
    : isRepayment
      ? theme.colors.actionSubtle
      : isRefund
        ? theme.colors.warningSubtle
        : item.type === 'income'
          ? theme.colors.incomeSubtle
          : theme.colors.expenseSubtle;

  const iconColor = isTransfer || isAdjustment
    ? theme.colors.transferTextOnSubtle
    : isRepayment
      ? theme.colors.actionTextOnSubtle
      : isRefund
        ? theme.colors.warningTextOnSubtle
        : item.type === 'income'
          ? theme.colors.incomeTextOnSubtle
          : theme.colors.expenseTextOnSubtle;

  const iconName = isTransfer
    ? 'swap-horizontal-outline'
    : isRepayment
      ? 'cash-outline'
      : isRefund
        ? 'return-down-back-outline'
        : isAdjustment
          ? item.adjustmentKind === 'interest'
            ? 'trending-up-outline'
            : item.adjustmentKind === 'opening'
              ? 'flag-outline'
              : 'options-outline'
          : toCategoryLineIcon(item.categoryIcon ?? 'ellipsis-horizontal-outline');

  const subtitleParts = [formatDaySectionTitle(item.occurredOn)];
  if (isRepayment) {
    subtitleParts.push(
      item.toAccountName ? `${item.toAccountName} 转入` : '无账户支出还款'
    );
    if (item.toAccountId && toCurrency !== currency && item.toAmountMinor != null) {
      subtitleParts.push(`付款账户扣款 ${formatCentsToYuan(item.toAmountMinor, toCurrency)}`);
    }
  } else if (isAdjustment) {
    if (item.balanceBeforeCents !== null && item.balanceAfterCents !== null) {
      subtitleParts.push(
        `${maskSensitiveAmount(formatCentsToYuan(item.balanceBeforeCents, currency), amountsHidden)} → ${maskSensitiveAmount(formatCentsToYuan(item.balanceAfterCents, currency), amountsHidden)}`
      );
    }
  } else if (isTransfer) {
    if (toCurrency !== currency && item.toAmountMinor != null) {
      subtitleParts.push(`转入 ${formatCentsToYuan(item.toAmountMinor, toCurrency)}`);
    }
  } else {
    subtitleParts.push(item.accountName);
  }
  if (item.note) {
    subtitleParts.push(item.note);
  }

  const message = isRefund
    ? '删除后将从入账账户扣回对应金额，无法撤销。'
    : isRepayment
      ? item.toAccountName
        ? `删除后将恢复信用账户欠款并退回「${item.toAccountName}」转出金额，无法撤销。`
        : '删除后将恢复该信用账户对应欠款，无法撤销。'
      : isAdjustment
        ? item.adjustmentKind === 'interest'
          ? '删除后将回滚该笔利息入账的账户余额变动（计息起点如需调整请在编辑账户中修改），无法撤销。'
          : item.adjustmentKind === 'opening'
            ? '删除后将从该账户余额中扣除这笔期初余额，无法撤销。'
            : '删除后将自动回滚该次平账的账户余额变动，无法撤销。'
        : '删除后将自动回滚关联账户余额，无法撤销。';

  return (
    <ConfirmDialog
      visible
      title={
        isRefund
          ? '删除退款记录'
          : isRepayment
            ? '删除还款记录'
            : isAdjustment
              ? `删除${formatAdjustmentKindLabel(item.adjustmentKind)}记录`
              : '删除账目记录'
      }
      message={message}
      icon="trash-outline"
      tone="destructive"
      confirmLabel="删除这 1 笔"
      cancelLabel="取消"
      loading={loading}
      error={error}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <View
        style={[
          styles.previewCard,
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            borderWidth: theme.borderWidth.hairline,
            borderRadius: theme.radius.md,
            padding: theme.spacing.md,
          },
        ]}
      >
        <View
          style={[
            styles.iconCircle,
            { backgroundColor: iconBg, borderRadius: theme.radius.full },
          ]}
        >
          <AppIcon name={iconName} size={18} color={iconColor} />
        </View>

        <View style={styles.previewInfo}>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {itemTitle}
          </Text>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 2,
            }}
          >
            {subtitleParts.join(' · ')}
          </Text>
        </View>

        <Text
          numberOfLines={1}
          style={[
            styles.tabular,
            {
              color: amountColor,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            },
          ]}
        >
          {maskSensitiveAmount(
            formatTransactionAmount(
              item.type,
              item.amountCents,
              item.adjustmentDeltaCents,
              currency
            ),
            amountsHidden
          )}
        </Text>
      </View>

      {hasLinkedRefunds ? (
        <View
          style={[
            styles.refundWarning,
            {
              backgroundColor: theme.colors.warningSubtle,
              borderLeftColor: theme.colors.warning,
              borderRadius: theme.radius.sm,
              marginTop: theme.spacing.sm,
              paddingHorizontal: theme.spacing.sm,
              paddingVertical: theme.spacing.xs,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={15}
            color={theme.colors.warningTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.warningTextOnSubtle,
              fontSize: theme.fontSize.xs,
              lineHeight: 17,
              marginLeft: theme.spacing.xs,
              flex: 1,
            }}
          >
            已关联退款 {maskSensitiveAmount(formatCentsToYuan(item.refundedCents, currency), amountsHidden)}，将一并删除并回滚全部相关账户余额
          </Text>
        </View>
      ) : null}
    </ConfirmDialog>
  );
}

const styles = StyleSheet.create({
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewInfo: {
    flex: 1,
    minWidth: 0,
  },
  refundWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderLeftWidth: 3,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
