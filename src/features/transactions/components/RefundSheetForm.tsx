/**
 * 退款弹窗表单主体：
 * - 展示原支出概览、默认占位金额输入框、退回账户入口、快捷日期选择芯片、备注与错误提示
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getCurrencyMeta, type CurrencyCode } from '../../../shared/currency/currency';
import { formatRelativeDateLabel } from '../../../shared/date/date';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan, truncateExcessDecimalsInput } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { TransactionListItem } from '../types';

export interface RefundSheetFormProps {
  isEdit: boolean;
  currency: CurrencyCode;
  originalExpense: TransactionListItem | null;
  originalTitle: string;
  defaultAmountCents: number;
  amountInput: string;
  amountPlaceholder: string;
  selectedAccountName: string | null;
  occurredOn: string;
  todayIso: string;
  yesterdayIso: string;
  note: string;
  error: string | null;
  onChangeAmountInput: (next: string) => void;
  onClearAmountInput: () => void;
  onFinishAmountEditing: () => void;
  onOpenAccountPicker: () => void;
  onSelectDate: (iso: string) => void;
  onOpenDatePicker: () => void;
  onChangeNote: (text: string) => void;
}

export function RefundSheetForm({
  isEdit,
  currency,
  originalExpense,
  originalTitle,
  defaultAmountCents,
  amountInput,
  amountPlaceholder,
  selectedAccountName,
  occurredOn,
  todayIso,
  yesterdayIso,
  note,
  error,
  onChangeAmountInput,
  onClearAmountInput,
  onFinishAmountEditing,
  onOpenAccountPicker,
  onSelectDate,
  onOpenDatePicker,
  onChangeNote,
}: RefundSheetFormProps): React.JSX.Element {
  const { theme } = useTheme();
  const currencyMeta = getCurrencyMeta(currency);
  const hasTypedAmount = amountInput.trim().length > 0;
  const isCustomDate = occurredOn !== todayIso && occurredOn !== yesterdayIso;

  return (
    <>
      {/* 原支出概览 */}
      {originalExpense ? (
        <View
          style={[
            styles.contextBanner,
            {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.md,
              padding: theme.spacing.md,
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {originalTitle}
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            原支出 {formatCentsToYuan(originalExpense.amountCents, currency)}
            {originalExpense.refundedCents > 0
              ? ` · 已退 ${formatCentsToYuan(originalExpense.refundedCents, currency)}`
              : ''}
          </Text>
        </View>
      ) : null}

      {/* 退款金额（占位提示默认金额，留空直接提交即沿用） */}
      <View style={{ marginTop: theme.spacing.lg }}>
        <View style={styles.fieldHeader}>
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            退款金额
          </Text>
          {defaultAmountCents > 0 ? (
            hasTypedAmount ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  hapticLight();
                  onClearAmountInput();
                }}
                hitSlop={8}
                style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
              >
                <Text
                  style={{
                    color: theme.colors.action,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {isEdit ? '恢复原金额' : '默认全额退'}
                </Text>
              </Pressable>
            ) : (
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                }}
              >
                {isEdit ? '留空保持原金额' : '留空默认全额退'}
              </Text>
            )
          ) : !isEdit ? (
            <Text
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
              }}
            >
              已退满，可追加运费/补偿
            </Text>
          ) : null}
        </View>

        <View
          style={[
            styles.amountRow,
            {
              backgroundColor: theme.colors.surface,
              borderColor: error ? theme.colors.expense : theme.colors.border,
              borderRadius: theme.radius.md,
              marginTop: theme.spacing.sm,
            },
          ]}
        >
          <Text
            style={{
              color: hasTypedAmount ? theme.colors.income : theme.colors.textMuted,
              fontSize: theme.fontSize.xl,
              fontWeight: theme.fontWeight.semibold,
              marginRight: theme.spacing.xs,
            }}
          >
            {currencyMeta.symbol}
          </Text>
          <TextInput
            accessibilityLabel="退款金额"
            accessibilityHint={
              defaultAmountCents > 0
                ? isEdit
                  ? `不输入则保持原退款金额 ${formatCentsToYuan(defaultAmountCents, currency)}`
                  : `不输入则默认全额退 ${formatCentsToYuan(defaultAmountCents, currency)}`
                : '请输入大于 0 的正数退款金额'
            }
            value={amountInput}
            onChangeText={(text) => onChangeAmountInput(truncateExcessDecimalsInput(text, currency))}
            onBlur={onFinishAmountEditing}
            onSubmitEditing={onFinishAmountEditing}
            returnKeyType="done"
            keyboardType="decimal-pad"
            placeholder={amountPlaceholder}
            placeholderTextColor={theme.colors.textMuted}
            style={[
              styles.amountInput,
              styles.tabular,
              {
                color: theme.colors.income,
                fontSize: theme.fontSize.xxl,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          />
          {hasTypedAmount ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空输入金额"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                onClearAmountInput();
              }}
              style={({ pressed }) => [
                styles.clearAmountBtn,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon name="close-circle" size={18} color={theme.colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* 退回账户（点按进入二级账户垂直选择视图） */}
      <View style={{ marginTop: theme.spacing.lg }}>
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
            marginBottom: theme.spacing.sm,
          }}
        >
          退回账户
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="选择退回账户"
          onPress={() => {
            Keyboard.dismiss();
            hapticLight();
            onOpenAccountPicker();
          }}
          style={({ pressed }) => [
            styles.accountPickerRow,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              color: selectedAccountName ? theme.colors.text : theme.colors.placeholder,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {selectedAccountName ?? '请选择退回账户'}
          </Text>
          <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      {/* 退款日期 */}
      <View style={{ marginTop: theme.spacing.lg }}>
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
            marginBottom: theme.spacing.sm,
          }}
        >
          退款日期
        </Text>
        <View style={[styles.dateRow, { gap: theme.spacing.sm }]}>
          {[
            { label: '昨天', value: yesterdayIso },
            { label: '今天', value: todayIso },
          ].map((opt) => {
            const selected = occurredOn === opt.value;
            return (
              <Pressable
                key={opt.label}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => onSelectDate(opt.value)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: selected
                      ? theme.colors.actionSubtle
                      : theme.colors.surface,
                    borderColor: selected ? theme.colors.action : theme.colors.border,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <Text
                  style={{
                    color: selected
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                    fontSize: theme.fontSize.sm,
                    fontWeight: selected
                      ? theme.fontWeight.semibold
                      : theme.fontWeight.regular,
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="选择其他日期"
            onPress={onOpenDatePicker}
            style={[
              styles.chip,
              styles.datePickerChip,
              {
                backgroundColor: isCustomDate
                  ? theme.colors.actionSubtle
                  : theme.colors.surface,
                borderColor: isCustomDate ? theme.colors.action : theme.colors.border,
                borderRadius: theme.radius.full,
              },
            ]}
          >
            <AppIcon name="calendar-outline" size={14} color={theme.colors.action} />
            <Text
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: theme.spacing.xs,
              }}
            >
              {isCustomDate ? formatRelativeDateLabel(occurredOn) : '选日期'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* 退款备注 */}
      <View style={{ marginTop: theme.spacing.lg }}>
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
            marginBottom: theme.spacing.sm,
          }}
        >
          备注
        </Text>
        <TextInput
          accessibilityLabel="退款备注"
          value={note}
          onChangeText={onChangeNote}
          placeholder="退差价、退货退款等"
          placeholderTextColor={theme.colors.textMuted}
          maxLength={120}
          style={[
            styles.noteInput,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              color: theme.colors.text,
              borderRadius: theme.radius.md,
              fontSize: theme.fontSize.base,
            },
          ]}
        />
      </View>

      {error ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              borderRadius: theme.radius.sm,
              marginTop: theme.spacing.md,
              paddingHorizontal: theme.spacing.sm,
              paddingVertical: theme.spacing.sm,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={16}
            color={theme.colors.expenseTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
              flex: 1,
            }}
          >
            {error}
          </Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  contextBanner: {},
  fieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountRow: {
    minHeight: 54,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
  },
  amountInput: {
    flex: 1,
    paddingVertical: 8,
  },
  clearAmountBtn: {
    marginLeft: 6,
    padding: 2,
  },
  accountPickerRow: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  datePickerChip: {
    flexDirection: 'row',
  },
  noteInput: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
