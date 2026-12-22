import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan, truncateExcessDecimalsInput } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import { AccountListPickerView } from '../../accounts/components/AccountListPickerView';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import { DatePickerSheet } from '../../transactions/components/DatePickerSheet';
import type { TransactionListItem } from '../../transactions/types';
import type { ReimbursementItemView } from '../service';
import type { ReimbursementSettlementMode } from '../types';

export const REIMBURSEMENT_MODE_OPTIONS: readonly {
  value: ReimbursementSettlementMode;
  label: string;
}[] = [
  { value: 'refund', label: '关联退款' },
  { value: 'income', label: '记为报销收入' },
];

export function ReimbursementPickerSheet({
  visible,
  recentExpenses,
  amountsHidden,
  onClose,
  onMarkExpense,
}: {
  visible: boolean;
  recentExpenses: readonly TransactionListItem[];
  amountsHidden: boolean;
  onClose: () => void;
  onMarkExpense: (tx: TransactionListItem) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const pickerSheetRef = useRef<BottomSheetHandle>(null);

  return (
    <BottomSheet ref={pickerSheetRef} visible={visible} onClose={onClose} title="挑选待报销支出">
      {recentExpenses.length === 0 ? (
        <View style={{ paddingVertical: 28, alignItems: 'center' }}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
            近期暂无未标记的支出流水
          </Text>
        </View>
      ) : (
        <View style={{ gap: 2 }}>
          {recentExpenses.map((tx, idx) => (
            <Pressable
              key={tx.id}
              onPress={() => onMarkExpense(tx)}
              style={({ pressed }) => [
                styles.pickerRow,
                idx < recentExpenses.length - 1 && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: theme.colors.divider,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.text,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {tx.note.trim() || tx.categoryName || '支出'}
                </Text>
                <Text
                  style={[
                    styles.tabular,
                    { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                  ]}
                >
                  {tx.occurredOn} · {tx.accountName}
                </Text>
              </View>
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.expense,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                    marginRight: 10,
                  },
                ]}
              >
                {maskSensitiveAmount(
                  formatCentsToYuan(
                    tx.amountCents,
                    normalizeCurrencyCode(tx.accountCurrency ?? tx.currency)
                  ),
                  amountsHidden
                )}
              </Text>
              <View
                style={[
                  styles.pickTag,
                  { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.action,
                    fontSize: 12,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  加入
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

export function ReimbursementSettleSheet({
  sheetRef,
  target,
  currency,
  accounts,
  amountText,
  mode,
  accountId,
  date,
  error,
  settling,
  onChangeAmountText,
  onChangeMode,
  onChangeAccountId,
  onChangeDate,
  onClose,
  onConfirm,
}: {
  sheetRef: React.RefObject<BottomSheetHandle | null>;
  target: ReimbursementItemView | null;
  currency: CurrencyCode;
  accounts: readonly Account[];
  amountText: string;
  mode: ReimbursementSettlementMode;
  accountId: string;
  date: string;
  error: string | null;
  settling: boolean;
  onChangeAmountText: (value: string) => void;
  onChangeMode: (value: ReimbursementSettlementMode) => void;
  onChangeAccountId: (value: string) => void;
  onChangeDate: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const [step, setStep] = useState<'main' | 'account'>('main');
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  return (
    <>
      <BottomSheet
        ref={sheetRef}
        visible={target !== null}
        onClose={() => {
          setStep('main');
          onClose();
        }}
        onHardwareBack={() => {
          if (step === 'account') {
            setStep('main');
            return true;
          }
          return false;
        }}
        title={step === 'account' ? undefined : '确认报销入账'}
        scrollable={step !== 'account'}
        dragHandleOnly={step === 'account'}
        avoidKeyboard={step !== 'account'}
      >
        {target ? (
          step === 'account' ? (
            <AccountListPickerView
              accounts={accounts}
              selectedAccountId={accountId}
              title="选择收款账户"
              backLabel="返回"
              onSelect={(nextId) => {
                onChangeAccountId(nextId);
                setStep('main');
              }}
              onBack={() => setStep('main')}
            />
          ) : (
            <View style={{ gap: 14, paddingBottom: 8 }}>
              <View>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginBottom: 6 }}>
                  实报到账金额（{currency}）
                </Text>
                <TextInput
                  value={amountText}
                  onChangeText={(txt) =>
                    onChangeAmountText(truncateExcessDecimalsInput(txt, currency))
                  }
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[
                    styles.amountInput,
                    styles.tabular,
                    {
                      backgroundColor: theme.colors.surfaceGrouped,
                      color: theme.colors.text,
                      borderRadius: 10,
                    },
                  ]}
                />
              </View>

              <View>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginBottom: 6 }}>
                  入账口径
                </Text>
                <SlidingSegmentedControl
                  options={REIMBURSEMENT_MODE_OPTIONS}
                  value={mode}
                  onChange={onChangeMode}
                  fullWidth
                  height={38}
                  shape="rounded"
                  trackTone="surface"
                  textSize="xs"
                />
                {mode === 'refund' ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 6 }}>
                    这笔报销会关联原账单，收支统计遵循「高级设置 › 退款处理」。
                  </Text>
                ) : null}
              </View>

              <View>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginBottom: 6 }}>
                  收款账户
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="选择收款账户"
                  onPress={() => {
                    hapticLight();
                    setStep('account');
                  }}
                  style={({ pressed }) => [
                    styles.dateRow,
                    { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      color: accountId ? theme.colors.text : theme.colors.placeholder,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {accounts.find((a) => a.id === accountId)?.name ?? '请选择收款账户'}
                  </Text>
                  <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
                </Pressable>
              </View>

              <Pressable
                onPress={() => setDatePickerOpen(true)}
                style={[
                  styles.dateRow,
                  { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
                ]}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: 14 }}>到账日期</Text>
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {date}
                </Text>
              </Pressable>

              {error ? (
                <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{error}</Text>
              ) : null}

              <Button
                label={settling ? '处理中...' : '确认核销入账'}
                disabled={settling}
                onPress={onConfirm}
              />
            </View>
          )
        ) : null}
      </BottomSheet>

      <DatePickerSheet
        visible={datePickerOpen}
        selectedDate={date}
        onSelect={(next) => {
          onChangeDate(next);
          setDatePickerOpen(false);
        }}
        onClose={() => setDatePickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  pickerRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  pickTag: { paddingHorizontal: 10, paddingVertical: 5 },
  amountInput: { height: 46, paddingHorizontal: 12, fontSize: 20, fontWeight: '600' },
  dateRow: {
    height: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
