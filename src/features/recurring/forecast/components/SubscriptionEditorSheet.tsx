import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../../../db/database-context';
import {
  normalizeCurrencyCode,
  truncateExcessCurrencyDecimals,
} from '../../../../shared/currency/currency';
import { getTodayIsoDate } from '../../../../shared/date/date';
import { hapticSuccess, hapticWarning } from '../../../../shared/haptics/haptics';
import {
  centsToInputString,
  formatCentsToYuan,
  parseYuanToCents,
  truncateExcessDecimalsInput,
} from '../../../../shared/money/money';
import { BottomSheet } from '../../../../shared/ui/BottomSheet';
import { Button } from '../../../../shared/ui/Button';
import { OptionChip } from '../../../../shared/ui/OptionChip';
import { SettingSwitchRow } from '../../../../shared/ui/SettingRow';
import { useTheme } from '../../../../theme/theme-context';
import type { Account } from '../../../accounts/types';
import type { Category } from '../../../categories/types';
import { upsertRecurringPlan } from '../../service/plans';
import type { RecurringPlan } from '../../types';

const FREQUENCY_OPTIONS: readonly { value: 'monthly' | 'quarterly' | 'yearly'; label: string }[] = [
  { value: 'monthly', label: '每月' },
  { value: 'quarterly', label: '每季' },
  { value: 'yearly', label: '每年' },
];

export interface SubscriptionEditorSheetProps {
  visible: boolean;
  subscription: RecurringPlan | null;
  accounts: readonly Account[];
  categories: readonly Category[];
  onClose: () => void;
}

/** 新增/编辑订阅：复用周期账单 fixed_expense 存储，通过 isSubscription 标记并参与统一现金流预测。 */
export function SubscriptionEditorSheet({
  visible,
  subscription,
  accounts,
  categories,
  onClose,
}: SubscriptionEditorSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();

  const todayIso = getTodayIsoDate();
  const initialFrequency: 'monthly' | 'quarterly' | 'yearly' =
    subscription?.frequency === 'quarterly' || subscription?.frequency === 'yearly'
      ? subscription.frequency
      : 'monthly';
  const fallbackRoot =
    categories.find((cat) => cat.id === 'cat_exp_other')?.id ??
    categories.find((cat) => cat.parentId === null)?.id ??
    '';
  const initialAccountId = subscription?.accountId ?? accounts[0]?.id ?? '';
  const initialCurrency = normalizeCurrencyCode(
    accounts.find((account) => account.id === initialAccountId)?.currency
  );
  const [name, setName] = useState(subscription?.name ?? '');
  const [amountText, setAmountText] = useState(
    subscription ? centsToInputString(subscription.amountCents, initialCurrency) : ''
  );
  const [dayText, setDayText] = useState(String(subscription?.dayOfCycle ?? 1));
  const [frequency, setFrequency] = useState<'monthly' | 'quarterly' | 'yearly'>(
    initialFrequency
  );
  const [monthOfCycleText, setMonthOfCycleText] = useState(
    initialFrequency === 'yearly'
      ? String(subscription?.monthOfCycle ?? Number(todayIso.slice(5, 7)))
      : String(subscription?.monthOfCycle ?? 1)
  );
  const [accountId, setAccountId] = useState(initialAccountId);
  const [categoryId, setCategoryId] = useState(subscription?.categoryId ?? fallbackRoot);
  const [autoPost, setAutoPost] = useState(subscription?.autoPost ?? false);
  const [note, setNote] = useState(subscription?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const roots = useMemo(
    () => categories.filter((cat) => cat.parentId === null),
    [categories]
  );
  const selectedRootId = useMemo(() => {
    const selected = categories.find((cat) => cat.id === categoryId);
    if (!selected) return roots[0]?.id ?? '';
    return selected.parentId ?? selected.id;
  }, [categories, categoryId, roots]);
  const childCategories = useMemo(
    () => categories.filter((cat) => cat.parentId === selectedRootId),
    [categories, selectedRootId]
  );
  const selectedAccount = accounts.find((account) => account.id === accountId) ?? null;
  const currency = normalizeCurrencyCode(selectedAccount?.currency);
  const subscriptionCurrency = normalizeCurrencyCode(
    accounts.find((account) => account.id === subscription?.accountId)?.currency
  );

  const handleSave = async () => {
    if (saving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('请输入订阅名称');
      return;
    }
    if (trimmedName.length > 40) {
      setError('订阅名称不能超过 40 个字符');
      return;
    }
    const amountCents = parseYuanToCents(amountText, currency);
    if (amountCents === null || amountCents <= 0) {
      setError(`请输入大于 0 的订阅金额（${currency}）`);
      return;
    }
    const day = Number.parseInt(dayText, 10);
    if (!Number.isInteger(day) || day < 1 || day > 28) {
      setError('续费日须为 1~28 之间的整数');
      return;
    }
    let monthOfCycle: number | null = null;
    if (frequency !== 'monthly') {
      const parsedMonth = Number.parseInt(monthOfCycleText, 10);
      const max = frequency === 'yearly' ? 12 : 3;
      if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > max) {
        setError(
          frequency === 'yearly' ? '年度续费月份须为 1~12' : '季度内续费月份须为 1~3'
        );
        return;
      }
      monthOfCycle = parsedMonth;
    }
    if (!accountId) {
      setError('请选择扣费账户');
      return;
    }
    if (!categoryId) {
      setError('请选择支出分类');
      return;
    }
    if (note.trim().length > 120) {
      setError('备注不能超过 120 个字符');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await upsertRecurringPlan(db, {
        ...(subscription ? { id: subscription.id } : {}),
        name: trimmedName,
        kind: 'fixed_expense',
        frequency,
        dayOfCycle: day,
        monthOfCycle,
        amountCents,
        accountId,
        categoryId,
        autoPost,
        enabled: subscription ? subscription.enabled : true,
        lastPostedPeriod: subscription?.lastPostedPeriod ?? null,
        lastPostedDate: subscription?.lastPostedDate ?? null,
        note: note.trim(),
        isSubscription: true,
      });
      hapticSuccess();
      notifyChange();
      onClose();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '保存订阅失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={subscription ? '编辑订阅' : '添加订阅'}
      subtitle="订阅与固定支出共用入账与预测，续费前不会自动重复计算"
      expandable={false}
      avoidKeyboard
      scrollable
      includeBottomInset={false}
      maxHeight="88%"
      footer={
        <View
          style={[
            styles.footer,
            {
              borderTopColor: theme.colors.divider,
              paddingBottom: Math.max(insets.bottom, 14),
            },
          ]}
        >
          <Button
            label="取消"
            variant="secondary"
            onPress={onClose}
            disabled={saving}
            style={styles.flex}
          />
          <Button
            label={subscription ? '保存修改' : '添加订阅'}
            loading={saving}
            onPress={() => void handleSave()}
            style={styles.flex}
          />
        </View>
      }
    >
      <View style={{ padding: 16, gap: 14 }}>
        <Field label="订阅名称">
          <TextInput
            accessibilityLabel="订阅名称"
            value={name}
            onChangeText={(text) => {
              setName(text);
              setError(null);
            }}
            placeholder="例如 云存储会员"
            placeholderTextColor={theme.colors.placeholder}
            maxLength={40}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.surfaceGrouped,
                borderColor: theme.colors.border,
              },
            ]}
          />
        </Field>

        <Field label={`每期费用（${currency}）`}>
          <TextInput
            accessibilityLabel="订阅费用"
            value={amountText}
            onChangeText={(text) => {
              setAmountText(truncateExcessDecimalsInput(text, currency));
              setError(null);
            }}
            inputMode="decimal"
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={theme.colors.placeholder}
            style={[
              styles.input,
              styles.tabular,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.surfaceGrouped,
                borderColor: theme.colors.border,
              },
            ]}
          />
        </Field>

        <Field label="续费周期">
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {FREQUENCY_OPTIONS.map((option) => (
              <OptionChip
                key={option.value}
                label={option.label}
                selected={frequency === option.value}
                onPress={() => {
                  setFrequency(option.value);
                  setMonthOfCycleText(option.value === 'yearly' ? todayIso.slice(5, 7) : '1');
                  setError(null);
                }}
              />
            ))}
          </View>
        </Field>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Field label="续费日（1~28）">
              <TextInput
                accessibilityLabel="每月续费日"
                value={dayText}
                onChangeText={(text) => {
                  setDayText(text);
                  setError(null);
                }}
                keyboardType="number-pad"
                maxLength={2}
                style={[
                  styles.input,
                  styles.tabular,
                  {
                    color: theme.colors.text,
                    backgroundColor: theme.colors.surfaceGrouped,
                    borderColor: theme.colors.border,
                  },
                ]}
              />
            </Field>
          </View>
          {frequency !== 'monthly' ? (
            <View style={{ flex: 1 }}>
              <Field label={frequency === 'yearly' ? '年度月份（1~12）' : '季内月份（1~3）'}>
                <TextInput
                  accessibilityLabel={frequency === 'yearly' ? '年度续费月份' : '季度内续费月份'}
                  value={monthOfCycleText}
                  onChangeText={(text) => {
                    setMonthOfCycleText(text);
                    setError(null);
                  }}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={[
                    styles.input,
                    styles.tabular,
                    {
                      color: theme.colors.text,
                      backgroundColor: theme.colors.surfaceGrouped,
                      borderColor: theme.colors.border,
                    },
                  ]}
                />
              </Field>
            </View>
          ) : null}
        </View>

        <Field label="扣费账户">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {accounts.map((account) => (
                <OptionChip
                  key={account.id}
                  label={account.name}
                  selected={accountId === account.id}
                  onPress={() => {
                    setAccountId(account.id);
                    const nextCurrency = normalizeCurrencyCode(account.currency);
                    setAmountText((prev) =>
                      truncateExcessCurrencyDecimals(prev, nextCurrency)
                    );
                    setError(null);
                  }}
                />
              ))}
            </View>
          </ScrollView>
        </Field>

        <Field label="支出分类">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {roots.map((cat) => (
                <OptionChip
                  key={cat.id}
                  label={cat.name}
                  selected={selectedRootId === cat.id}
                  onPress={() => {
                    setCategoryId(cat.id);
                    setError(null);
                  }}
                />
              ))}
            </View>
          </ScrollView>
          {childCategories.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {childCategories.map((cat) => (
                <OptionChip
                  key={cat.id}
                  label={cat.name}
                  selected={categoryId === cat.id}
                  onPress={() => {
                    setCategoryId(cat.id);
                    setError(null);
                  }}
                />
              ))}
            </View>
          ) : null}
        </Field>

        <View
          style={{
            backgroundColor: theme.colors.surfaceGrouped,
            borderRadius: 10,
          }}
        >
          <SettingSwitchRow
            title="到期自动入账"
            subtitle="关闭时仅在预测中展示，需手动入账"
            value={autoPost}
            onValueChange={setAutoPost}
          />
        </View>

        <Field label="备注（选填）">
          <TextInput
            accessibilityLabel="订阅备注"
            value={note}
            onChangeText={(text) => {
              setNote(text);
              setError(null);
            }}
            placeholder="例如 家庭共享套餐"
            placeholderTextColor={theme.colors.placeholder}
            maxLength={120}
            style={[
              styles.input,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.surfaceGrouped,
                borderColor: theme.colors.border,
              },
            ]}
          />
        </Field>

        {subscription ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            当前费用 {formatCentsToYuan(subscription.amountCents, subscriptionCurrency)} ·
            修改后将用于后续预测
          </Text>
        ) : null}
        {error ? (
          <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{error}</Text>
        ) : null}
      </View>
    </BottomSheet>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
