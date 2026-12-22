import React from 'react';
import { Keyboard, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { truncateExcessDecimalsInput } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { formatCategoryDisplayPath } from '../../categories/components/CategoryPickerView';
import type { Category } from '../../categories/types';
import type {
  MortgageRepaymentMethod,
  RecurringDeductMode,
  RecurringFrequency,
  RecurringPlanKind,
} from '../types';
import { RecurringDeductOrderSection } from './RecurringDeductOrderSection';

const KIND_OPTIONS: readonly { value: RecurringPlanKind; label: string }[] = [
  { value: 'fixed_expense', label: '固定支出' },
  { value: 'salary', label: '弹性月薪' },
  { value: 'mortgage', label: '房贷' },
  { value: 'credit_card', label: '信用卡日历' },
];

const FREQ_OPTIONS: readonly { value: RecurringFrequency; label: string }[] = [
  { value: 'monthly', label: '每月' },
  { value: 'quarterly', label: '每季' },
  { value: 'yearly', label: '每年' },
  { value: 'weekly', label: '每周' },
];

const MORTGAGE_METHODS: readonly { value: MortgageRepaymentMethod; label: string }[] = [
  { value: 'equal_installment', label: '等额本息' },
  { value: 'equal_principal', label: '等额本金' },
];

export interface RecurringEditorFieldsProps {
  isEditing: boolean;
  kind: RecurringPlanKind;
  name: string;
  frequency: RecurringFrequency;
  dayText: string;
  amountText: string;
  mortgageMethod: MortgageRepaymentMethod;
  principalText: string;
  ratePercentText: string;
  monthsText: string;
  statementDayText: string;
  dueDayText: string;
  accountLabel: string;
  selectedAccount: Account | null;
  baseCurrency: CurrencyCode;
  deductMode: RecurringDeductMode;
  orderedAccounts: readonly Account[];
  canAddFallbackAccount: boolean;
  selectedCategory: Category | null;
  categories: readonly Category[];
  categoryId: string | null;
  autoPost: boolean;
  note: string;
  error: string | null;
  onSwitchKind: (kind: RecurringPlanKind) => void;
  onChangeName: (value: string) => void;
  onChangeFrequency: (value: RecurringFrequency) => void;
  onChangeDayText: (value: string) => void;
  onChangeAmountText: (value: string) => void;
  onChangeMortgageMethod: (value: MortgageRepaymentMethod) => void;
  onChangePrincipalText: (value: string) => void;
  onChangeRatePercentText: (value: string) => void;
  onChangeMonthsText: (value: string) => void;
  onChangeStatementDayText: (value: string) => void;
  onChangeDueDayText: (value: string) => void;
  onChangeDeductMode: (mode: RecurringDeductMode) => void;
  onOpenAccountPicker: () => void;
  onOpenAddFallbackPicker: () => void;
  onMoveDeductAccount: (index: number, direction: -1 | 1) => void;
  onRemoveDeductAccount: (index: number) => void;
  onOpenCategoryPicker: () => void;
  onChangeAutoPost: (value: boolean) => void;
  onChangeNote: (value: string) => void;
}

export function RecurringEditorFields({
  isEditing,
  kind,
  name,
  frequency,
  dayText,
  amountText,
  mortgageMethod,
  principalText,
  ratePercentText,
  monthsText,
  statementDayText,
  dueDayText,
  accountLabel,
  selectedAccount,
  baseCurrency,
  deductMode,
  orderedAccounts,
  canAddFallbackAccount,
  selectedCategory,
  categories,
  categoryId,
  autoPost,
  note,
  error,
  onSwitchKind,
  onChangeName,
  onChangeFrequency,
  onChangeDayText,
  onChangeAmountText,
  onChangeMortgageMethod,
  onChangePrincipalText,
  onChangeRatePercentText,
  onChangeMonthsText,
  onChangeStatementDayText,
  onChangeDueDayText,
  onChangeDeductMode,
  onOpenAccountPicker,
  onOpenAddFallbackPicker,
  onMoveDeductAccount,
  onRemoveDeductAccount,
  onOpenCategoryPicker,
  onChangeAutoPost,
  onChangeNote,
}: RecurringEditorFieldsProps): React.JSX.Element {
  const { theme } = useTheme();
  const isManualDeduct =
    (kind === 'fixed_expense' || kind === 'mortgage') && deductMode === 'manual';
  const currency = normalizeCurrencyCode(selectedAccount?.currency ?? baseCurrency);

  return (
    <>
      {!isEditing ? (
        <View>
          <Text style={[styles.label, { color: theme.colors.textMuted }]}>计划模式</Text>
          <View style={styles.chipRow}>
            {KIND_OPTIONS.map((opt) => {
              const active = kind === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  onPress={() => onSwitchKind(opt.value)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? theme.colors.actionSurface
                        : theme.colors.chipInactive,
                      borderRadius: 10,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary,
                      fontSize: 12,
                      fontWeight: active ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View>
        <Text style={[styles.label, { color: theme.colors.textMuted }]}>计划名称</Text>
        <TextInput
          accessibilityLabel="计划名称"
          value={name}
          onChangeText={onChangeName}
          placeholder={
            kind === 'salary'
              ? '如：公司月薪'
              : kind === 'mortgage'
                ? '如：首套商贷'
                : kind === 'credit_card'
                  ? '如：招行信用卡账单'
                  : '如：房租 / 宽带 / iCloud'
          }
          placeholderTextColor={theme.colors.placeholder}
          style={[
            styles.input,
            { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
          ]}
        />
      </View>

      {kind === 'fixed_expense' || kind === 'salary' ? (
        <>
          <View style={styles.twoCol}>
            <View style={styles.flex}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                {kind === 'salary' ? `基准月薪（${currency}）` : `固定金额（${currency}）`}
              </Text>
              <TextInput
                accessibilityLabel="金额"
                value={amountText}
                onChangeText={(t) => onChangeAmountText(truncateExcessDecimalsInput(t, currency))}
                inputMode="decimal"
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
            <View style={{ width: 112 }}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                {frequency === 'weekly' && kind === 'fixed_expense'
                  ? '每周几 (1-7)'
                  : kind === 'salary'
                    ? '常规发薪日'
                    : '触发日 (1-28)'}
              </Text>
              <TextInput
                accessibilityLabel="触发日"
                value={dayText}
                onChangeText={(t) => onChangeDayText(t.replace(/\D/g, '').slice(0, 2))}
                keyboardType="number-pad"
                placeholder="10"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
          </View>

          {kind === 'fixed_expense' ? (
            <View>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>重复周期</Text>
              <View style={styles.chipRow}>
                {FREQ_OPTIONS.map((opt) => {
                  const active = frequency === opt.value;
                  return (
                    <Pressable
                      key={opt.value}
                      accessibilityRole="button"
                      onPress={() => {
                        hapticLight();
                        onChangeFrequency(opt.value);
                      }}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active
                            ? theme.colors.actionSurface
                            : theme.colors.chipInactive,
                          borderRadius: 10,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active
                            ? theme.colors.actionTextOnSubtle
                            : theme.colors.textSecondary,
                          fontSize: 12,
                          fontWeight: active ? theme.fontWeight.semibold : theme.fontWeight.regular,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </>
      ) : null}

      {kind === 'mortgage' ? (
        <>
          <View>
            <Text style={[styles.label, { color: theme.colors.textMuted }]}>还款方式</Text>
            <View style={styles.chipRow}>
              {MORTGAGE_METHODS.map((opt) => {
                const active = mortgageMethod === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    accessibilityRole="button"
                    onPress={() => {
                      hapticLight();
                      onChangeMortgageMethod(opt.value);
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active
                          ? theme.colors.actionSurface
                          : theme.colors.chipInactive,
                        borderRadius: 10,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textSecondary,
                        fontSize: 14,
                        fontWeight: active ? theme.fontWeight.semibold : theme.fontWeight.regular,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>
                剩余本金（{currency}）
              </Text>
              <TextInput
                accessibilityLabel="剩余本金"
                value={principalText}
                onChangeText={(t) =>
                  onChangePrincipalText(truncateExcessDecimalsInput(t, currency))
                }
                inputMode="decimal"
                keyboardType="decimal-pad"
                placeholder="如 800000"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
            <View style={{ width: 112 }}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>年利率 (%)</Text>
              <TextInput
                accessibilityLabel="年利率"
                value={ratePercentText}
                onChangeText={onChangeRatePercentText}
                inputMode="decimal"
                keyboardType="decimal-pad"
                placeholder="3.5"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>剩余期数（月）</Text>
              <TextInput
                accessibilityLabel="剩余期数"
                value={monthsText}
                onChangeText={(t) => onChangeMonthsText(t.replace(/\D/g, '').slice(0, 3))}
                keyboardType="number-pad"
                placeholder="240"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
            <View style={{ width: 112 }}>
              <Text style={[styles.label, { color: theme.colors.textMuted }]}>每月还款日</Text>
              <TextInput
                accessibilityLabel="每月还款日"
                value={dayText}
                onChangeText={(t) => onChangeDayText(t.replace(/\D/g, '').slice(0, 2))}
                keyboardType="number-pad"
                placeholder="20"
                placeholderTextColor={theme.colors.placeholder}
                style={[
                  styles.input,
                  styles.tabular,
                  { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
                ]}
              />
            </View>
          </View>
        </>
      ) : null}

      {kind === 'credit_card' ? (
        <View style={styles.twoCol}>
          <View style={styles.flex}>
            <Text style={[styles.label, { color: theme.colors.textMuted }]}>每月账单日 (1-28)</Text>
            <TextInput
              accessibilityLabel="账单日"
              value={statementDayText}
              onChangeText={(t) => onChangeStatementDayText(t.replace(/\D/g, '').slice(0, 2))}
              keyboardType="number-pad"
              placeholder="5"
              placeholderTextColor={theme.colors.placeholder}
              style={[
                styles.input,
                styles.tabular,
                { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
              ]}
            />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.label, { color: theme.colors.textMuted }]}>每月还款日 (1-28)</Text>
            <TextInput
              accessibilityLabel="还款日"
              value={dueDayText}
              onChangeText={(t) => onChangeDueDayText(t.replace(/\D/g, '').slice(0, 2))}
              keyboardType="number-pad"
              placeholder="25"
              placeholderTextColor={theme.colors.placeholder}
              style={[
                styles.input,
                styles.tabular,
                { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
              ]}
            />
          </View>
        </View>
      ) : null}

      {kind === 'fixed_expense' || kind === 'mortgage' ? (
        <RecurringDeductOrderSection
          accountLabel={accountLabel}
          deductMode={deductMode}
          selectedAccount={selectedAccount}
          orderedAccounts={orderedAccounts}
          canAddMore={canAddFallbackAccount}
          onChangeMode={onChangeDeductMode}
          onOpenSinglePicker={onOpenAccountPicker}
          onOpenAddFallbackPicker={onOpenAddFallbackPicker}
          onMove={onMoveDeductAccount}
          onRemove={onRemoveDeductAccount}
        />
      ) : (
        <View>
          <Text style={[styles.label, { color: theme.colors.textMuted }]}>{accountLabel}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`选择${accountLabel}`}
            onPress={() => {
              Keyboard.dismiss();
              hapticLight();
              onOpenAccountPicker();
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
                fontSize: 14,
                fontWeight: selectedAccount ? theme.fontWeight.semibold : theme.fontWeight.regular,
              }}
            >
              {selectedAccount
                ? `${selectedAccount.name}${selectedAccount.isArchived ? '（已归档）' : ''}`
                : '请选择账户'}
            </Text>
            <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      )}

      {kind !== 'credit_card' ? (
        <View>
          <Text style={[styles.label, { color: theme.colors.textMuted }]}>归属分类</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="选择归属分类"
            onPress={() => {
              Keyboard.dismiss();
              hapticLight();
              onOpenCategoryPicker();
            }}
            style={({ pressed }) => [
              styles.selectorRow,
              { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            {selectedCategory ? (
              <AppIcon
                name={toCategoryLineIcon(selectedCategory.icon)}
                size={16}
                color={theme.colors.actionTextOnSubtle}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: selectedCategory ? theme.colors.text : theme.colors.placeholder,
                fontSize: 14,
                fontWeight: selectedCategory
                  ? theme.fontWeight.semibold
                  : theme.fontWeight.regular,
              }}
            >
              {selectedCategory ? formatCategoryDisplayPath(categories, categoryId) : '请选择分类'}
            </Text>
            <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      ) : null}

      {kind !== 'credit_card' ? (
        <View style={[styles.switchRow, isManualDeduct && { opacity: theme.opacity.disabled }]}>
          <View style={styles.flex}>
            <Text style={{ color: theme.colors.text, fontSize: 14, fontWeight: '600' }}>
              到期自动入账
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {isManualDeduct
                ? '每次手动选户模式不支持自动入账，到期请手动入账并选户'
                : kind === 'salary'
                  ? '如常有提前/延时或扣款，建议关闭并改用手动发薪确认'
                  : '启动应用检测到达触发日后自动记入账本（同周期不重复）'}
            </Text>
          </View>
          <Switch
            value={isManualDeduct ? false : autoPost}
            disabled={isManualDeduct}
            onValueChange={onChangeAutoPost}
            trackColor={{ false: theme.colors.chipInactive, true: theme.colors.action }}
            thumbColor={theme.colors.surfaceRaised}
          />
        </View>
      ) : null}

      <View>
        <Text style={[styles.label, { color: theme.colors.textMuted }]}>备注 · 选填</Text>
        <TextInput
          accessibilityLabel="备注"
          value={note}
          onChangeText={onChangeNote}
          placeholder="选填补充说明"
          placeholderTextColor={theme.colors.placeholder}
          style={[
            styles.input,
            { backgroundColor: theme.colors.surfaceGrouped, color: theme.colors.text },
          ]}
        />
      </View>

      {error ? (
        <Text style={{ color: theme.colors.expense, fontSize: 12, fontWeight: '600' }}>
          {error}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: { flex: 1, height: 36, alignItems: 'center', justifyContent: 'center' },
  twoCol: { flexDirection: 'row', gap: 10 },
  input: {
    height: 42,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    includeFontPadding: false,
  },
  selectorRow: {
    minHeight: 42,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
