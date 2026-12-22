/**
 * 周期计划扣款方式与账户顺位配置区（固定支出与房贷专用）：
 * - 仅单账户：保持简洁单行选择；
 * - 按顺序：有序列表支持上移/下移/移除与添加同币种备选账户，首位即主扣款账户；
 * - 每次手动：不预先绑定账户，到期手动入账时再选择扣款账户并关闭自动入账。
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { getAccountAvailableDebitCents } from '../deduct-order-rules';
import type { RecurringDeductMode } from '../types';

export interface RecurringDeductOrderSectionProps {
  accountLabel: string;
  deductMode: RecurringDeductMode;
  selectedAccount: Account | null;
  orderedAccounts: readonly Account[];
  canAddMore: boolean;
  onChangeMode: (mode: RecurringDeductMode) => void;
  onOpenSinglePicker: () => void;
  onOpenAddFallbackPicker: () => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (index: number) => void;
}

const MODE_OPTIONS: readonly { value: RecurringDeductMode; label: string }[] = [
  { value: 'single', label: '仅单账户' },
  { value: 'ordered', label: '按顺序' },
  { value: 'manual', label: '每次手动' },
];

export function RecurringDeductOrderSection({
  accountLabel,
  deductMode,
  selectedAccount,
  orderedAccounts,
  canAddMore,
  onChangeMode,
  onOpenSinglePicker,
  onOpenAddFallbackPicker,
  onMove,
  onRemove,
}: RecurringDeductOrderSectionProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  const renderAvailabilityText = (account: Account): string => {
    const currency = normalizeCurrencyCode(account.currency);
    const available = getAccountAvailableDebitCents(account);
    if (available === null) {
      return '信用账户 · 不限额兜底';
    }
    const label = account.kind === 'liability' ? '可用额度' : '当前余额';
    return `${label} ${maskSensitiveAmount(formatCentsToYuan(available, currency), amountsHidden)}`;
  };

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <Text style={[styles.label, { color: theme.colors.textMuted }]}>扣款方式</Text>
      </View>

      <SlidingSegmentedControl
        options={MODE_OPTIONS}
        value={deductMode}
        onChange={(next) => {
          Keyboard.dismiss();
          hapticSelection();
          onChangeMode(next);
        }}
      />

      {deductMode === 'single' ? (
        <View style={styles.singleWrap}>
          <Text style={[styles.label, { color: theme.colors.textMuted }]}>{accountLabel}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`选择${accountLabel}`}
            onPress={() => {
              Keyboard.dismiss();
              hapticLight();
              onOpenSinglePicker();
            }}
            style={({ pressed }) => [
              styles.selectorRow,
              { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: selectedAccount ? theme.colors.text : theme.colors.placeholder,
                fontSize: theme.fontSize.sm,
                fontWeight: selectedAccount
                  ? theme.fontWeight.semibold
                  : theme.fontWeight.regular,
              }}
            >
              {selectedAccount
                ? `${selectedAccount.name}${selectedAccount.isArchived ? '（已归档）' : ''}`
                : '请选择账户'}
            </Text>
            <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      ) : deductMode === 'manual' ? (
        <View
          style={[
            styles.manualHintBox,
            { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 12 },
          ]}
        >
          <AppIcon name="wallet-outline" size={16} color={theme.colors.textMuted} />
          <Text
            style={{
              flex: 1,
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              lineHeight: 18,
            }}
          >
            不预先绑定账户，到期手动入账时再选择本次扣款账户；自动入账已关闭。
          </Text>
        </View>
      ) : (
        <View style={styles.orderWrap}>
          <View
            style={[
              styles.orderCard,
              { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 12 },
            ]}
          >
            {orderedAccounts.length === 0 ? (
              <View style={styles.emptyRow}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  请添加至少一个扣款账户
                </Text>
              </View>
            ) : (
              orderedAccounts.map((acc, index) => (
                <React.Fragment key={acc.id}>
                  {index > 0 ? <InsetDivider inset={12} /> : null}
                  <View style={styles.orderRow}>
                    <View
                      style={[
                        styles.indexBadge,
                        {
                          backgroundColor:
                            index === 0 ? theme.colors.action : theme.colors.chipInactive,
                          borderRadius: theme.radius.full,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color:
                            index === 0 ? theme.colors.onAction : theme.colors.textSecondary,
                          fontSize: theme.fontSize.caption,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        {index + 1}
                      </Text>
                    </View>

                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        {acc.name}
                        {acc.isArchived ? '（已归档）' : ''}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.tabular,
                          { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                        ]}
                      >
                        {renderAvailabilityText(acc)}
                      </Text>
                    </View>

                    <View style={styles.orderActions}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`上移 ${acc.name}`}
                        disabled={index === 0}
                        hitSlop={6}
                        onPress={() => {
                          hapticLight();
                          onMove(index, -1);
                        }}
                        style={[
                          styles.iconBtn,
                          index === 0 && { opacity: theme.opacity.disabled },
                        ]}
                      >
                        <AppIcon name="arrow-up" size={16} color={theme.colors.textSecondary} />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`下移 ${acc.name}`}
                        disabled={index === orderedAccounts.length - 1}
                        hitSlop={6}
                        onPress={() => {
                          hapticLight();
                          onMove(index, 1);
                        }}
                        style={[
                          styles.iconBtn,
                          index === orderedAccounts.length - 1 && {
                            opacity: theme.opacity.disabled,
                          },
                        ]}
                      >
                        <AppIcon name="arrow-down" size={16} color={theme.colors.textSecondary} />
                      </Pressable>
                      {orderedAccounts.length > 1 ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`移除 ${acc.name}`}
                          hitSlop={6}
                          onPress={() => {
                            hapticLight();
                            onRemove(index);
                          }}
                          style={styles.iconBtn}
                        >
                          <AppIcon name="close" size={16} color={theme.colors.expense} />
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </React.Fragment>
              ))
            )}

            {canAddMore ? (
              <>
                {orderedAccounts.length > 0 ? <InsetDivider inset={12} /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="添加备选扣款账户"
                  onPress={() => {
                    Keyboard.dismiss();
                    hapticLight();
                    onOpenAddFallbackPicker();
                  }}
                  style={({ pressed }) => [
                    styles.addRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="add-circle-outline" size={16} color={theme.colors.action} />
                  <Text
                    style={{
                      color: theme.colors.action,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    添加备选扣款账户（同币种）
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>

          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            按序整笔扣款，余额不足自动切换下一账户；全部不足时跳过入账并提示。
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 2 },
  singleWrap: { gap: 4 },
  selectorRow: {
    minHeight: 42,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  orderWrap: { gap: 6 },
  orderCard: { overflow: 'hidden' },
  emptyRow: {
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  orderRow: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  indexBadge: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1, minWidth: 0 },
  orderActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  manualHintBox: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
