/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（占位提示默认金额的退款输入框 + 底部唯一主按钮「确认退款 / 保存修改」）、次（原支出概览、退款入账账户与日期）、弱（备注输入与关闭按钮）
 * - 金额输入策略：默认全额（或编辑态原金额）以浅色占位提示展示而不占用输入框，留空直接提交即沿用默认金额，点击输入直接覆盖无需先删数字；输入完成后自动规整合法性（.5->0.5、去多余前导零、直接截断超两位小数、仅校验 > 0 不限上限）
 * - 交互形态：基于统一 BottomSheet（内置软键盘避让 + 顶部抓手/标题栏随时跟手下拉关闭），日期选择器平级挂载避免 Android 嵌套 Modal
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../../../db/database-context';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { getTodayIsoDate, shiftIsoDate } from '../../../shared/date/date';
import { hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { formatCentsPlain, normalizePositiveAmountInput } from '../../../shared/money/money';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { AccountListPickerView } from '../../accounts/components/AccountListPickerView';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../../accounts/rules/account-order-rules';
import { listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { countAccountUsage } from '../../accounts/usage-query';
import { isAccountSelectableForTxType } from '../rules';
import {
  createRefundTransaction,
  getTransactionById,
  updateRefundTransaction,
} from '../service';
import type { TransactionListItem } from '../types';
import { DatePickerSheet } from './DatePickerSheet';
import { RefundSheetForm } from './RefundSheetForm';

export type RefundSheetTarget =
  | { mode: 'create'; expense: TransactionListItem }
  | { mode: 'edit'; refund: TransactionListItem };

interface RefundSheetProps {
  target: RefundSheetTarget | null;
  onClose: () => void;
  onSaved: () => void;
}

export function RefundSheet({
  target,
  onClose,
  onSaved,
}: RefundSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();
  const sheetRef = useRef<BottomSheetHandle>(null);

  const [cachedTarget, setCachedTarget] = useState<RefundSheetTarget | null>(target);
  if (target && target !== cachedTarget) {
    setCachedTarget(target);
  }

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [originalExpense, setOriginalExpense] = useState<TransactionListItem | null>(null);
  /** 留空提交时沿用的默认金额（新建为剩余全额，编辑为原退款额；若无剩余则 0 需手动输入） */
  const [defaultAmountCents, setDefaultAmountCents] = useState(0);
  const [amountInput, setAmountInput] = useState('');
  const [accountId, setAccountId] = useState('');
  const [occurredOn, setOccurredOn] = useState(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});
  const [step, setStep] = useState<'main' | 'account'>('main');

  const visible = target !== null;
  const [prevVisible, setPrevVisible] = useState(false);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setStep('main');
    }
  }

  useEffect(() => {
    if (!target) {
      return;
    }
    let active = true;
    void (async () => {
      const [allAccounts, resolvedOriginal, usage] = await Promise.all([
        listAccounts(db, { includeArchived: true }),
        target.mode === 'create'
          ? getTransactionById(db, target.expense.id)
          : target.refund.refundOfId
            ? getTransactionById(db, target.refund.refundOfId)
            : Promise.resolve(null),
        countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
      ]);
      if (!active) {
        return;
      }

      const currentRefundAccountId = target.mode === 'edit' ? target.refund.accountId : null;
      const originalCurrency = normalizeCurrencyCode(
        resolvedOriginal?.currency ??
          resolvedOriginal?.accountCurrency ??
          (target.mode === 'create'
            ? (target.expense.currency ?? target.expense.accountCurrency)
            : (target.refund.currency ?? target.refund.accountCurrency))
      );
      // 退款为收入性质：投资理财可入账，debt/lent 虚拟账户剔除；退款入账账户必须与原支出同币种
      const visibleAccounts = allAccounts.filter(
        (acc) =>
          ((!acc.isArchived && acc.isSelectable) || acc.id === currentRefundAccountId) &&
          (isAccountSelectableForTxType(acc, 'refund') || acc.id === currentRefundAccountId) &&
          (acc.id === currentRefundAccountId ||
            normalizeCurrencyCode(acc.currency) === originalCurrency)
      );
      setAccounts(visibleAccounts);
      setAccountUsage(usage);
      setOriginalExpense(resolvedOriginal);
      setError(null);
      // 始终不预填文本，改以浅色占位提示展示默认金额，直接输入即可无需手动删除
      setAmountInput('');

      if (target.mode === 'create') {
        const exp = resolvedOriginal ?? target.expense;
        const remaining = Math.max(0, exp.amountCents - exp.refundedCents);
        setDefaultAmountCents(remaining);
        const defaultAcc =
          visibleAccounts.find((a) => a.id === exp.accountId)?.id ?? visibleAccounts[0]?.id ?? '';
        setAccountId(defaultAcc);
        setOccurredOn(getTodayIsoDate());
        setNote('');
      } else {
        const ref = target.refund;
        setDefaultAmountCents(ref.amountCents);
        setAccountId(ref.accountId);
        setOccurredOn(ref.occurredOn);
        setNote(ref.note);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, target]);

  // 退回账户条顺序 = 近 90 天常用度 + 手动 sortOrder（只改呈现顺序，默认选中推导不动）
  const orderedAccounts = orderAccountsForRecording(accounts, accountUsage);

  const activeTarget = target ?? cachedTarget;
  if (!activeTarget) {
    return null;
  }

  const todayIso = getTodayIsoDate();
  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const isEdit = activeTarget.mode === 'edit';
  const selectedAccount = orderedAccounts.find((a) => a.id === accountId) ?? null;
  const editRefund = activeTarget.mode === 'edit' ? activeTarget.refund : null;
  const currency: CurrencyCode = normalizeCurrencyCode(
    selectedAccount?.currency ??
      originalExpense?.currency ??
      originalExpense?.accountCurrency ??
      editRefund?.currency ??
      editRefund?.accountCurrency
  );
  const amountPlaceholder =
    defaultAmountCents > 0 ? formatCentsPlain(defaultAmountCents, false, currency) : '输入金额';
  const selectedAccountName = selectedAccount?.name ?? null;

  const originalTitle = originalExpense
    ? originalExpense.categoryParentName
      ? `${originalExpense.categoryParentName} · ${originalExpense.categoryName ?? ''}`
      : (originalExpense.categoryName ?? '支出')
    : '支出';

  /** 输入完成后自动规整（.5->0.5、去多余前导零、截断超两位小数）并校验是否 > 0 */
  const handleAmountFinishEditing = () => {
    const result = normalizePositiveAmountInput(amountInput, currency);
    if (result.kind === 'empty') {
      if (amountInput.length > 0) {
        setAmountInput('');
      }
      setError(null);
      return;
    }
    if (result.kind === 'valid') {
      if (result.normalized !== amountInput) {
        setAmountInput(result.normalized);
      }
      setError(null);
      return;
    }
    hapticWarning();
    setError(result.reason);
  };

  const handleSubmit = async () => {
    setError(null);
    const parsed = normalizePositiveAmountInput(amountInput, currency);

    let amountCents: number;
    if (parsed.kind === 'invalid') {
      hapticWarning();
      setError(parsed.reason);
      return;
    }
    if (parsed.kind === 'valid') {
      if (parsed.normalized !== amountInput) {
        setAmountInput(parsed.normalized);
      }
      amountCents = parsed.cents;
    } else if (defaultAmountCents > 0) {
      amountCents = defaultAmountCents;
    } else {
      hapticWarning();
      setError('请输入大于 0 的正数金额');
      return;
    }

    if (!accountId) {
      hapticWarning();
      setError('请选择退款入账账户');
      return;
    }

    setSaving(true);
    try {
      if (activeTarget.mode === 'create') {
        await createRefundTransaction(db, {
          originalTransactionId: activeTarget.expense.id,
          amountCents,
          accountId,
          occurredOn,
          note,
        });
      } else {
        await updateRefundTransaction(db, activeTarget.refund.id, {
          amountCents,
          accountId,
          occurredOn,
          note,
        });
      }

      hapticSuccess();
      notifyChange();
      onSaved();
      sheetRef.current?.dismiss();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '退款保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <BottomSheet
        ref={sheetRef}
        visible={visible}
        onClose={onClose}
        onHardwareBack={() => {
          if (step === 'account') {
            setStep('main');
            return true;
          }
          return false;
        }}
        title={step === 'account' ? undefined : isEdit ? '编辑退款' : '记录退款'}
        backdropLabel="关闭退款弹窗"
        expandable={step !== 'account'}
        collapsedRatio={0.68}
        scrollable={step !== 'account'}
        dragHandleOnly={step === 'account'}
        avoidKeyboard={step !== 'account'}
        includeBottomInset={step === 'account'}
        contentContainerStyle={step === 'account' ? undefined : { padding: theme.spacing.lg }}
        footer={
          step === 'account' ? undefined : (
            <View
              style={[
                styles.footerBar,
                {
                  borderTopColor: theme.colors.border,
                  borderTopWidth: theme.borderWidth.hairline,
                  paddingHorizontal: theme.spacing.lg,
                  paddingTop: theme.spacing.md,
                  paddingBottom: Math.max(insets.bottom, theme.spacing.lg),
                },
              ]}
            >
              <Button
                label={isEdit ? '保存修改' : '确认退款'}
                onPress={() => void handleSubmit()}
                loading={saving}
                disabled={saving}
              />
            </View>
          )
        }
      >
        {step === 'account' ? (
          <AccountListPickerView
            accounts={orderedAccounts}
            selectedAccountId={accountId}
            title="选择退回账户"
            backLabel="返回"
            onSelect={(nextId) => {
              setAccountId(nextId);
              setStep('main');
            }}
            onBack={() => setStep('main')}
          />
        ) : (
          <RefundSheetForm
            isEdit={isEdit}
            currency={currency}
            originalExpense={originalExpense}
            originalTitle={originalTitle}
            defaultAmountCents={defaultAmountCents}
            amountInput={amountInput}
            amountPlaceholder={amountPlaceholder}
            selectedAccountName={selectedAccountName}
            occurredOn={occurredOn}
            todayIso={todayIso}
            yesterdayIso={yesterdayIso}
            note={note}
            error={error}
            onChangeAmountInput={(next) => {
              setAmountInput(next);
              if (error) {
                setError(null);
              }
            }}
            onClearAmountInput={() => {
              setAmountInput('');
              setError(null);
            }}
            onFinishAmountEditing={handleAmountFinishEditing}
            onOpenAccountPicker={() => setStep('account')}
            onSelectDate={setOccurredOn}
            onOpenDatePicker={() => setDateSheetOpen(true)}
            onChangeNote={setNote}
          />
        )}
      </BottomSheet>

      <DatePickerSheet
        visible={visible && dateSheetOpen}
        selectedDate={occurredOn}
        onSelect={(iso) => setOccurredOn(iso)}
        onClose={() => setDateSheetOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerBar: {},
});
