/**
 * 约束简报（Workflow B / C）：
 * - 记一笔全屏模态页：支出/收入/转账切换 + 二级分类网格或转账双卡 + 键盘上方横向直选账户条与 4×4 计算键盘
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { isTransferOnlyTemplate } from '../src/features/accounts/rules';
import { orderAccountsForRecording } from '../src/features/accounts/rules/account-order-rules';
import type { Account } from '../src/features/accounts/types';
import type { Category } from '../src/features/categories/types';
import { ExchangeRateSheet, useCurrency } from '../src/features/currency';
import {
  applyAmountKey,
  evaluateAmountExpression,
  sanitizeAmountExpressionForCurrency,
  type AmountKey,
} from '../src/features/transactions/amount-expression';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { DeleteTransactionDialog } from '../src/features/transactions/components/DeleteTransactionDialog';
import { RecordKeypad } from '../src/features/transactions/components/RecordKeypad';
import { RecordStageBody } from '../src/features/transactions/components/RecordStageBody';
import {
  RecordTopBar,
  type RecordableTransactionType,
} from '../src/features/transactions/components/RecordTopBar';
import type { TransferSlot } from '../src/features/transactions/components/TransferRoutePanel';
import {
  deriveRecordCategoryState,
  loadRecordBootstrap,
  validateRecordSubmission,
} from '../src/features/transactions/components/useRecordBootstrap';
import { useRecordDismissGestures } from '../src/features/transactions/components/useRecordDismissGestures';
import {
  EMPTY_CATEGORY_ACCOUNT_MEMORY,
  isAccountSelectableForTxType,
  recordCategoryAccountMemory,
} from '../src/features/transactions/rules';
import { showRecordSaveFeedback } from '../src/features/transactions/components/record-save-feedback';
import { useRecordFormHandlers } from '../src/features/transactions/components/useRecordFormHandlers';
import { useRecordNoteSuggestions } from '../src/features/transactions/components/useRecordNoteSuggestions';
import {
  createTransaction,
  deleteTransaction,
  getCounterpartyBreakdown,
  updateTransaction,
} from '../src/features/transactions/service';
import type {
  CategoryAccountMemory,
  TransactionListItem,
} from '../src/features/transactions/types';
import {
  convertMinorUnits,
  crossRateFromRatesPerBase,
  formatExchangeRate,
  getCurrencyDecimals,
  minorToInputString,
  normalizeCurrencyCode,
  rateToBaseFromRatesPerBase,
  type CurrencyCode,
} from '../src/shared/currency/currency';
import { getTodayIsoDate, isValidIsoDate } from '../src/shared/date/date';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { MAX_AMOUNT_CENTS } from '../src/shared/money/money';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useToast } from '../src/shared/ui/ToastProvider';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function resolveAccountCurrency(accounts: readonly Account[], accountId: string): CurrencyCode {
  return normalizeCurrencyCode(accounts.find((account) => account.id === accountId)?.currency);
}

/** 按汇率把一个金额表达式换算为另一币种的可编辑表达式文本 */
function convertExpressionAmount(
  expr: string,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
  rate: number
): string {
  if (!Number.isFinite(rate) || rate <= 0) return '';
  const cents = evaluateAmountExpression(expr, fromCurrency);
  if (cents === null || cents <= 0) return '';
  const converted = convertMinorUnits(cents, fromCurrency, toCurrency, rate);
  return converted > 0 ? minorToInputString(converted, toCurrency) : '';
}

/** 由双方最小单位金额反推 1 原币 = X 目标币（用于编辑已有跨币种转账时保留原汇率） */
function impliedExchangeRate(
  sourceMinor: number,
  sourceCurrency: CurrencyCode,
  targetMinor: number,
  targetCurrency: CurrencyCode
): number | null {
  if (sourceMinor <= 0 || targetMinor <= 0) return null;
  const sourceMajor = sourceMinor / 10 ** getCurrencyDecimals(sourceCurrency);
  const targetMajor = targetMinor / 10 ** getCurrencyDecimals(targetCurrency);
  if (sourceMajor <= 0) return null;
  const rate = targetMajor / sourceMajor;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}


export default function RecordScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { showToast } = useToast();
  const { baseCurrency, effectiveRates } = useCurrency();

  const [keypadExpanded, setKeypadExpanded] = useState(false);
  const keypadCloseRef = useRef<(() => void) | null>(null);
  const dismiss = useRecordDismissGestures(() => router.back(), !keypadExpanded);
  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  const params = useLocalSearchParams<{
    id?: string | string[];
    copyFromId?: string | string[];
    accountId?: string | string[];
    type?: string | string[];
  }>();
  const editId = firstParam(params.id);
  const copyFromId = firstParam(params.copyFromId);
  const prefilledAccountId = firstParam(params.accountId);
  const prefilledType = firstParam(params.type);
  const isEditing = Boolean(editId);

  const [txType, setTxType] = useState<RecordableTransactionType>(() =>
    prefilledType === 'income' || prefilledType === 'transfer' ? prefilledType : 'expense',
  );
  const [activeTransferSlot, setActiveTransferSlot] = useState<TransferSlot>('source');
  const [amountExpr, setAmountExpr] = useState('');
  const [toAmountExpr, setToAmountExpr] = useState('');
  const [rateOverride, setRateOverride] = useState<number | null>(null);
  const [rateSheetOpen, setRateSheetOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [expandedRootId, setExpandedRootId] = useState<string | null | undefined>(undefined);
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [occurredOn, setOccurredOn] = useState<string>(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [counterpartyNames, setCounterpartyNames] = useState<readonly string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<TransactionListItem | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accountMemory, setAccountMemory] = useState<CategoryAccountMemory>(
    EMPTY_CATEGORY_ACCOUNT_MEMORY,
  );
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});
  const [accountLocked, setAccountLocked] = useState<boolean>(() =>
    Boolean(editId || copyFromId || prefilledAccountId),
  );
  const initializedKeyRef = useRef<string | null>(null);
  const [currencyPair, setCurrencyPair] = useState('');

  useEffect(() => {
    let active = true;
    const initKey = `${editId ?? ''}|${copyFromId ?? ''}|${prefilledAccountId ?? ''}|${prefilledType ?? ''}`;
    const isFirstInit = initializedKeyRef.current !== initKey;

    void loadRecordBootstrap(db, {
      editId,
      copyFromId,
      prefilledAccountId,
      prefilledType,
      isFirstInit,
    }).then((res) => {
      if (!active) return;
      setAccounts(res.visibleAccounts);
      setCategories(res.visibleCategories);
      setAccountMemory(res.accountMemory);
      setAccountUsage(res.accountUsage);
      setEditingItem(res.editingItem);

      if (isFirstInit && res.initialFields) {
        initializedKeyRef.current = initKey;
        const f = res.initialFields;
        const initSourceCurrency = resolveAccountCurrency(res.visibleAccounts, f.accountId);
        const initTargetCurrency = resolveAccountCurrency(res.visibleAccounts, f.toAccountId);
        const initIsTransfer = f.txType === 'transfer';
        setTxType(f.txType);
        if (f.amountExpr !== undefined) setAmountExpr(f.amountExpr);
        setToAmountExpr(initIsTransfer ? (f.toAmountExpr ?? '') : '');
        if (initIsTransfer) {
          if (
            initSourceCurrency !== initTargetCurrency &&
            res.editingItem &&
            res.editingItem.type === 'transfer'
          ) {
            setRateOverride(
              impliedExchangeRate(
                res.editingItem.amountCents,
                initSourceCurrency,
                res.editingItem.toAmountMinor ?? res.editingItem.amountCents,
                initTargetCurrency
              )
            );
          } else {
            setRateOverride(null);
          }
        } else if (initSourceCurrency !== baseCurrency && f.existingExchangeRate != null) {
          setRateOverride(f.existingExchangeRate);
        } else {
          setRateOverride(null);
        }
        setCurrencyPair(
          `${f.txType}|${initSourceCurrency}|${initIsTransfer ? initTargetCurrency : baseCurrency}`
        );
        if (f.categoryId !== undefined) setCategoryId(f.categoryId);
        setExpandedRootId(undefined);
        setAccountId(f.accountId);
        setToAccountId(f.toAccountId);
        if (f.occurredOn !== undefined) setOccurredOn(f.occurredOn);
        if (f.note !== undefined) setNote(f.note);
        if (f.counterparty !== undefined) setCounterparty(f.counterparty);
        setAccountLocked(f.accountLocked);
      } else if (!isFirstInit) {
        const fallbackSource = res.visibleAccounts[0]?.id ?? '';
        setAccountId((prev) =>
          prev && res.visibleAccounts.some((a) => a.id === prev) ? prev : fallbackSource,
        );
        setToAccountId((prev) =>
          prev && res.visibleAccounts.some((a) => a.id === prev)
            ? prev
            : (res.visibleAccounts.find((a) => a.id !== fallbackSource)?.id ?? ''),
        );
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [db, editId, copyFromId, prefilledAccountId, prefilledType, revision, baseCurrency]);

  const { categoryTree, effectiveCategoryId, selectedCategoryInfo, effectiveExpandedRootId } =
    useMemo(
      () => deriveRecordCategoryState({ txType, categories, categoryId, expandedRootId }),
      [txType, categories, categoryId, expandedRootId],
    );

  const noteSuggestions = useRecordNoteSuggestions(
    db,
    txType,
    effectiveCategoryId,
    revision
  );

  const effectiveToAccountId = useMemo(() => {
    if (txType !== 'transfer') return '';
    if (toAccountId && toAccountId !== accountId && accounts.some((a) => a.id === toAccountId)) {
      return toAccountId;
    }
    return accounts.find((a) => a.id !== accountId)?.id ?? '';
  }, [txType, toAccountId, accountId, accounts]);

  const sourceCurrency = useMemo(
    () => resolveAccountCurrency(accounts, accountId),
    [accounts, accountId]
  );
  const targetCurrency = useMemo(
    () => resolveAccountCurrency(accounts, effectiveToAccountId),
    [accounts, effectiveToAccountId]
  );
  const isCrossCurrencyTransfer = txType === 'transfer' && sourceCurrency !== targetCurrency;
  const autoBaseRate = useMemo(
    () => rateToBaseFromRatesPerBase(effectiveRates, baseCurrency, sourceCurrency),
    [effectiveRates, baseCurrency, sourceCurrency]
  );
  const autoCrossRate = useMemo(
    () => crossRateFromRatesPerBase(effectiveRates, baseCurrency, sourceCurrency, targetCurrency),
    [effectiveRates, baseCurrency, sourceCurrency, targetCurrency]
  );
  const resolvedBaseRate =
    sourceCurrency === baseCurrency ? 1 : (rateOverride ?? autoBaseRate);
  const effectiveBaseRate = resolvedBaseRate ?? 1;
  const resolvedCrossRate =
    sourceCurrency === targetCurrency ? 1 : (rateOverride ?? autoCrossRate);
  const keypadCurrency =
    txType === 'transfer' && activeTransferSlot === 'target' ? targetCurrency : sourceCurrency;
  const keypadAmountExpr =
    txType === 'transfer' && activeTransferSlot === 'target' ? toAmountExpr : amountExpr;
  const evaluatedAmountCents = useMemo(
    () => evaluateAmountExpression(amountExpr, sourceCurrency),
    [amountExpr, sourceCurrency]
  );
  const evaluatedTargetAmountCents = useMemo(() => {
    if (txType !== 'transfer') return null;
    if (!isCrossCurrencyTransfer) return evaluatedAmountCents;
    return evaluateAmountExpression(toAmountExpr, targetCurrency);
  }, [
    txType,
    isCrossCurrencyTransfer,
    evaluatedAmountCents,
    toAmountExpr,
    targetCurrency,
  ]);

  const currencyPairKey = `${txType}|${sourceCurrency}|${
    txType === 'transfer' ? targetCurrency : baseCurrency
  }`;

  if (!loading && currencyPair !== '' && currencyPair !== currencyPairKey) {
    setCurrencyPair(currencyPairKey);
    setRateOverride(null);
    const sanitized = sanitizeAmountExpressionForCurrency(amountExpr, sourceCurrency);
    setAmountExpr(sanitized);
    if (txType === 'transfer') {
      if (!isCrossCurrencyTransfer) {
        setToAmountExpr(sanitized);
      } else {
        const autoRate = crossRateFromRatesPerBase(
          effectiveRates,
          baseCurrency,
          sourceCurrency,
          targetCurrency
        );
        setToAmountExpr(
          autoRate ? convertExpressionAmount(sanitized, sourceCurrency, targetCurrency, autoRate) : ''
        );
      }
    } else {
      setToAmountExpr('');
    }
  }

  const swapTransferAccounts = (): void => {
    if (!accountId || !effectiveToAccountId) return;
    if (txType === 'transfer') {
      setCurrencyPair(`transfer|${targetCurrency}|${sourceCurrency}`);
      setAmountExpr(toAmountExpr);
      setToAmountExpr(amountExpr);
      setRateOverride((prev) => (prev != null && prev > 0 ? 1 / prev : null));
    }
    const prevFrom = accountId;
    setAccountId(effectiveToAccountId);
    setToAccountId(prevFrom);
    setFormError(null);
  };

  function handlePressAmountKey(key: AmountKey): void {
    const editingTarget = txType === 'transfer' && activeTransferSlot === 'target';
    const currentExpr = editingTarget ? toAmountExpr : amountExpr;
    const currency = editingTarget ? targetCurrency : sourceCurrency;
    const nextExpr = applyAmountKey(currentExpr, key, currency);
    if (txType !== 'transfer') {
      setAmountExpr(nextExpr);
      return;
    }
    if (!isCrossCurrencyTransfer) {
      setAmountExpr(nextExpr);
      setToAmountExpr(nextExpr);
      return;
    }
    if (!editingTarget) {
      setAmountExpr(nextExpr);
      setToAmountExpr(
        resolvedCrossRate
          ? convertExpressionAmount(nextExpr, sourceCurrency, targetCurrency, resolvedCrossRate)
          : ''
      );
    } else {
      setToAmountExpr(nextExpr);
      setAmountExpr(
        resolvedCrossRate
          ? convertExpressionAmount(nextExpr, targetCurrency, sourceCurrency, 1 / resolvedCrossRate)
          : ''
      );
    }
  }

  const clearAmountInputs = (): void => {
    setAmountExpr('');
    if (txType === 'transfer') setToAmountExpr('');
    setFormError(null);
  };

  const {
    handleSwapTransferAccounts,
    handleSelectTxType,
    handleSelectCategory,
    handleSelectKeypadAccount,
    handlePressKey,
  } = useRecordFormHandlers({
    txType,
    setTxType,
    activeTransferSlot,
    setActiveTransferSlot,
    accountId,
    setAccountId,
    effectiveToAccountId,
    setToAccountId,
    onPressAmountKey: handlePressAmountKey,
    onSwapTransferAccounts: swapTransferAccounts,
    categoryId,
    setCategoryId,
    setExpandedRootId,
    setAccountLocked,
    accountLocked,
    isEditing,
    prefilledAccountId,
    categories,
    accounts,
    accountMemory,
    formError,
    setFormError,
  });

  const ledgerAccount =
    txType === 'transfer'
      ? (accounts.find(
          (acc) =>
            (acc.id === accountId || acc.id === effectiveToAccountId) &&
            isTransferOnlyTemplate(acc.templateType),
        ) ?? null)
      : null;

  useEffect(() => {
    if (!ledgerAccount) return;
    let active = true;
    void getCounterpartyBreakdown(db, ledgerAccount).then((items) => {
      if (active) setCounterpartyNames(items.map((item) => item.counterparty).filter(Boolean));
    });
    return () => {
      active = false;
    };
  }, [db, ledgerAccount]);

  const rateHint = (() => {
    if (txType === 'transfer' && isCrossCurrencyTransfer) {
      return resolvedCrossRate
        ? `1 ${sourceCurrency} = ${formatExchangeRate(resolvedCrossRate)} ${targetCurrency}`
        : `缺少 ${sourceCurrency}→${targetCurrency} 汇率`;
    }
    if (txType !== 'transfer' && sourceCurrency !== baseCurrency) {
      return resolvedBaseRate
        ? `1 ${sourceCurrency} = ${formatExchangeRate(resolvedBaseRate)} ${baseCurrency}`
        : `缺少 ${sourceCurrency}→${baseCurrency} 汇率`;
    }
    return null;
  })();

  const handleSaveExchangeRate = (rate: number): void => {
    setRateOverride(rate);
    if (txType === 'transfer' && isCrossCurrencyTransfer) {
      setToAmountExpr(convertExpressionAmount(amountExpr, sourceCurrency, targetCurrency, rate));
    }
    setRateSheetOpen(false);
  };

  const handleSave = async (continueRecording: boolean) => {
    if (saving) return;
    Keyboard.dismiss();
    setFormError(null);

    const amountCents = evaluateAmountExpression(amountExpr, sourceCurrency);
    const validationError = validateRecordSubmission({
      txType,
      amountCents,
      maxAmountCents: MAX_AMOUNT_CENTS,
      occurredOnValid: isValidIsoDate(occurredOn),
      accountId,
      effectiveToAccountId,
      effectiveCategoryId,
    });
    if (validationError || amountCents === null) {
      hapticWarning();
      setFormError(validationError ?? '请输入大于 0 的金额');
      return;
    }

    let targetAmountCents: number | null = null;
    if (txType === 'transfer') {
      if (isCrossCurrencyTransfer) {
        targetAmountCents = evaluateAmountExpression(toAmountExpr, targetCurrency);
        if (targetAmountCents === null || targetAmountCents <= 0) {
          hapticWarning();
          setFormError('请输入有效的转入金额');
          return;
        }
        if (targetAmountCents > MAX_AMOUNT_CENTS) {
          hapticWarning();
          setFormError('转入金额超出上限');
          return;
        }
      } else {
        targetAmountCents = amountCents;
      }
    }

    setSaving(true);
    try {
      const payload = {
        type: txType,
        amountCents,
        categoryId: txType === 'transfer' ? null : effectiveCategoryId,
        accountId,
        toAccountId: txType === 'transfer' ? effectiveToAccountId : null,
        occurredOn,
        note,
        counterparty: ledgerAccount ? counterparty : '',
        ...(txType !== 'transfer' && sourceCurrency !== baseCurrency && rateOverride !== null
          ? { exchangeRate: rateOverride }
          : {}),
        ...(txType === 'transfer' && isCrossCurrencyTransfer && targetAmountCents !== null
          ? { toAmountMinor: targetAmountCents }
          : {}),
      };

      let createdTransactionId: string | null = null;
      if (editId) {
        await updateTransaction(db, editId, payload);
      } else {
        const created = await createTransaction(db, payload);
        createdTransactionId = created.id;
      }

      hapticSuccess();
      notifyChange();

      if (continueRecording && !editId) {
        if (txType !== 'transfer' && effectiveCategoryId) {
          setAccountMemory((prev) =>
            recordCategoryAccountMemory(prev, {
              txType,
              categoryId: effectiveCategoryId,
              accountId,
              categories,
            }),
          );
        }
        setAccountLocked(Boolean(prefilledAccountId));
        setAmountExpr('');
        setToAmountExpr('');
        setRateOverride(null);
        setNote('');
        setCounterparty('');
      }
      showRecordSaveFeedback({
        showToast,
        createdTransactionId,
        continueRecording,
      });
      if (!(continueRecording && !editId)) {
        router.back();
      }
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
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
      router.back();
    } catch (err) {
      hapticWarning();
      setDeleteError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const keypadSelectedAccountId =
    txType === 'transfer'
      ? activeTransferSlot === 'source'
        ? accountId
        : effectiveToAccountId
      : accountId;

  const keypadSubtitle =
    txType === 'transfer'
      ? isCrossCurrencyTransfer
        ? activeTransferSlot === 'source'
          ? `转出 ${sourceCurrency}`
          : `转入 ${targetCurrency}`
        : activeTransferSlot === 'source'
          ? '选择转出账户'
          : '选择转入账户'
      : (selectedCategoryInfo?.label ?? null);

  const keypadAccounts = useMemo(() => {
    const filtered = accounts.filter(
      (acc) =>
        isAccountSelectableForTxType(acc, txType) ||
        acc.id === accountId ||
        (txType === 'transfer' && acc.id === effectiveToAccountId),
    );
    return orderAccountsForRecording(filtered, accountUsage);
  }, [accounts, txType, accountId, effectiveToAccountId, accountUsage]);

  return (
    <View style={styles.dismissContainer}>
      <Stack.Screen options={{ headerShown: false }} />

      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: dismiss.backdropOpacity },
        ]}
      />

      <Animated.View
        style={[
          styles.sheetPage,
          {
            backgroundColor: theme.colors.surface,
            transform: [{ translateY: dismiss.sheetTranslateY }],
          },
        ]}
      >
        <SafeScreen
          edges={['top', 'left', 'right']}
          topBackgroundColor={theme.colors.surfaceRaised}
        >
          <View style={styles.topBarWrap}>
            <RecordTopBar
              gesture={dismiss.headerDismissPan}
              txType={txType}
              isEditing={isEditing}
              onClose={() => router.back()}
              onSelectType={(nextType) => {
                dismiss.setScrollOffsetY(0);
                handleSelectTxType(nextType);
              }}
              onDelete={() => {
                if (!editId || !editingItem) return;
                Keyboard.dismiss();
                hapticLight();
                setDeleteError(null);
                setDeleteDialogOpen(true);
              }}
              onOpenCategories={() => router.push('/categories')}
            />
            {keypadExpanded ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="收起账户选择"
                onPress={() => keypadCloseRef.current?.()}
                style={[StyleSheet.absoluteFill, styles.topBarOverlay]}
              />
            ) : null}
          </View>

          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            keyboardVerticalOffset={topInset}
          >
            <View style={styles.flex}>
              <RecordStageBody
                txType={txType}
                bodyScrollGesture={dismiss.bodyScrollGesture}
                transferDismissPan={dismiss.transferDismissPan}
                onScrollOffsetY={dismiss.setScrollOffsetY}
                categoryTree={categoryTree}
                effectiveCategoryId={effectiveCategoryId}
                effectiveExpandedRootId={effectiveExpandedRootId}
                onSelectCategory={handleSelectCategory}
                onToggleExpand={(rootId) => setExpandedRootId(rootId)}
                accounts={accounts}
                sourceAccountId={accountId}
                targetAccountId={effectiveToAccountId}
                activeTransferSlot={activeTransferSlot}
                onChangeActiveSlot={setActiveTransferSlot}
                evaluatedAmountCents={evaluatedAmountCents}
                evaluatedTargetAmountCents={evaluatedTargetAmountCents}
                amountExpr={amountExpr}
                toAmountExpr={toAmountExpr}
                rateHint={isCrossCurrencyTransfer ? rateHint : null}
                resolvedCrossRate={isCrossCurrencyTransfer ? resolvedCrossRate : null}
                onPressRate={isCrossCurrencyTransfer ? () => setRateSheetOpen(true) : undefined}
                onClearTransferAmounts={clearAmountInputs}
                onSwapTransferAccounts={handleSwapTransferAccounts}
                ledgerAccount={ledgerAccount}
                counterparty={counterparty}
                onChangeCounterparty={setCounterparty}
                counterpartyNames={counterpartyNames}
              />
              {keypadExpanded ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="收起账户选择"
                  onPress={() => keypadCloseRef.current?.()}
                  style={[StyleSheet.absoluteFill, styles.topBarOverlay]}
                />
              ) : null}
            </View>

            <RecordKeypad
              txType={txType}
              amountExpr={keypadAmountExpr}
              amountPlaceholder={getCurrencyDecimals(keypadCurrency) === 0 ? '0' : '0.00'}
              currency={keypadCurrency}
              rateHint={isCrossCurrencyTransfer ? null : rateHint}
              onPressRate={
                !isCrossCurrencyTransfer && rateHint ? () => setRateSheetOpen(true) : undefined
              }
              note={note}
              onChangeNote={setNote}
              onPressKey={handlePressKey}
              onLongPressBackspace={clearAmountInputs}
              onClearAmount={clearAmountInputs}
              onSave={(continueRecording) => void handleSave(continueRecording)}
              isEditing={isEditing}
              saving={saving}
              disabled={loading || (txType === 'transfer' && accounts.length < 2)}
              accounts={keypadAccounts}
              selectedAccountId={keypadSelectedAccountId}
              onSelectAccount={handleSelectKeypadAccount}
              counterpartAccountId={
                txType === 'transfer'
                  ? activeTransferSlot === 'source'
                    ? effectiveToAccountId
                    : accountId
                  : null
              }
              counterpartBadge={
                txType === 'transfer'
                  ? activeTransferSlot === 'source'
                    ? '转入'
                    : '转出'
                  : null
              }
              occurredOn={occurredOn}
              onPressDate={() => {
                hapticLight();
                setDateSheetOpen(true);
              }}
              selectedCategoryLabel={keypadSubtitle}
              formError={formError}
              noteSuggestions={noteSuggestions}
              onExpansionVisibilityChange={setKeypadExpanded}
              externalCloseRef={keypadCloseRef}
            />
          </KeyboardAvoidingView>

          <DatePickerSheet
            visible={dateSheetOpen}
            selectedDate={occurredOn}
            onSelect={(iso) => {
              hapticSelection();
              setOccurredOn(iso);
              setFormError(null);
            }}
            onClose={() => setDateSheetOpen(false)}
          />

          <DeleteTransactionDialog
            item={deleteDialogOpen ? editingItem : null}
            loading={deleting}
            error={deleteError}
            onCancel={() => {
              if (!deleting) {
                setDeleteDialogOpen(false);
                setDeleteError(null);
              }
            }}
            onConfirm={() => void handleConfirmDelete()}
          />

          <ExchangeRateSheet
            visible={rateSheetOpen}
            fromCurrency={sourceCurrency}
            toCurrency={isCrossCurrencyTransfer ? targetCurrency : baseCurrency}
            initialRate={
              isCrossCurrencyTransfer
                ? (resolvedCrossRate ?? 1)
                : sourceCurrency === baseCurrency
                  ? 1
                  : effectiveBaseRate
            }
            title={isCrossCurrencyTransfer ? '修改转账汇率' : '修改交易汇率'}
            description={
              isCrossCurrencyTransfer
                ? `1 ${sourceCurrency} 兑换 ${targetCurrency}，保存后按该汇率自动更新转入金额`
                : `1 ${sourceCurrency} 兑换 ${baseCurrency}，仅作用于当前这笔记账`
            }
            onClose={() => setRateSheetOpen(false)}
            onSave={handleSaveExchangeRate}
          />

        </SafeScreen>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dismissContainer: { flex: 1, backgroundColor: 'transparent' },
  sheetPage: { flex: 1 },
  flex: { flex: 1 },
  topBarWrap: { position: 'relative' },
  topBarOverlay: { zIndex: 2, backgroundColor: 'transparent' },
});
