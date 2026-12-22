/**
 * 周期计划新增与编辑弹窗：
 * 统一承接「固定支出（房租/宽带/订阅）」「弹性月薪」「房贷（等额本息/等额本金）」「信用卡账单/还款日」四种模式。
 */
import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  normalizeCurrencyCode,
  truncateExcessCurrencyDecimals,
} from '../../../shared/currency/currency';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { centsToInputString, parseYuanToCents } from '../../../shared/money/money';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { AccountListPickerView } from '../../accounts/components/AccountListPickerView';
import type { Account } from '../../accounts/types';
import { CategoryPickerView } from '../../categories/components/CategoryPickerView';
import type { Category } from '../../categories/types';
import { useCurrency } from '../../currency';
import { isAccountSelectableForTxType } from '../../transactions/rules';
import { normalizeDeductAccountIds } from '../deduct-order-rules';
import type {
  MortgageRepaymentMethod,
  RecurringDeductMode,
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
  const { baseCurrency } = useCurrency();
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
  const [deductMode, setDeductMode] = useState<RecurringDeductMode>('single');
  const [deductAccountIds, setDeductAccountIds] = useState<string[]>([]);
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
  const [step, setStep] = useState<'main' | 'account' | 'deduct_add' | 'category'>('main');

  const nextSession = visible ? editingPlan?.id ?? '__new__' : '';
  if (visible && nextSession !== sessionKey) {
    setSessionKey(nextSession);
    setStep('main');
    setError(null);
    if (editingPlan) {
      const editingCurrency = normalizeCurrencyCode(
        accounts.find((a) => a.id === editingPlan.accountId)?.currency ?? baseCurrency
      );
      setKind(editingPlan.kind);
      setName(editingPlan.name);
      setFrequency(editingPlan.frequency);
      setDayText(String(editingPlan.dayOfCycle));
      setAmountText(
        editingPlan.amountCents > 0
          ? centsToInputString(editingPlan.amountCents, editingCurrency)
          : ''
      );
      setAccountId(editingPlan.accountId);
      const nextMode: RecurringDeductMode =
        editingPlan.kind === 'fixed_expense' || editingPlan.kind === 'mortgage'
          ? editingPlan.deductMode === 'ordered'
            ? 'ordered'
            : editingPlan.deductMode === 'manual'
              ? 'manual'
              : 'single'
          : 'single';
      setDeductMode(nextMode);
      setDeductAccountIds(
        nextMode === 'manual'
          ? []
          : normalizeDeductAccountIds(editingPlan.deductAccountIds, editingPlan.accountId)
      );
      setCategoryId(editingPlan.categoryId);
      setAutoPost(nextMode === 'manual' ? false : editingPlan.autoPost);
      setNote(editingPlan.note);
      if (editingPlan.mortgage) {
        setMortgageMethod(editingPlan.mortgage.method);
        setPrincipalText(
          centsToInputString(editingPlan.mortgage.remainingPrincipalCents, editingCurrency)
        );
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
      const firstExpenseId = expenseAccounts[0]?.id ?? '';
      setAccountId(firstExpenseId);
      setDeductMode('single');
      setDeductAccountIds(firstExpenseId ? [firstExpenseId] : []);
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
      setDeductMode('single');
      setCategoryId(
        incomeCats.find((c) => c.id === 'cat_inc_salary')?.id ?? incomeCats[0]?.id ?? null,
      );
      const nextId = incomeAccounts[0]?.id ?? '';
      setAccountId(nextId);
      setDeductAccountIds(nextId ? [nextId] : []);
    } else if (nextKind === 'mortgage') {
      setFrequency('monthly');
      setAutoPost(false);
      setCategoryId(
        expenseCats.find((c) => c.id === 'cat_exp_housing')?.id ?? expenseCats[0]?.id ?? null,
      );
      const nextId = expenseAccounts[0]?.id ?? '';
      setAccountId(nextId);
      setDeductAccountIds(nextId ? [nextId] : []);
    } else if (nextKind === 'credit_card') {
      setFrequency('monthly');
      setAutoPost(false);
      setDeductMode('single');
      setCategoryId(null);
      const nextId = creditAccounts[0]?.id ?? '';
      setAccountId(nextId);
      setDeductAccountIds(nextId ? [nextId] : []);
    } else {
      setCategoryId(expenseCats[0]?.id ?? null);
      const nextId = expenseAccounts[0]?.id ?? '';
      setAccountId(nextId);
      setDeductAccountIds(nextId ? [nextId] : []);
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
    const supportsOrdered = kind === 'fixed_expense' || kind === 'mortgage';
    const isManualDeduct = supportsOrdered && deductMode === 'manual';
    const effectiveOrderedIds = normalizeDeductAccountIds(deductAccountIds, accountId);
    const submitAccountId = isManualDeduct
      ? ''
      : supportsOrdered && deductMode === 'ordered'
        ? (effectiveOrderedIds[0] ?? '')
        : accountId;
    if (!isManualDeduct && !submitAccountId) {
      hapticWarning();
      setError(kind === 'credit_card' ? '请先创建信用账户' : '请选择关联账户');
      return;
    }

    const parsedDay = Number.parseInt(dayText, 10);
    const maxDay = frequency === 'weekly' && kind === 'fixed_expense' ? 7 : 28;
    const safeDay = Number.isInteger(parsedDay) ? Math.max(1, Math.min(maxDay, parsedDay)) : 1;

    const submitCurrency = isManualDeduct
      ? baseCurrency
      : normalizeCurrencyCode(
          accounts.find((a) => a.id === submitAccountId)?.currency ?? baseCurrency
        );
    let amountCents = 0;
    let mortgage: RecurringPlan['mortgage'];
    let creditCard: RecurringPlan['creditCard'];

    if (kind === 'fixed_expense' || kind === 'salary') {
      const parsedAmount = parseYuanToCents(amountText, submitCurrency);
      if (parsedAmount === null || parsedAmount <= 0) {
        hapticWarning();
        setError(
          kind === 'salary'
            ? `请输入有效的基准月薪（${submitCurrency}）`
            : `请输入有效的周期金额（${submitCurrency}）`
        );
        return;
      }
      amountCents = parsedAmount;
    } else if (kind === 'mortgage') {
      const parsedPrincipal = parseYuanToCents(principalText, submitCurrency);
      const parsedRate = Number.parseFloat(ratePercentText);
      const parsedMonths = Number.parseInt(monthsText, 10);
      if (parsedPrincipal === null || parsedPrincipal <= 0) {
        hapticWarning();
        setError(`请输入有效的剩余贷款本金（${submitCurrency}）`);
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
        accountId: submitAccountId,
        deductMode: supportsOrdered ? deductMode : undefined,
        deductAccountIds:
          supportsOrdered && deductMode === 'ordered' ? effectiveOrderedIds : undefined,
        categoryId: kind === 'credit_card' ? null : categoryId,
        autoPost: kind === 'credit_card' || isManualDeduct ? false : autoPost,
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
  const orderedAccounts = useMemo(() => {
    const ids = normalizeDeductAccountIds(deductAccountIds, accountId);
    const map = new Map(accounts.map((a) => [a.id, a]));
    return ids.map((id) => map.get(id)).filter((a): a is Account => Boolean(a));
  }, [accountId, accounts, deductAccountIds]);
  const fallbackCandidates = useMemo(() => {
    const usedIds = new Set(normalizeDeductAccountIds(deductAccountIds, accountId));
    const targetCurrency = normalizeCurrencyCode(
      (orderedAccounts[0] ?? selectedAccount)?.currency ?? baseCurrency
    );
    return expenseAccounts.filter(
      (acc) => !usedIds.has(acc.id) && normalizeCurrencyCode(acc.currency) === targetCurrency
    );
  }, [accountId, baseCurrency, deductAccountIds, expenseAccounts, orderedAccounts, selectedAccount]);
  const handleChangeDeductMode = (nextMode: RecurringDeductMode) => {
    setDeductMode(nextMode);
    if (nextMode === 'manual') {
      setAutoPost(false);
      return;
    }
    const fallbackId = accountId || expenseAccounts[0]?.id || '';
    if (nextMode === 'ordered') {
      const normalized = normalizeDeductAccountIds(deductAccountIds, fallbackId);
      setDeductAccountIds(normalized);
      if (normalized[0]) setAccountId(normalized[0]);
    } else if (!accountId && fallbackId) {
      setAccountId(fallbackId);
      setDeductAccountIds([fallbackId]);
    }
  };
  const handleMoveDeductAccount = (index: number, direction: -1 | 1) => {
    const current = normalizeDeductAccountIds(deductAccountIds, accountId);
    const target = index + direction;
    if (target < 0 || target >= current.length) return;
    const next = [...current];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved!);
    setDeductAccountIds(next);
    if (next[0]) setAccountId(next[0]);
  };
  const handleRemoveDeductAccount = (index: number) => {
    const current = normalizeDeductAccountIds(deductAccountIds, accountId);
    if (current.length <= 1) return;
    const next = current.filter((_, idx) => idx !== index);
    setDeductAccountIds(next);
    if (next[0]) setAccountId(next[0]);
  };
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
            setDeductAccountIds([nextId]);
            const nextCurrency = normalizeCurrencyCode(
              accounts.find((a) => a.id === nextId)?.currency
            );
            setAmountText((prev) => truncateExcessCurrencyDecimals(prev, nextCurrency));
            setPrincipalText((prev) => truncateExcessCurrencyDecimals(prev, nextCurrency));
            setStep('main');
          }}
          onBack={() => setStep('main')}
        />
      ) : step === 'deduct_add' ? (
        <AccountListPickerView
          accounts={fallbackCandidates}
          selectedAccountId={null}
          title="添加备选扣款账户"
          emptyText="暂无可添加的同币种账户"
          backLabel="返回"
          onSelect={(nextId) => {
            const next = normalizeDeductAccountIds(
              [...normalizeDeductAccountIds(deductAccountIds, accountId), nextId],
              accountId
            );
            setDeductAccountIds(next);
            if (next[0]) setAccountId(next[0]);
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
          baseCurrency={baseCurrency}
          deductMode={deductMode}
          orderedAccounts={orderedAccounts}
          canAddFallbackAccount={fallbackCandidates.length > 0}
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
          onChangeDeductMode={handleChangeDeductMode}
          onOpenAccountPicker={() => setStep('account')}
          onOpenAddFallbackPicker={() => setStep('deduct_add')}
          onMoveDeductAccount={handleMoveDeductAccount}
          onRemoveDeductAccount={handleRemoveDeductAccount}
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
