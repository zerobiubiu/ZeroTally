import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan, formatTransactionAmount } from '../../../shared/money/money';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import type { AppTheme } from '../../../theme/tokens';
import { maskSensitiveAmount } from '../../security/rules';
import {
  formatAdjustmentKindLabel,
  formatCompactYuan,
  formatLocalTimeOrBackdate,
  ledgerNativeAmountCents,
} from '../rules';
import type { TransactionListItem } from '../types';

export interface TransactionRowPresentation {
  title: string;
  leftSlot: string;
  leftSlotTone: 'time' | 'partial' | 'muted' | 'accent';
  leftSlotColor: string;
  leftSlotWeight: AppTheme['fontWeight']['regular'] | AppTheme['fontWeight']['semibold'];
  amountColor: string;
  displayAmountText: string;
  badgeBg: string;
  badgeIconColor: string;
  iconName: string;
  accountLine: string;
  isFullyRefunded: boolean;
  accessibilityLabel: string;
}

/** 按交易原币显示金额（冲减模式下原单显示净额，信用账期按实际扣款和到账核对）。 */
export function formatLedgerAmount(item: TransactionListItem, showOriginalAmount = false): string {
  const currency = normalizeCurrencyCode(item.accountCurrency ?? item.currency);
  if (item.offsetRefunds && !showOriginalAmount) {
    if (item.type === 'refund') return formatCentsToYuan(item.amountCents, currency);
    if (item.type === 'expense') {
      const expense = ledgerNativeAmountCents(item);
      return expense < 0
        ? `多退 ${formatCentsToYuan(-expense, currency)}`
        : formatCentsToYuan(-expense, currency);
    }
  }
  return formatTransactionAmount(item.type, item.amountCents, item.adjustmentDeltaCents, currency);
}

export function buildTransactionRowPresentation(
  item: TransactionListItem,
  theme: AppTheme,
  amountsHidden: boolean,
  perspectiveAccountId?: string,
  options?: { showNote?: boolean; showOriginalAmount?: boolean }
): TransactionRowPresentation {
  const showNote = options?.showNote !== false;
  const offset = item.offsetRefunds && !options?.showOriginalAmount;
  const isTransfer = item.type === 'transfer';
  const isRefund = item.type === 'refund';
  const isRepayment = item.type === 'repayment';
  const isAdjustment = item.type === 'adjustment';
  const currency = normalizeCurrencyCode(item.accountCurrency ?? item.currency);
  const toCurrency = normalizeCurrencyCode(item.toAccountCurrency ?? currency);
  const hasRefund = item.type === 'expense' && item.refundedCents > 0;
  const isFullyRefunded = hasRefund && item.refundedCents >= item.amountCents;
  const isOverRefunded = hasRefund && item.refundedCents > item.amountCents;

  const categoryTitle = item.categoryParentName
    ? `${item.categoryParentName} · ${item.categoryName ?? ''}`
    : (item.categoryName ?? '未分类');

  const title = isTransfer
    ? '账户转账'
    : isRepayment
      ? `还款 · ${item.accountName}`
      : isRefund
        ? `退款 · ${item.categoryName ?? '支出'}`
        : isAdjustment
          ? formatAdjustmentKindLabel(item.adjustmentKind)
          : item.feeOfId
            ? '还款手续费'
            : categoryTitle;

  let leftSlot = '';
  let leftSlotTone: 'time' | 'partial' | 'muted' | 'accent' = 'time';
  if (hasRefund) {
    const refunded = maskSensitiveAmount(
      formatCompactYuan(item.refundedCents, currency),
      amountsHidden
    );
    if (offset) {
      const original = maskSensitiveAmount(
        formatCompactYuan(item.amountCents, currency),
        amountsHidden
      );
      leftSlot = item.refundedCents === item.amountCents
        ? `已全额退款 · 原额${original}`
        : `原额${original} · 已退${refunded}`;
      leftSlotTone = isOverRefunded ? 'accent' : isFullyRefunded ? 'muted' : 'partial';
    } else if (isFullyRefunded) {
      if (isOverRefunded) {
        leftSlot = `已退${refunded} · 多退${maskSensitiveAmount(
          formatCompactYuan(item.refundedCents - item.amountCents, currency),
          amountsHidden,
        )}`;
        leftSlotTone = 'accent';
      } else {
        leftSlot = '已全额退款';
        leftSlotTone = 'muted';
      }
    } else {
      const net = maskSensitiveAmount(
        formatCompactYuan(item.amountCents - item.refundedCents, currency),
        amountsHidden
      );
      leftSlot = `已退${refunded} · 实付${net}`;
      leftSlotTone = 'partial';
    }
  } else if (isRefund) {
    const parentIso = item.refundOfOccurredOn ?? '';
    const month = Number(parentIso.slice(5, 7));
    const day = parentIso.slice(8, 10);
    const label = offset ? '冲减原支出' : '原支出';
    leftSlot = month > 0 && day ? `${label} ${month}月${day}日` : label;
    leftSlotTone = 'muted';
  } else {
    const timeLabel = formatLocalTimeOrBackdate(item.occurredOn, item.createdAt);
    const noteSummary = item.note.trim();
    leftSlot =
      showNote && noteSummary.length > 0 ? `${timeLabel} · ${noteSummary}` : timeLabel;
    leftSlotTone = 'time';
  }

  let amountColor = theme.colors.expense;
  let amountText = formatLedgerAmount(item, options?.showOriginalAmount);
  let badgeBg = theme.colors.expenseSubtle;
  let badgeIconColor = theme.colors.expenseTextOnSubtle;
  let iconName = toCategoryLineIcon(item.categoryIcon ?? 'pricetag-outline');

  if (item.type === 'income') {
    amountColor = theme.colors.income;
    badgeBg = theme.colors.incomeSubtle;
    badgeIconColor = theme.colors.incomeTextOnSubtle;
  } else if (isRefund) {
    amountColor = offset ? theme.colors.textSecondary : theme.colors.income;
    badgeBg = theme.colors.warningSubtle;
    badgeIconColor = theme.colors.warningTextOnSubtle;
    iconName = 'return-down-back-outline';
  } else if (isRepayment) {
    amountColor = theme.colors.text;
    badgeBg = theme.colors.actionSubtle;
    badgeIconColor = theme.colors.actionTextOnSubtle;
    iconName = 'cash-outline';
    if (perspectiveAccountId) {
      const isOutgoingFromAsset = item.toAccountId === perspectiveAccountId;
      const displayCurrency = isOutgoingFromAsset ? toCurrency : currency;
      const displayCents = isOutgoingFromAsset
        ? (item.toAmountMinor ?? item.amountCents)
        : item.amountCents;
      amountText = formatTransactionAmount(
        isOutgoingFromAsset ? 'expense' : 'income',
        displayCents,
        undefined,
        displayCurrency
      );
      amountColor = theme.colors.text;
    }
  } else if (isAdjustment) {
    amountColor =
      (item.adjustmentDeltaCents ?? 0) > 0 ? theme.colors.income : theme.colors.expense;
    badgeBg = theme.colors.transferSubtle;
    badgeIconColor = theme.colors.transferTextOnSubtle;
    iconName =
      item.adjustmentKind === 'interest'
        ? 'trending-up-outline'
        : item.adjustmentKind === 'opening'
          ? 'flag-outline'
          : 'options-outline';
  } else if (isTransfer) {
    amountColor = theme.colors.text;
    badgeBg = theme.colors.transferSubtle;
    badgeIconColor = theme.colors.transferTextOnSubtle;
    iconName = 'swap-horizontal-outline';
    if (perspectiveAccountId) {
      const isOutgoing = item.accountId === perspectiveAccountId;
      amountText = formatTransactionAmount(
        isOutgoing ? 'expense' : 'income',
        isOutgoing ? item.amountCents : (item.toAmountMinor ?? item.amountCents),
        undefined,
        isOutgoing ? currency : toCurrency
      );
    }
  }

  if (isFullyRefunded) {
    badgeBg = theme.colors.chipInactive;
    badgeIconColor = theme.colors.textMuted;
  }

  let accountLine: string;
  if (isTransfer) {
    accountLine = `${item.accountName} → ${item.toAccountName ?? '未知账户'}`;
  } else if (isRepayment) {
    accountLine = item.toAccountName
      ? `${item.toAccountName} → ${item.accountName}`
      : item.accountName;
  } else {
    accountLine = item.accountName;
  }

  const displayAmountText = maskSensitiveAmount(amountText, amountsHidden);
  const noteIncludedInLeftSlot =
    leftSlotTone === 'time' && showNote && item.note.trim().length > 0;
  const accessibilityLabel = [
    title,
    leftSlot,
    displayAmountText,
    accountLine,
    item.note && !noteIncludedInLeftSlot ? `备注 ${item.note}` : null,
  ]
    .filter(Boolean)
    .join('，');

  const leftSlotColor =
    leftSlotTone === 'accent'
      ? theme.colors.action
      : leftSlotTone === 'partial'
        ? theme.colors.text
        : leftSlotTone === 'time' && noteIncludedInLeftSlot
          ? theme.colors.textMuted
          : theme.colors.textSecondary;
  const leftSlotWeight =
    leftSlotTone === 'time' ? theme.fontWeight.regular : theme.fontWeight.semibold;

  return {
    title,
    leftSlot,
    leftSlotTone,
    leftSlotColor,
    leftSlotWeight,
    amountColor,
    displayAmountText,
    badgeBg,
    badgeIconColor,
    iconName,
    accountLine,
    isFullyRefunded,
    accessibilityLabel,
  };
}
