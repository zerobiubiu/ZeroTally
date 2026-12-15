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
  StatusBar as RNStatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { isTransferOnlyTemplate } from '../src/features/accounts/rules';
import { orderAccountsForRecording } from '../src/features/accounts/rules/account-order-rules';
import type { Account } from '../src/features/accounts/types';
import { buildCategoryTree } from '../src/features/categories/rules';
import type { Category } from '../src/features/categories/types';
import {
  applyAmountKey,
  centsToAmountExpression,
  evaluateAmountExpression,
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
  resolveRememberedAccountId,
} from '../src/features/transactions/rules';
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
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function RecordScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();

  const dismiss = useRecordDismissGestures(() => router.back());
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
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [expandedRootId, setExpandedRootId] = useState<string | null | undefined>(undefined);
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [occurredOn, setOccurredOn] = useState<string>(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [counterpartyNames, setCounterpartyNames] = useState<readonly string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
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

  useEffect(() => {
    if (!savedNotice) return;
    const timer = setTimeout(() => setSavedNotice(null), 1800);
    return () => clearTimeout(timer);
  }, [savedNotice]);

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
        setTxType(f.txType);
        if (f.amountExpr !== undefined) setAmountExpr(f.amountExpr);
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
  }, [db, editId, copyFromId, prefilledAccountId, prefilledType, revision]);

  const { categoryTree, effectiveCategoryId, selectedCategoryInfo, effectiveExpandedRootId } =
    useMemo(
      () => deriveRecordCategoryState({ txType, categories, categoryId, expandedRootId }),
      [txType, categories, categoryId, expandedRootId],
    );

  const effectiveToAccountId = useMemo(() => {
    if (txType !== 'transfer') return '';
    if (toAccountId && toAccountId !== accountId && accounts.some((a) => a.id === toAccountId)) {
      return toAccountId;
    }
    return accounts.find((a) => a.id !== accountId)?.id ?? '';
  }, [txType, toAccountId, accountId, accounts]);

  const evaluatedAmountCents = useMemo(() => evaluateAmountExpression(amountExpr), [amountExpr]);

  const handleSwapTransferAccounts = () => {
    if (!accountId || !effectiveToAccountId) return;
    const prevFrom = accountId;
    setAccountId(effectiveToAccountId);
    setToAccountId(prevFrom);
    setFormError(null);
  };

  const handleSelectTxType = (nextType: RecordableTransactionType) => {
    Keyboard.dismiss();
    if (nextType === txType) return;
    hapticSelection();
    setTxType(nextType);
    setExpandedRootId(undefined);
    setFormError(null);

    if (nextType === 'transfer') {
      setActiveTransferSlot('source');
    } else {
      const nextDefaultCategoryId =
        buildCategoryTree(categories.filter((c) => c.type === nextType))[0]?.category.id ?? null;
      setCategoryId(nextDefaultCategoryId);

      if (!isEditing && !prefilledAccountId) {
        setAccountLocked(false);
        const rememberedAccountId = resolveRememberedAccountId({
          txType: nextType,
          categoryId: nextDefaultCategoryId,
          categories,
          accounts,
          memory: accountMemory,
        });
        if (rememberedAccountId) setAccountId(rememberedAccountId);
      }
      setAccountId((prev) => {
        const current = accounts.find((a) => a.id === prev);
        if (current && isAccountSelectableForTxType(current, nextType)) return prev;
        return accounts.find((a) => isAccountSelectableForTxType(a, nextType))?.id ?? prev;
      });
    }
  };

  const handleSelectCategory = (pickedCategoryId: string) => {
    Keyboard.dismiss();
    setCategoryId(pickedCategoryId);
    if (formError) setFormError(null);
    if (!accountLocked && txType !== 'transfer') {
      const rememberedAccountId = resolveRememberedAccountId({
        txType,
        categoryId: pickedCategoryId,
        categories,
        accounts,
        memory: accountMemory,
      });
      if (rememberedAccountId && rememberedAccountId !== accountId) {
        setAccountId(rememberedAccountId);
      }
    }
  };

  const handleSelectKeypadAccount = (pickedId: string) => {
    if (txType === 'transfer') {
      if (activeTransferSlot === 'source') {
        if (pickedId === effectiveToAccountId) handleSwapTransferAccounts();
        else {
          setAccountId(pickedId);
          setFormError(null);
        }
      } else if (pickedId === accountId) {
        handleSwapTransferAccounts();
      } else {
        setToAccountId(pickedId);
        setFormError(null);
      }
      return;
    }
    setAccountId(pickedId);
    setAccountLocked(true);
    setFormError(null);
  };

  const handlePressKey = (key: AmountKey) => {
    setAmountExpr((prev) => applyAmountKey(prev, key));
    if (formError) setFormError(null);
  };

  const handleEvaluateExpression = () => {
    const result = evaluateAmountExpression(amountExpr);
    if (result === null || result <= 0) {
      hapticWarning();
      setFormError('计算结果须大于 0');
      return;
    }
    if (result > MAX_AMOUNT_CENTS) {
      hapticWarning();
      setFormError('金额超出上限');
      return;
    }
    setAmountExpr(centsToAmountExpression(result));
    setFormError(null);
  };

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

  const handleSave = async (continueRecording: boolean) => {
    if (saving) return;
    Keyboard.dismiss();
    setFormError(null);

    const amountCents = evaluateAmountExpression(amountExpr);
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
      };

      if (editId) await updateTransaction(db, editId, payload);
      else await createTransaction(db, payload);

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
        setNote('');
        setCounterparty('');
        setSavedNotice('已保存，继续记下一笔');
      } else {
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
      ? activeTransferSlot === 'source'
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
          <RecordTopBar
            gesture={dismiss.headerDismissPan}
            txType={txType}
            isEditing={isEditing}
            onClose={() => router.back()}
            onSelectType={handleSelectTxType}
            onDelete={() => {
              if (!editId || !editingItem) return;
              Keyboard.dismiss();
              hapticLight();
              setDeleteError(null);
              setDeleteDialogOpen(true);
            }}
            onOpenCategories={() => router.push('/categories')}
          />

          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            keyboardVerticalOffset={topInset}
          >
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
              onSwapTransferAccounts={handleSwapTransferAccounts}
              ledgerAccount={ledgerAccount}
              counterparty={counterparty}
              onChangeCounterparty={setCounterparty}
              counterpartyNames={counterpartyNames}
              savedNotice={savedNotice}
            />

            <RecordKeypad
              txType={txType}
              amountExpr={amountExpr}
              note={note}
              onChangeNote={setNote}
              onPressKey={handlePressKey}
              onLongPressBackspace={() => {
                setAmountExpr('');
                setFormError(null);
              }}
              onClearAmount={() => {
                setAmountExpr('');
                setFormError(null);
              }}
              onEvaluate={handleEvaluateExpression}
              onSave={(continueRecording) => void handleSave(continueRecording)}
              isEditing={isEditing}
              saving={saving}
              disabled={loading || (txType === 'transfer' && accounts.length < 2)}
              accounts={keypadAccounts}
              selectedAccountId={keypadSelectedAccountId}
              onSelectAccount={handleSelectKeypadAccount}
              accountHighlightTone={
                txType === 'transfer' && activeTransferSlot === 'target' ? 'transfer' : 'action'
              }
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
        </SafeScreen>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dismissContainer: { flex: 1, backgroundColor: 'transparent' },
  sheetPage: { flex: 1 },
  flex: { flex: 1 },
});
