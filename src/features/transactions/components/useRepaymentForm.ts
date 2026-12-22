/**
 * 信用/负债还款页面表单状态与业务编排 Hook：
 * - 统一承载初始化读取、多货币交叉汇率计算、账期模式切换、还款金额与手续费双输入焦点（复用底部 RecordKeypad）、校验、原子保存与删除；
 * - 保持 app/repayment.tsx 作为薄路由装配壳，不直接触碰 SQLite 或仓储细节。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import {
  convertMinorUnits,
  crossRateFromRatesPerBase,
  formatExchangeRate,
  getCurrencyDecimals,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { getTodayIsoDate, isValidIsoDate } from '../../../shared/date/date';
import {
  hapticLight,
  hapticMedium,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import { formatCentsPlain, MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import { describeAccountBalance } from '../../accounts/rules';
import { orderAccountsForRecording } from '../../accounts/rules/account-order-rules';
import type { Account } from '../../accounts/types';
import { useCurrency } from '../../currency';
import {
  applyAmountKey,
  evaluateAmountExpression,
  hasPendingOperation,
  sanitizeAmountExpressionForCurrency,
  type AmountKey,
} from '../amount-expression';
import {
  createRepaymentTransaction,
  deleteTransaction,
  updateRepaymentTransaction,
  type CreditCycle,
} from '../service';
import type { TransactionListItem } from '../types';
import {
  DIRECT_REPAYMENT_OPTION_ID,
  loadRepaymentBootstrap,
} from './repayment-bootstrap';
import { resolveRepaymentSubmission } from './useRecordBootstrap';

export type RepayMode = 'full' | 'cycle' | 'advance';
export type RepaymentActiveInput = 'amount' | 'fee';

function impliedCrossRate(
  liabilityMinor: number,
  liabilityCurrency: CurrencyCode,
  sourceMinor: number,
  sourceCurrency: CurrencyCode
): number | null {
  if (liabilityMinor <= 0 || sourceMinor <= 0) return null;
  const liabilityMajor = liabilityMinor / 10 ** getCurrencyDecimals(liabilityCurrency);
  const sourceMajor = sourceMinor / 10 ** getCurrencyDecimals(sourceCurrency);
  if (liabilityMajor <= 0) return null;
  const rate = sourceMajor / liabilityMajor;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export interface UseRepaymentFormParams {
  editId?: string;
  paramLiabilityId?: string;
  paramStatementDate?: string;
  onComplete: () => void;
}

export function useRepaymentForm({
  editId,
  paramLiabilityId,
  paramStatementDate,
  onComplete,
}: UseRepaymentFormParams) {
  const { db, revision, notifyChange } = useDatabase();
  const { baseCurrency, effectiveRates } = useCurrency();
  const isEditing = Boolean(editId);

  const [liabilityAccount, setLiabilityAccount] = useState<Account | null>(null);
  const [assetAccounts, setAssetAccounts] = useState<Account[]>([]);
  const [editingItem, setEditingItem] = useState<TransactionListItem | null>(null);
  const [defaultAmountCents, setDefaultAmountCents] = useState(0);
  const [amountExpr, setAmountExpr] = useState('');
  const [feeInput, setFeeInput] = useState('');
  const [activeInput, setActiveInput] = useState<RepaymentActiveInput>('amount');
  const [selectedSourceId, setSelectedSourceId] = useState<string>(DIRECT_REPAYMENT_OPTION_ID);
  const [occurredOn, setOccurredOn] = useState(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rateOverride, setRateOverride] = useState<number | null>(null);
  const [repayMode, setRepayMode] = useState<RepayMode>('full');
  const [cycleOptions, setCycleOptions] = useState<CreditCycle[]>([]);
  const [selectedCycleDate, setSelectedCycleDate] = useState<string | null>(null);
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>({});

  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [rateSheetOpen, setRateSheetOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const initKey = `${editId ?? ''}|${paramLiabilityId ?? ''}|${paramStatementDate ?? ''}`;
    const isFirstInit = initializedKeyRef.current !== initKey;

    void loadRepaymentBootstrap(db, {
      editId,
      paramLiabilityId,
      paramStatementDate,
      isFirstInit,
    }).then((res) => {
      if (!active) return;
      setLiabilityAccount(res.liabilityAccount);
      setAssetAccounts(res.selectableAssets);
      setEditingItem(res.editingItem);
      setUsageCounts(res.usageCounts);
      setCycleOptions(res.cycleOptions);

      if (isFirstInit && res.initialFields) {
        initializedKeyRef.current = initKey;
        setFormError(null);
        setAmountExpr('');
        setActiveInput('amount');
        setRateSheetOpen(false);
        const initEditing = res.editingItem;
        const initLiabilityCurrency: CurrencyCode = normalizeCurrencyCode(
          res.liabilityAccount?.currency ??
            initEditing?.currency ??
            initEditing?.accountCurrency
        );
        const initSourceAccount = initEditing?.toAccountId
          ? res.selectableAssets.find((acc) => acc.id === initEditing.toAccountId)
          : null;
        const initSourceCurrency: CurrencyCode = normalizeCurrencyCode(
          initSourceAccount?.currency ?? initEditing?.toAccountCurrency ?? initLiabilityCurrency
        );
        if (
          initEditing?.type === 'repayment' &&
          initEditing.toAccountId &&
          initLiabilityCurrency !== initSourceCurrency
        ) {
          setRateOverride(
            impliedCrossRate(
              initEditing.amountCents,
              initLiabilityCurrency,
              initEditing.toAmountMinor ?? initEditing.amountCents,
              initSourceCurrency
            )
          );
        } else {
          setRateOverride(null);
        }
        if (res.initialFields.repayMode) setRepayMode(res.initialFields.repayMode);
        if (res.initialFields.selectedCycleDate !== undefined) {
          setSelectedCycleDate(res.initialFields.selectedCycleDate);
        }
        setDefaultAmountCents(res.initialFields.defaultAmountCents);
        setSelectedSourceId(res.initialFields.selectedSourceId);
        setOccurredOn(res.initialFields.occurredOn);
        setNote(res.initialFields.note);
        setFeeInput(res.initialFields.feeInput);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [db, editId, paramLiabilityId, paramStatementDate, revision]);

  const isDirectRepayment = selectedSourceId === DIRECT_REPAYMENT_OPTION_ID;
  const selectedSourceAccount = useMemo(
    () =>
      isDirectRepayment ? null : (assetAccounts.find((acc) => acc.id === selectedSourceId) ?? null),
    [assetAccounts, isDirectRepayment, selectedSourceId]
  );
  const orderedAssetAccounts = useMemo(
    () => orderAccountsForRecording(assetAccounts, usageCounts),
    [assetAccounts, usageCounts]
  );

  const liabilityCurrency: CurrencyCode = normalizeCurrencyCode(
    liabilityAccount?.currency ?? editingItem?.currency ?? editingItem?.accountCurrency
  );
  const sourceCurrency: CurrencyCode = normalizeCurrencyCode(
    selectedSourceAccount?.currency ?? liabilityCurrency
  );
  const isCrossCurrency = !isDirectRepayment && liabilityCurrency !== sourceCurrency;
  const autoCrossRate = useMemo(
    () =>
      crossRateFromRatesPerBase(effectiveRates, baseCurrency, liabilityCurrency, sourceCurrency),
    [effectiveRates, baseCurrency, liabilityCurrency, sourceCurrency]
  );
  const resolvedCrossRate = isCrossCurrency ? (rateOverride ?? autoCrossRate) : 1;
  const rateHint =
    isCrossCurrency && selectedSourceAccount
      ? resolvedCrossRate
        ? `1 ${liabilityCurrency} = ${formatExchangeRate(resolvedCrossRate)} ${sourceCurrency}`
        : `缺少 ${liabilityCurrency}→${sourceCurrency} 汇率`
      : null;

  const hasBillingCycles =
    liabilityAccount?.templateType === 'credit' &&
    liabilityAccount.statementDay !== null &&
    cycleOptions.length > 0;
  const totalDebtCents =
    liabilityAccount && liabilityAccount.balanceCents < 0
      ? Math.abs(liabilityAccount.balanceCents)
      : 0;
  const selectedCycleIndex = selectedCycleDate
    ? cycleOptions.findIndex((o) => o.statementDate === selectedCycleDate)
    : -1;
  const selectedCycle = selectedCycleIndex >= 0 ? cycleOptions[selectedCycleIndex]! : null;
  const canGoPrevCycle = selectedCycleIndex > 0;
  const canGoNextCycle = selectedCycleIndex >= 0 && selectedCycleIndex < cycleOptions.length - 1;

  const evaluatedTypedCents = useMemo(
    () => evaluateAmountExpression(amountExpr, liabilityCurrency),
    [amountExpr, liabilityCurrency]
  );
  const pendingOp = hasPendingOperation(amountExpr);
  const effectivePreviewCents =
    amountExpr.trim().length > 0
      ? evaluatedTypedCents !== null && evaluatedTypedCents > 0
        ? evaluatedTypedCents
        : 0
      : defaultAmountCents;
  const effectiveSourceDeductionCents = useMemo(() => {
    if (!isCrossCurrency || !selectedSourceAccount || effectivePreviewCents <= 0) return null;
    if (!resolvedCrossRate) return null;
    return convertMinorUnits(
      effectivePreviewCents,
      liabilityCurrency,
      sourceCurrency,
      resolvedCrossRate
    );
  }, [
    isCrossCurrency,
    selectedSourceAccount,
    effectivePreviewCents,
    resolvedCrossRate,
    liabilityCurrency,
    sourceCurrency,
  ]);

  const feePendingOp = hasPendingOperation(feeInput);
  const evaluatedFeeCents = useMemo(
    () => (feeInput.trim() ? evaluateAmountExpression(feeInput.trim(), sourceCurrency) : null),
    [feeInput, sourceCurrency]
  );

  const liabilityCurrentBal = useMemo(
    () => (liabilityAccount ? describeAccountBalance(liabilityAccount) : null),
    [liabilityAccount]
  );
  const projectedLiabilityNetCents =
    liabilityAccount && effectivePreviewCents > 0 && !isEditing
      ? liabilityAccount.balanceCents + effectivePreviewCents
      : null;
  const liabilityProjectedBal = useMemo(
    () =>
      liabilityAccount && projectedLiabilityNetCents !== null
        ? describeAccountBalance({ ...liabilityAccount, balanceCents: projectedLiabilityNetCents })
        : null,
    [liabilityAccount, projectedLiabilityNetCents]
  );
  const willFullyClearDebt =
    liabilityAccount !== null &&
    liabilityAccount.balanceCents < 0 &&
    projectedLiabilityNetCents === 0;

  const amountPlaceholder =
    defaultAmountCents > 0
      ? formatCentsPlain(defaultAmountCents, false, liabilityCurrency)
      : getCurrencyDecimals(liabilityCurrency) === 0
        ? '0'
        : '0.00';
  const feePlaceholder = getCurrencyDecimals(sourceCurrency) === 0 ? '0' : '0.00';
  const emptyAmountHint =
    defaultAmountCents > 0
      ? isEditing
        ? '留空保持原金额'
        : repayMode === 'cycle'
          ? '留空还清该期'
          : repayMode === 'advance'
            ? '留空还清本期'
            : '留空默认全额还清'
      : null;

  const handleFocusInput = (target: RepaymentActiveInput) => {
    Keyboard.dismiss();
    if (target === 'fee' && (isDirectRepayment || !selectedSourceAccount)) {
      return;
    }
    setActiveInput(target);
    setFormError(null);
  };

  const handleSelectRepayMode = (mode: RepayMode) => {
    Keyboard.dismiss();
    setRepayMode(mode);
    setAmountExpr('');
    setActiveInput('amount');
    setFormError(null);
    if (mode === 'full') {
      setDefaultAmountCents(totalDebtCents);
    } else if (mode === 'cycle') {
      setDefaultAmountCents(selectedCycle?.remainingCents ?? 0);
    } else {
      const unissued = cycleOptions.find((o) => !o.issued);
      setDefaultAmountCents(unissued?.remainingCents ?? 0);
    }
  };

  const handleShiftSelectedCycle = (deltaMonths: number) => {
    if (selectedCycleIndex < 0) return;
    const next = cycleOptions[selectedCycleIndex + deltaMonths];
    if (!next) return;
    Keyboard.dismiss();
    hapticLight();
    setSelectedCycleDate(next.statementDate);
    setAmountExpr('');
    setActiveInput('amount');
    setFormError(null);
    if (repayMode === 'cycle') {
      setDefaultAmountCents(next.remainingCents);
    }
  };

  const handleSelectSourceAccount = (pickedId: string) => {
    Keyboard.dismiss();
    setSelectedSourceId(pickedId);
    setRateOverride(null);
    if (pickedId === DIRECT_REPAYMENT_OPTION_ID) {
      setFeeInput('');
      setActiveInput('amount');
    } else {
      const nextAccount = assetAccounts.find((acc) => acc.id === pickedId);
      const nextCurrency = normalizeCurrencyCode(nextAccount?.currency ?? liabilityCurrency);
      setFeeInput((prev) =>
        prev ? sanitizeAmountExpressionForCurrency(prev, nextCurrency) : prev
      );
    }
    setFormError(null);
  };

  const handlePressKey = (key: AmountKey) => {
    setFormError(null);
    setAmountExpr((prev) => applyAmountKey(prev, key, liabilityCurrency));
  };

  const handleClearAmount = () => {
    setAmountExpr('');
    setFormError(null);
  };

  const handlePressFeeKey = (key: AmountKey) => {
    setFormError(null);
    setFeeInput((prev) => applyAmountKey(prev, key, sourceCurrency));
  };

  const handleClearFee = () => {
    setFeeInput('');
    setFormError(null);
  };

  const handleSaveExchangeRate = (rate: number) => {
    setRateOverride(rate);
    setRateSheetOpen(false);
  };

  const handleSave = async () => {
    if (saving) return;
    Keyboard.dismiss();
    setFormError(null);

    const feeCurrency = isDirectRepayment ? liabilityCurrency : sourceCurrency;
    const rawEvaluatedFee = feeInput.trim()
      ? evaluateAmountExpression(feeInput.trim(), feeCurrency)
      : 0;
    if (rawEvaluatedFee !== null && rawEvaluatedFee < 0) {
      hapticWarning();
      setFormError('手续费不能为负数');
      setActiveInput('fee');
      return;
    }

    const finalSourceId = isDirectRepayment ? null : (selectedSourceAccount?.id ?? null);
    const resolved = resolveRepaymentSubmission({
      amountExpr,
      evaluatedAmount: evaluateAmountExpression(amountExpr, liabilityCurrency),
      defaultAmountCents,
      maxAmountCents: MAX_AMOUNT_CENTS,
      isEditing,
      hasLiabilityAccount: Boolean(liabilityAccount),
      hasEditingItem: Boolean(editingItem),
      totalDebtCents,
      feeInput,
      parsedFeeCents: rawEvaluatedFee,
      isDirectRepayment,
      occurredOnValid: isValidIsoDate(occurredOn),
      finalSourceId,
    });
    if (!resolved.ok) {
      hapticWarning();
      setFormError(resolved.error);
      return;
    }

    const { amountCents, feeCents } = resolved;
    let toAmountMinor: number | undefined;
    if (isCrossCurrency && selectedSourceAccount) {
      if (!resolvedCrossRate) {
        hapticWarning();
        setFormError(`缺少 ${liabilityCurrency}→${sourceCurrency} 汇率，请点击汇率栏设置`);
        return;
      }
      const converted = convertMinorUnits(
        amountCents,
        liabilityCurrency,
        sourceCurrency,
        resolvedCrossRate
      );
      if (converted <= 0) {
        hapticWarning();
        setFormError('金额过小，无法换算为付款账户扣款金额');
        return;
      }
      toAmountMinor = converted;
    }

    const repaidCycleDate =
      !hasBillingCycles || repayMode === 'full'
        ? null
        : repayMode === 'cycle'
          ? selectedCycleDate
          : (cycleOptions.find((o) => !o.issued)?.statementDate ?? null);

    setSaving(true);
    try {
      if (isEditing && editId) {
        await updateRepaymentTransaction(db, editId, {
          sourceAccountId: finalSourceId,
          amountCents,
          occurredOn,
          note,
          feeCents,
          ...(toAmountMinor !== undefined ? { toAmountMinor } : {}),
        });
      } else if (liabilityAccount) {
        await createRepaymentTransaction(db, {
          liabilityAccountId: liabilityAccount.id,
          sourceAccountId: finalSourceId,
          amountCents,
          occurredOn,
          note,
          feeCents,
          cycleStatementDate: repaidCycleDate,
          ...(toAmountMinor !== undefined ? { toAmountMinor } : {}),
        });
      }
      hapticSuccess();
      notifyChange();
      onComplete();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '还款保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDelete = () => {
    if (!editId || !editingItem) return;
    Keyboard.dismiss();
    hapticLight();
    setDeleteError(null);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!editId || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTransaction(db, editId);
      hapticMedium();
      setDeleteDialogOpen(false);
      notifyChange();
      onComplete();
    } catch (err) {
      hapticWarning();
      setDeleteError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const liabilityName = liabilityAccount?.name ?? editingItem?.accountName ?? '信用账户';
  const hasTarget = Boolean(liabilityAccount || editingItem);
  const keypadDisabled = loading || !hasTarget || (!isDirectRepayment && !selectedSourceAccount);

  return {
    isEditing,
    loading,
    saving,
    hasTarget,
    keypadDisabled,
    liabilityAccount,
    liabilityName,
    liabilityCurrency,
    liabilityCurrentBal,
    liabilityProjectedBal,
    willFullyClearDebt,
    orderedAssetAccounts,
    selectedSourceId,
    selectedSourceAccount,
    sourceCurrency,
    isDirectRepayment,
    isCrossCurrency,
    resolvedCrossRate,
    rateHint,
    effectiveSourceDeductionCents,
    hasBillingCycles,
    repayMode,
    selectedCycle,
    canGoPrevCycle,
    canGoNextCycle,
    activeInput,
    amountExpr,
    amountPlaceholder,
    emptyAmountHint,
    pendingOp,
    evaluatedTypedCents,
    effectivePreviewCents,
    feeInput,
    feePlaceholder,
    feePendingOp,
    evaluatedFeeCents,
    occurredOn,
    setOccurredOn,
    note,
    setNote,
    formError,
    editingItem,
    dateSheetOpen,
    setDateSheetOpen,
    rateSheetOpen,
    setRateSheetOpen,
    deleteDialogOpen,
    setDeleteDialogOpen,
    deleting,
    deleteError,
    setDeleteError,
    handleFocusInput,
    handleSelectRepayMode,
    handleShiftSelectedCycle,
    handleSelectSourceAccount,
    handlePressKey,
    handleClearAmount,
    handlePressFeeKey,
    handleClearFee,
    handleSaveExchangeRate,
    handleSave,
    handleOpenDelete,
    handleConfirmDelete,
  };
}
