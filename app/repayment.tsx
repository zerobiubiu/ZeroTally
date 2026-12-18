/**
 * 约束简报（Workflow B / C）：
 * - 信用还款独立全屏模态页：上下双卡路由展示 + 键盘上方横向直选资产账户条（首位「无账户支出」）+ 4×4 自制计算键盘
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
  Text,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { orderAccountsForRecording } from '../src/features/accounts/rules/account-order-rules';
import type { Account } from '../src/features/accounts/types';
import { useSecurity } from '../src/features/security/security-context';
import {
  applyAmountKey,
  evaluateAmountExpression,
  type AmountKey,
} from '../src/features/transactions/amount-expression';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { DeleteTransactionDialog } from '../src/features/transactions/components/DeleteTransactionDialog';
import { RecordKeypad } from '../src/features/transactions/components/RecordKeypad';
import {
  DIRECT_REPAYMENT_OPTION_ID,
  loadRepaymentBootstrap,
} from '../src/features/transactions/components/repayment-bootstrap';
import { RepaymentRouteStage } from '../src/features/transactions/components/RepaymentRouteStage';
import { resolveRepaymentSubmission } from '../src/features/transactions/components/useRecordBootstrap';
import {
  createRepaymentTransaction,
  deleteTransaction,
  updateRepaymentTransaction,
  type CreditCycle,
} from '../src/features/transactions/service';
import type { TransactionListItem } from '../src/features/transactions/types';
import { getTodayIsoDate, isValidIsoDate } from '../src/shared/date/date';
import {
  hapticLight,
  hapticMedium,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import {
  formatCentsPlain,
  MAX_AMOUNT_CENTS,
  parseYuanToCents,
} from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useSheetDismissGesture } from '../src/shared/ui/use-sheet-dismiss-gesture';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function RepaymentScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const [keypadExpanded, setKeypadExpanded] = useState(false);
  const keypadCloseRef = useRef<(() => void) | null>(null);
  const { sheetTranslateY, backdropOpacity, sheetDismissPan, finishSwipeDismiss } =
    useSheetDismissGesture(() => router.back(), !keypadExpanded);

  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  const params = useLocalSearchParams<{
    id?: string | string[];
    liabilityAccountId?: string | string[];
    statementDate?: string | string[];
  }>();
  const editId = firstParam(params.id);
  const paramLiabilityId = firstParam(params.liabilityAccountId);
  const paramStatementDate = firstParam(params.statementDate);
  const isEditing = Boolean(editId);

  const [liabilityAccount, setLiabilityAccount] = useState<Account | null>(null);
  const [assetAccounts, setAssetAccounts] = useState<Account[]>([]);
  const [editingItem, setEditingItem] = useState<TransactionListItem | null>(null);
  const [defaultAmountCents, setDefaultAmountCents] = useState(0);
  const [amountExpr, setAmountExpr] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState<string>(DIRECT_REPAYMENT_OPTION_ID);
  const [occurredOn, setOccurredOn] = useState(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [feeInput, setFeeInput] = useState('');
  const [repayMode, setRepayMode] = useState<'full' | 'cycle' | 'advance'>('full');
  const [cycleOptions, setCycleOptions] = useState<CreditCycle[]>([]);
  const [selectedCycleDate, setSelectedCycleDate] = useState<string | null>(null);
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>({});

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
    [assetAccounts, isDirectRepayment, selectedSourceId],
  );
  const orderedAssetAccounts = useMemo(
    () => orderAccountsForRecording(assetAccounts, usageCounts),
    [assetAccounts, usageCounts],
  );

  const hasBillingCycles =
    liabilityAccount?.templateType === 'credit' &&
    liabilityAccount.statementDay !== null &&
    cycleOptions.length > 0;
  const totalDebtCents =
    liabilityAccount && liabilityAccount.balanceCents < 0
      ? Math.abs(liabilityAccount.balanceCents)
      : 0;
  const selectedCycle = cycleOptions.find((o) => o.statementDate === selectedCycleDate) ?? null;

  const handleSelectRepayMode = (mode: 'full' | 'cycle' | 'advance') => {
    hapticLight();
    setRepayMode(mode);
    setAmountExpr('');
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
    if (!selectedCycleDate || cycleOptions.length === 0) return;
    const index = cycleOptions.findIndex((o) => o.statementDate === selectedCycleDate);
    const next = cycleOptions[index + deltaMonths];
    if (next) {
      hapticLight();
      setSelectedCycleDate(next.statementDate);
      setAmountExpr('');
      if (repayMode === 'cycle') {
        setDefaultAmountCents(next.remainingCents);
      }
    }
  };

  const evaluatedTypedCents = useMemo(() => evaluateAmountExpression(amountExpr), [amountExpr]);
  const effectivePreviewCents =
    amountExpr.trim().length > 0
      ? evaluatedTypedCents !== null && evaluatedTypedCents > 0
        ? evaluatedTypedCents
        : 0
      : defaultAmountCents;

  const amountPlaceholder =
    defaultAmountCents > 0 ? formatCentsPlain(defaultAmountCents, false) : '0.00';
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

  const handlePressKey = (key: AmountKey) => {
    setFormError(null);
    setAmountExpr((prev) => applyAmountKey(prev, key));
  };

  const handleSave = async () => {
    if (saving) return;
    Keyboard.dismiss();
    setFormError(null);

    const finalSourceId = isDirectRepayment ? null : (selectedSourceAccount?.id ?? null);
    const resolved = resolveRepaymentSubmission({
      amountExpr,
      evaluatedAmount: evaluateAmountExpression(amountExpr),
      defaultAmountCents,
      maxAmountCents: MAX_AMOUNT_CENTS,
      isEditing,
      hasLiabilityAccount: Boolean(liabilityAccount),
      hasEditingItem: Boolean(editingItem),
      totalDebtCents,
      feeInput,
      parsedFeeCents: feeInput.trim() ? parseYuanToCents(feeInput.trim()) : 0,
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
        });
      }
      hapticSuccess();
      notifyChange();
      router.back();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '还款保存失败');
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

  const liabilityName = liabilityAccount?.name ?? editingItem?.accountName ?? '信用账户';
  const keypadDisabled =
    loading ||
    (!liabilityAccount && !editingItem) ||
    (!isDirectRepayment && !selectedSourceAccount);

  return (
    <View style={styles.dismissContainer}>
      <Stack.Screen options={{ headerShown: false }} />

      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: backdropOpacity },
        ]}
      />

      <Animated.View
        style={[
          styles.sheetPage,
          { backgroundColor: theme.colors.surface, transform: [{ translateY: sheetTranslateY }] },
        ]}
      >
        <SafeScreen
          edges={['top', 'left', 'right']}
          topBackgroundColor={theme.colors.surfaceRaised}
        >
          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            keyboardVerticalOffset={topInset}
          >
            <GestureDetector gesture={sheetDismissPan}>
              <View style={styles.upperInteractiveArea}>
                <View
                  style={{
                    backgroundColor: theme.colors.surfaceRaised,
                    borderBottomColor: theme.colors.border,
                    borderBottomWidth: theme.borderWidth.hairline,
                  }}
                >
                  <View style={styles.dragIndicatorRow}>
                    <View
                      style={[
                        styles.dragIndicatorBar,
                        {
                          backgroundColor: theme.colors.borderStrong,
                          borderRadius: theme.radius.full,
                        },
                      ]}
                    />
                  </View>

                  <View style={[styles.topBar, { paddingHorizontal: theme.spacing.sm }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="关闭"
                      onPress={() => finishSwipeDismiss(0, 1400)}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.topIconBtn,
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon name="close" size={24} color={theme.colors.text} />
                    </Pressable>

                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: theme.fontSize.lg,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {isEditing ? '编辑还款' : '信用还款'}
                    </Text>

                    {isEditing ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="删除还款记录"
                        onPress={() => {
                          if (!editId || !editingItem) return;
                          Keyboard.dismiss();
                          hapticLight();
                          setDeleteError(null);
                          setDeleteDialogOpen(true);
                        }}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.topIconBtn,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <AppIcon name="trash-outline" size={21} color={theme.colors.expense} />
                      </Pressable>
                    ) : (
                      <View style={styles.topIconBtn} />
                    )}
                  </View>
                </View>

                <RepaymentRouteStage
                  liabilityAccount={liabilityAccount}
                  liabilityName={liabilityName}
                  selectedSourceAccount={selectedSourceAccount}
                  isDirectRepayment={isDirectRepayment}
                  isEditing={isEditing}
                  hasBillingCycles={hasBillingCycles}
                  repayMode={repayMode}
                  selectedCycle={selectedCycle}
                  feeInput={feeInput}
                  effectivePreviewCents={effectivePreviewCents}
                  amountsHidden={amountsHidden}
                  onSelectRepayMode={handleSelectRepayMode}
                  onShiftSelectedCycle={handleShiftSelectedCycle}
                  onChangeFeeInput={(val) => {
                    setFeeInput(val);
                    if (formError) setFormError(null);
                  }}
                />
                {keypadExpanded ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="收起账户选择"
                    onPress={() => keypadCloseRef.current?.()}
                    style={[StyleSheet.absoluteFill, styles.stageOverlay]}
                  />
                ) : null}
              </View>
            </GestureDetector>

            <RecordKeypad
              txType="repayment"
              amountExpr={amountExpr}
              amountPlaceholder={amountPlaceholder}
              emptyAmountHint={emptyAmountHint}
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
              onSave={() => void handleSave()}
              isEditing={isEditing}
              saving={saving}
              disabled={keypadDisabled}
              accounts={orderedAssetAccounts}
              leadingAccountOption={{
                id: DIRECT_REPAYMENT_OPTION_ID,
                label: '无账户支出',
                caption: '仅减欠款',
              }}
              selectedAccountId={selectedSourceId}
              onSelectAccount={(pickedId) => {
                setSelectedSourceId(pickedId);
                if (pickedId === DIRECT_REPAYMENT_OPTION_ID) {
                  setFeeInput('');
                }
                setFormError(null);
              }}
              occurredOn={occurredOn}
              onPressDate={() => {
                hapticLight();
                setDateSheetOpen(true);
              }}
              selectedCategoryLabel={isDirectRepayment ? '直接还款' : '付款账户还款'}
              formError={formError}
              notePlaceholder="账单还款、提前结清等..."
              noteAccessibilityLabel="还款备注"
              forceClearSecondary
              saveAccessibilityLabel={isEditing ? '保存还款修改' : '保存还款'}
              onExpansionVisibilityChange={setKeypadExpanded}
              externalCloseRef={keypadCloseRef}
            />
          </KeyboardAvoidingView>
        </SafeScreen>
      </Animated.View>

      <DatePickerSheet
        visible={dateSheetOpen}
        selectedDate={occurredOn}
        onSelect={(iso) => setOccurredOn(iso)}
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
    </View>
  );
}

const styles = StyleSheet.create({
  dismissContainer: { flex: 1, backgroundColor: 'transparent' },
  sheetPage: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  upperInteractiveArea: { flex: 1, minHeight: 0, position: 'relative' },
  stageOverlay: { zIndex: 3, backgroundColor: 'transparent' },
  dragIndicatorRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
  dragIndicatorBar: { width: 34, height: 4 },
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
