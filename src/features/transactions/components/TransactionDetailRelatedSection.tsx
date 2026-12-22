/**
 * 账目详情关联扩展区块：
 * - 支出单行轻量报销追踪入口（启用报销追踪时展示）
 * - 原支出维度下的关联退款明细列表
 * - 退款维度下的原支出跳转卡片
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { ReimbursementRecord } from '../../reimbursement/types';
import { maskSensitiveAmount } from '../../security/rules';
import type { TransactionListItem } from '../types';
import { formatLedgerAmount } from './transaction-row-presentation';

export interface TransactionDetailRelatedSectionProps {
  item: TransactionListItem;
  amountsHidden: boolean;
  reimbursementEnabled: boolean;
  reimbursementRecord: ReimbursementRecord | null;
  onToggleReimbursement: () => void;
  refunds: readonly TransactionListItem[];
  originalTx: TransactionListItem | null;
  onSelectItem: (next: TransactionListItem) => void;
}

export function TransactionDetailRelatedSection({
  item,
  amountsHidden,
  reimbursementEnabled,
  reimbursementRecord,
  onToggleReimbursement,
  refunds,
  originalTx,
  onSelectItem,
}: TransactionDetailRelatedSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const isExpense = item.type === 'expense';
  const isRefund = item.type === 'refund';
  const currency = normalizeCurrencyCode(item.accountCurrency ?? item.currency);

  return (
    <>
      {/* 设置中开启「报销追踪」后，为支出详情补充单行轻量报销标记入口 */}
      {isExpense && reimbursementEnabled ? (
        <View
          style={[
            styles.reimbBar,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.md,
              marginTop: theme.spacing.md,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {reimbursementRecord?.status === 'reimbursed'
                ? `已报销 ${maskSensitiveAmount(formatCentsToYuan(reimbursementRecord.settledCents, currency), amountsHidden)}`
                : reimbursementRecord?.status === 'pending'
                  ? '待报销'
                  : '报销追踪'}
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 1 }}>
              {reimbursementRecord?.status === 'reimbursed'
                ? `已于 ${reimbursementRecord.settledOn ?? '-'} 完成核销`
                : reimbursementRecord?.status === 'pending'
                  ? '可在设置「报销追踪」中一键核销入账'
                  : '标记后纳入待报销清单跟踪'}
            </Text>
          </View>

          {reimbursementRecord?.status !== 'reimbursed' ? (
            <Pressable
              accessibilityRole="button"
              onPress={onToggleReimbursement}
              style={({ pressed }) => [
                styles.reimbBtn,
                {
                  backgroundColor:
                    reimbursementRecord?.status === 'pending'
                      ? theme.colors.chipInactive
                      : theme.colors.actionSurface,
                  borderRadius: 8,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color:
                    reimbursementRecord?.status === 'pending'
                      ? theme.colors.textSecondary
                      : theme.colors.action,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {reimbursementRecord?.status === 'pending' ? '取消标记' : '标记待报销'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* 关联退款明细（原支出维度） */}
      {refunds.length > 0 ? (
        <View style={{ marginTop: theme.spacing.lg }}>
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginBottom: theme.spacing.sm,
            }}
          >
            关联退款（{refunds.length}）
          </Text>
          <View
            style={[
              styles.linkedCard,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            {refunds.map((ref, idx) => (
              <Pressable
                key={ref.id}
                accessibilityRole="button"
                accessibilityLabel={`查看退款 ${maskSensitiveAmount(formatCentsToYuan(ref.amountCents, normalizeCurrencyCode(ref.accountCurrency ?? ref.currency)), amountsHidden)}`}
                onPress={() => onSelectItem(ref)}
                style={({ pressed }) => [
                  styles.linkedRow,
                  {
                    paddingHorizontal: theme.spacing.md,
                    borderBottomColor: theme.colors.border,
                    borderBottomWidth:
                      idx < refunds.length - 1 ? theme.borderWidth.hairline : 0,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <View style={styles.linkedLeft}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {ref.occurredOn} · {ref.accountName}
                  </Text>
                  {ref.note ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginTop: 2,
                      }}
                    >
                      {ref.note}
                    </Text>
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: ref.offsetRefunds ? theme.colors.textSecondary : theme.colors.income,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                      marginRight: theme.spacing.xs,
                    },
                  ]}
                >
                  {maskSensitiveAmount(formatLedgerAmount(ref), amountsHidden)}
                </Text>
                <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* 原支出跳转（退款记录维度） */}
      {isRefund && originalTx ? (
        <View style={{ marginTop: theme.spacing.lg }}>
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginBottom: theme.spacing.sm,
            }}
          >
            原支出记录
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="查看原支出记录"
            onPress={() => onSelectItem(originalTx)}
            style={({ pressed }) => [
              styles.linkedCard,
              styles.linkedRow,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
                paddingHorizontal: theme.spacing.md,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <View style={styles.linkedLeft}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {originalTx.categoryParentName
                  ? `${originalTx.categoryParentName} · ${originalTx.categoryName ?? ''}`
                  : (originalTx.categoryName ?? '支出')}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  marginTop: 2,
                }}
              >
                {originalTx.occurredOn} · {originalTx.accountName}
              </Text>
            </View>
            <Text
              style={[
                styles.tabular,
                {
                  color: theme.colors.expense,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                  marginRight: theme.spacing.xs,
                },
              ]}
            >
              {maskSensitiveAmount(
                `-${formatCentsToYuan(
                  originalTx.amountCents,
                  normalizeCurrencyCode(originalTx.accountCurrency ?? originalTx.currency)
                )}`,
                amountsHidden
              )}
            </Text>
            <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  linkedCard: {
    overflow: 'hidden',
  },
  linkedRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  linkedLeft: {
    flex: 1,
    minWidth: 0,
    marginRight: 10,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  reimbBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  reimbBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});
