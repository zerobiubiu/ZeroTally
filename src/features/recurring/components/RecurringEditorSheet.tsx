/**
 * 周期计划新增与编辑弹窗：
 * 统一承接「固定支出（房租/宽带/订阅）」「弹性月薪」「房贷（等额本息/等额本金）」「信用卡账单/还款日」四种模式。
 */
import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { centsToInputString, parseYuanToCents } from '../../../shared/money/money';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { AccountListPickerView } from '../../accounts/components/AccountListPickerView';
import type { Account } from '../../accounts/types';
import { CategoryPickerView } from '../../categories/components/CategoryPickerView';
import type { Category } from '../../categories/types';
import { isAccountSelectableForTxType } from '../../transactions/rules';
import type {
  MortgageRepaymentMethod,
  RecurringFrequency,
  RecurringPlan,
  RecurringPlanKind,
} from '../types';
import { RecurringEditorFields } from './RecurringEditorFields';

export interface RecurringEditorSheetProps {
  visible: boolean;
  editingPlan: RecurringPlan | null;
  accounts: readonly Account[];
  categories: readonly Category[];
  onClose: () => void;
  onSave: (
    input: Omit<RecurringPlan, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ) => Promise<void>;
}

export function RecurringEditorSheet({
  visible,
  editingPlan,
  accounts,
  categories,
  onClose,
  onSave,
}: RecurringEditorSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetHandle>(null);

  const activeSelectableAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.isSelectable),
    [accounts],
  );
  const expenseAccounts = useMemo(
    () => activeSelectableAccounts.filter((a) => isAccountSelectableForTxType(a, 'expense')),
    [activeSelectableAccounts],
  );
  const incomeAccounts = useMemo(
    () => activeSelectableAccounts.filter((a) => isAccountSelectableForTxType(a, 'income')),
    [activeSelectableAccounts],
  );
  const creditAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.templateType === 'credit'),
    [accounts],
  );
  const expenseCats = useMemo(
    () => categories.filter((c) => !c.isArchived && c.type === 'expense' && c.parentId === null),
    [categories],
  );
  const incomeCats = useMemo(
    () => categories.filter((c) => !c.isArchived && c.type === 'income' && c.parentId === null),
    [categories],
  );

  const [sessionKey, setSessionKey] = useState('');
  const [kind, setKind] = useState<RecurringPlanKind>('fixed_expense');
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [dayText, setDayText] = useState('1');
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [autoPost, setAutoPost] = useState(true);
  const [note, setNote] = useState('');
  const [mortgageMethod, setMortgageMethod] =
    useState<MortgageRepaymentMethod>('equal_installment');
  const [principalText, setPrincipalText] = useState('');
  const [ratePercentText, setRatePercentText] = useState('3.5');
  const [monthsText, setMonthsText] = useState('360');
  const [statementDayText, setStatementDayText] = useState('5');
  const [dueDayText, setDueDayText] = useState('25');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<'main' | 'account' | 'category'>('main');

  const nextSession = visible ? editingPlan?.id ?? '__new__' : '';
  if (visible && nextSession !== sessionKey) {
    setSessionKey(nextSession);
    setStep('main');
    setError(null);
    if (editingPlan) {
      setKind(editingPlan.kind);
      setName(editingPlan.name);
      setFrequency(editingPlan.frequency);
      setDayText(String(editingPlan.dayOfCycle));
      setAmountText(editingPlan.amountCents > 0 ? centsToInputString(editingPlan.amountCents) : '');
      setAccountId(editingPlan.accountId);
      setCategoryId(editingPlan.categoryId);
      setAutoPost(editingPlan.autoPost);
      setNote(editingPlan.note);
      if (editingPlan.mortgage) {
        setMortgageMethod(editingPlan.mortgage.method);
        setPrincipalText(centsToInputString(editingPlan.mortgage.remainingPrincipalCents));
        setRatePercentText((editingPlan.mortgage.annualRateBps / 100).toString());
        setMonthsText(String(editingPlan.mortgage.remainingMonths));
      }
      if (editingPlan.creditCard) {
        setStatementDayText(String(editingPlan.creditCard.statementDay));
        setDueDayText(String(editingPlan.creditCard.dueDay));
      }
    } else {
      setKind('fixed_expense');
      setName('');
      setFrequency('monthly');
      setDayText('1');
      setAmountText('');
      setAccountId(expenseAccounts[0]?.id ?? '');
      setCategoryId(expenseCats[0]?.id ?? null);
      setAutoPost(true);
      setNote('');
      setMortgageMethod('equal_installment');
      setPrincipalText('');
      setRatePercentText('3.5');
      setMonthsText('360');
      setStatementDayText('5');
      setDueDayText('25');
    }
  } else if (!visible && sessionKey !== '') {
    setSessionKey('');
  }

  const handleSwitchKind = (nextKind: RecurringPlanKind) => {
    hapticLight();
    setKind(nextKind);
    setError(null);
    if (nextKind === 'salary') {
      setFrequency('monthly');
      setAutoPost(false);
      setCategoryId(
        incomeCats.find((c) => c.id === 'cat_inc_salary')?.id ?? incomeCats[0]?.id ?? null,
      );
      setAccountId(incomeAccounts[0]?.id ?? '');
    } else if (nextKind === 'mortgage') {
      setFrequency('monthly');
      setAutoPost(false);
      setCategoryId(
        expenseCats.find((c) => c.id === 'cat_exp_housing')?.id ?? expenseCats[0]?.id ?? null,
      );
      setAccountId(expenseAccounts[0]?.id ?? '');
    } else if (nextKind === 'credit_card') {
      setFrequency('monthly');
      setAutoPost(false);
      setCategoryId(null);
      setAccountId(creditAccounts[0]?.id ?? '');
    } else {
      setCategoryId(expenseCats[0]?.id ?? null);
      setAccountId(expenseAccounts[0]?.id ?? '');
    }
  };

  const visibleAccounts = useMemo(() => {
    const base =
      kind === 'credit_card'
        ? creditAccounts
        : kind === 'salary'
          ? incomeAccounts
          : expenseAccounts;
    if (!editingPlan || editingPlan.kind !== kind) {
      return base;
    }
    if (base.some((a) => a.id === editingPlan.accountId)) {
      return base;
    }
    const existing = accounts.find((a) => a.id === editingPlan.accountId);
    return existing ? [existing, ...base] : base;
  }, [accounts, creditAccounts, editingPlan, expenseAccounts, incomeAccounts, kind]);

  const handleSubmit = async () => {
    if (saving) {
      return;
    }
    setError(null);
    if (!name.trim()) {
      hapticWarning();
      setError('请输入计划名称');
      return;
    }
    if (!accountId) {
      hapticWarning();
      setError(kind === 'credit_card' ? '请先创建信用账户' : '请选择关联账户');
      return;
    }

    const parsedDay = Number.parseInt(dayText, 10);
    const maxDay = frequency === 'weekly' && kind === 'fixed_expense' ? 7 : 28;
    const safeDay = Number.isInteger(parsedDay) ? Math.max(1, Math.min(maxDay, parsedDay)) : 1;

    let amountCents = 0;
    let mortgage: RecurringPlan['mortgage'];
    let creditCard: RecurringPlan['creditCard'];

    if (kind === 'fixed_expense' || kind === 'salary') {
      const parsedAmount = parseYuanToCents(amountText);
      if (parsedAmount === null || parsedAmount <= 0) {
        hapticWarning();
        setError(kind === 'salary' ? '请输入有效的基准月薪（元）' : '请输入有效的周期金额（元）');
        return;
      }
      amountCents = parsedAmount;
    } else if (kind === 'mortgage') {
      const parsedPrincipal = parseYuanToCents(principalText);
      const parsedRate = Number.parseFloat(ratePercentText);
      const parsedMonths = Number.parseInt(monthsText, 10);
      if (parsedPrincipal === null || parsedPrincipal <= 0) {
        hapticWarning();
        setError('请输入有效的剩余贷款本金（元）');
        return;
      }
      if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 30) {
        hapticWarning();
        setError('请输入 0~30 之间的年利率（%）');
        return;
      }
      if (!Number.isInteger(parsedMonths) || parsedMonths < 1 || parsedMonths > 600) {
        hapticWarning();
        setError('剩余期数须在 1~600 期之间');
        return;
      }
      mortgage = {
        method: mortgageMethod,
        originalPrincipalCents: editingPlan?.mortgage?.originalPrincipalCents ?? parsedPrincipal,
        remainingPrincipalCents: parsedPrincipal,
        annualRateBps: Math.round(parsedRate * 100),
        totalMonths: editingPlan?.mortgage?.totalMonths ?? parsedMonths,
        remainingMonths: parsedMonths,
        lastPaymentDate: editingPlan?.mortgage?.lastPaymentDate,
        rateAdjustments: editingPlan?.mortgage?.rateAdjustments,
        planHistory: editingPlan?.mortgage?.planHistory,
      };
    } else if (kind === 'credit_card') {
      const st = Number.parseInt(statementDayText, 10);
      const due = Number.parseInt(dueDayText, 10);
      if (
        !Number.isInteger(st) ||
        st < 1 ||
        st > 28 ||
        !Number.isInteger(due) ||
        due < 1 ||
        due > 28
      ) {
        hapticWarning();
        setError('账单日与还款日均须为 1~28 之间的整数');
        return;
      }
      creditCard = { statementDay: st, dueDay: due };
    }

    Keyboard.dismiss();
    setSaving(true);
    try {
      await onSave({
        id: editingPlan?.id,
        name: name.trim(),
        kind,
        frequency: kind === 'fixed_expense' ? frequency : 'monthly',
        dayOfCycle: kind === 'credit_card' ? (creditCard?.dueDay ?? 25) : safeDay,
        amountCents,
        accountId,
        categoryId: kind === 'credit_card' ? null : categoryId,
        autoPost: kind === 'credit_card' ? false : autoPost,
        enabled: editingPlan?.enabled ?? true,
        lastPostedPeriod: editingPlan?.lastPostedPeriod ?? null,
        lastPostedDate: editingPlan?.lastPostedDate ?? null,
        note: note.trim(),
        mortgage,
        creditCard,
      });
      hapticSuccess();
      sheetRef.current?.dismiss();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const selectedAccount = useMemo(
    () => visibleAccounts.find((a) => a.id === accountId) ?? null,
    [accountId, visibleAccounts],
  );
  const selectedCategory = useMemo(
    () => (categoryId ? (categories.find((c) => c.id === categoryId) ?? null) : null),
    [categories, categoryId],
  );
  const categoryType: 'income' | 'expense' = kind === 'salary' ? 'income' : 'expense';
  const accountLabel =
    kind === 'credit_card'
      ? '绑定信用账户'
      : kind === 'salary'
        ? '发薪入账账户'
        : '扣款账户';
  const isPickerStep = step !== 'main';

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      onHardwareBack={() => {
        if (isPickerStep) {
          setStep('main');
          return true;
        }
        return false;
      }}
      title={isPickerStep ? undefined : editingPlan ? '编辑周期计划' : '新增周期计划'}
      backdropLabel="关闭周期计划编辑"
      expandable={false}
      scrollable={!isPickerStep}
      dragHandleOnly={isPickerStep}
      scrollMaxHeight={520}
      avoidKeyboard={!isPickerStep}
      includeBottomInset={isPickerStep}
      contentContainerStyle={isPickerStep ? undefined : { padding: 16, gap: 14 }}
      footer={
        isPickerStep ? undefined : (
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
              onPress={() => sheetRef.current?.dismiss()}
              disabled={saving}
              style={styles.flex}
            />
            <Button
              label="保存计划"
              onPress={() => void handleSubmit()}
              loading={saving}
              style={styles.flex}
            />
          </View>
        )
      }
    >
      {step === 'account' ? (
        <AccountListPickerView
          accounts={visibleAccounts}
          selectedAccountId={accountId}
          title={`选择${accountLabel}`}
          backLabel="返回"
          onSelect={(nextId) => {
            setAccountId(nextId);
            setStep('main');
          }}
          onBack={() => setStep('main')}
        />
      ) : step === 'category' ? (
        <CategoryPickerView
          type={categoryType}
          categories={categories}
          selectedCategoryId={categoryId}
          title={categoryType === 'income' ? '选择收入分类' : '选择支出分类'}
          backLabel="返回"
          onConfirm={(nextId) => {
            setCategoryId(nextId);
            setStep('main');
          }}
          onBack={() => setStep('main')}
        />
      ) : (
        <RecurringEditorFields
          isEditing={Boolean(editingPlan)}
          kind={kind}
          name={name}
          frequency={frequency}
          dayText={dayText}
          amountText={amountText}
          mortgageMethod={mortgageMethod}
          principalText={principalText}
          ratePercentText={ratePercentText}
          monthsText={monthsText}
          statementDayText={statementDayText}
          dueDayText={dueDayText}
          accountLabel={accountLabel}
          selectedAccount={selectedAccount}
          selectedCategory={selectedCategory}
          categories={categories}
          categoryId={categoryId}
          autoPost={autoPost}
          note={note}
          error={error}
          onSwitchKind={handleSwitchKind}
          onChangeName={setName}
          onChangeFrequency={setFrequency}
          onChangeDayText={setDayText}
          onChangeAmountText={setAmountText}
          onChangeMortgageMethod={setMortgageMethod}
          onChangePrincipalText={setPrincipalText}
          onChangeRatePercentText={setRatePercentText}
          onChangeMonthsText={setMonthsText}
          onChangeStatementDayText={setStatementDayText}
          onChangeDueDayText={setDueDayText}
          onOpenAccountPicker={() => setStep('account')}
          onOpenCategoryPicker={() => setStep('category')}
          onChangeAutoPost={setAutoPost}
          onChangeNote={setNote}
        />
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
});
