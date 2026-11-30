/**
 * 约束简报（Workflow B / C）：
 * - 与「记一笔 · 转账」保持完全一致的上下双卡占满布局 + 键盘上方统一横向直选账户条：
 *   上方「付款来源」卡（展示所选资产账户或「无账户支出」）、居中向下流向徽标、下方「还款负债」卡（实时预演还款后剩余欠款或全额还清）
 * - 彻底移除模式切换分段条与 2 列账户网格，在键盘上方横向账户条首位提供「无账户支出」卡片，与全部资产账户一步平滑切换，零布局跳动
 * - 手势全面优化：取消主内容区冗余 ScrollView 争抢，顶栏与双卡主舞台共享单一零跳动跟手下滑退出手势（采集首帧基准位移、支持自然斜向手势与惯性轻甩关闭）
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { orderAccountsForRecording } from '../src/features/accounts/account-order-rules';
import { countAccountUsage } from '../src/features/accounts/usage-query';
import {
  addMonthsClamped,
  allocateRepaymentToCycles,
  enumerateBillingCycles,
  formatBillingCycleLabel,
} from '../src/features/accounts/billing-cycle-rules';
import { describeAccountBalance } from '../src/features/accounts/rules';
import { getAccountById, listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import {
  applyAmountKey,
  centsToAmountExpression,
  evaluateAmountExpression,
  type AmountKey,
} from '../src/features/transactions/amount-expression';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { DeleteTransactionDialog } from '../src/features/transactions/components/DeleteTransactionDialog';
import { RecordKeypad } from '../src/features/transactions/components/RecordKeypad';
import {
  findEarliestExpenseDate,
  findRepaymentFeeRows,
  summarizeAccountTransactionsByDateRange,
} from '../src/features/transactions/repository';
import {
  createRepaymentTransaction,
  deleteTransaction,
  getTransactionById,
  updateRepaymentTransaction,
} from '../src/features/transactions/service';
import type { TransactionListItem } from '../src/features/transactions/types';
import { getTodayIsoDate, isValidIsoDate, shiftIsoDate } from '../src/shared/date/date';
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
  truncateExcessDecimalsInput,
} from '../src/shared/money/money';
import { isBrandIconName, isBrandLineIconName } from '../src/shared/ui/brand-icons';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

const DIRECT_REPAYMENT_OPTION_ID = '__direct_repayment__';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function RepaymentScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();

  const [sheetTranslateY] = useState(() => new Animated.Value(0));
  const windowHeightRef = useRef(windowHeight);
  const dismissingRef = useRef(false);
  const draggingRef = useRef(false);
  const dragOriginYRef = useRef<number | null>(null);

  useEffect(() => {
    windowHeightRef.current = windowHeight;
  }, [windowHeight]);

  const finishSwipeDismiss = useCallback(
    (currentOffsetY = 0, velocityY = 0) => {
      if (dismissingRef.current) {
        return;
      }
      dismissingRef.current = true;
      Keyboard.dismiss();
      hapticLight();
      const targetY = Math.max(windowHeightRef.current, 600);
      const remaining = Math.max(80, targetY - currentOffsetY);
      const speed = Math.max(1200, Math.abs(velocityY));
      const duration = Math.max(115, Math.min(195, Math.round((remaining / speed) * 1000)));
      Animated.timing(sheetTranslateY, {
        toValue: targetY,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        router.back();
      });
    },
    [router, sheetTranslateY]
  );

  const springSheetBack = useCallback(() => {
    Animated.spring(sheetTranslateY, {
      toValue: 0,
      useNativeDriver: true,
      stiffness: 340,
      damping: 32,
      mass: 0.85,
    }).start();
  }, [sheetTranslateY]);

  // 顶栏与上下双卡全区共用单一零冲突下滑退出手势（采集首帧偏移彻底消除 RNGH v3 激活跳动）
  const sheetDismissPan = usePanGesture({
    enabled: true,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 8,
    failOffsetY: -10,
    failOffsetX: [-36, 36],
    onActivate: () => {
      if (dismissingRef.current) {
        return;
      }
      Keyboard.dismiss();
      draggingRef.current = true;
      dragOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!draggingRef.current || dismissingRef.current) {
        return;
      }
      if (dragOriginYRef.current === null) {
        dragOriginYRef.current = event.translationY;
      }
      const deltaY = Math.max(0, event.translationY - dragOriginYRef.current);
      sheetTranslateY.setValue(deltaY);
    },
    onDeactivate: (event) => {
      if (!draggingRef.current || dismissingRef.current) {
        return;
      }
      const deltaY = Math.max(0, event.translationY - (dragOriginYRef.current ?? 0));
      draggingRef.current = false;
      dragOriginYRef.current = null;
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, event.velocityY) * 0.14;
      if (projected > threshold || (event.velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, event.velocityY);
      } else {
        springSheetBack();
      }
    },
    onFinalize: () => {
      if (draggingRef.current && !dismissingRef.current) {
        draggingRef.current = false;
        dragOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  const params = useLocalSearchParams<{
    id?: string | string[];
    liabilityAccountId?: string | string[];
    /** 从详情页「去还这一期」带入的账期出账日（YYYY-MM-DD） */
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
  /** 选中来源账户 ID；为 DIRECT_REPAYMENT_OPTION_ID 时表示无账户直接还款 */
  const [selectedSourceId, setSelectedSourceId] = useState<string>(DIRECT_REPAYMENT_OPTION_ID);
  const [occurredOn, setOccurredOn] = useState(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  /** 还款手续费（元文本，默认空=0）；无账户直接还款时禁用 */
  const [feeInput, setFeeInput] = useState('');
  /** 还款方式：全额 / 按账期 / 提前还款（仅 credit 且已设出账日时展示选择） */
  const [repayMode, setRepayMode] = useState<'full' | 'cycle' | 'advance'>('full');
  const [cycleOptions, setCycleOptions] = useState<
    { statementDate: string; netCents: number; remainingCents: number; issued: boolean }[]
  >([]);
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

    void (async () => {
      const [allAccounts, loadedTx, usage] = await Promise.all([
        listAccounts(db, { includeArchived: true }),
        editId ? getTransactionById(db, editId) : Promise.resolve(null),
        countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -90)),
      ]);
      if (!active) {
        return;
      }

      const resolvedLiabilityId =
        loadedTx && loadedTx.type === 'repayment'
          ? loadedTx.accountId
          : (paramLiabilityId ?? '');
      const resolvedLiability = resolvedLiabilityId
        ? await getAccountById(db, resolvedLiabilityId)
        : null;
      if (!active) {
        return;
      }

      const currentSourceId =
        loadedTx && loadedTx.type === 'repayment' ? loadedTx.toAccountId : null;
      // 付款来源仅真实资金类资产账户（debt / lent 虚拟账户禁还款两端）
      const selectableAssets = allAccounts.filter(
        (acc) =>
          acc.kind === 'asset' &&
          acc.templateType !== 'debt' &&
          acc.templateType !== 'lent' &&
          ((!acc.isArchived && acc.isSelectable) || acc.id === currentSourceId)
      );

      setLiabilityAccount(resolvedLiability);
      setAssetAccounts(selectableAssets);
      setEditingItem(loadedTx && loadedTx.type === 'repayment' ? loadedTx : null);
      setUsageCounts(usage);

      // 信用账期选项：各期消费净额 + 按当前欠款就近抵扣后的剩余待还（最早账期优先）
      if (
        resolvedLiability &&
        resolvedLiability.templateType === 'credit' &&
        resolvedLiability.statementDay !== null
      ) {
        const day = resolvedLiability.statementDay;
        const today = getTodayIsoDate();
        const earliest = await findEarliestExpenseDate(db, resolvedLiability.id);
        const cycles = enumerateBillingCycles(day, today, earliest);
        const nets = await Promise.all(
          cycles.map((c) =>
            summarizeAccountTransactionsByDateRange(db, resolvedLiability.id, c.startDate, c.endDate)
          )
        );
        const allocated = allocateRepaymentToCycles(
          cycles.map((c, i) => ({ statementDate: c.statementDate, netCents: nets[i]!.netExpenseCents })),
          resolvedLiability.balanceCents < 0 ? Math.abs(resolvedLiability.balanceCents) : 0
        );
        if (!active) {
          return;
        }
        const options = cycles.map((c, i) => ({
          statementDate: c.statementDate,
          netCents: nets[i]!.netExpenseCents,
          remainingCents: allocated[i]!.remainingCents,
          issued: c.issued,
        }));
        setCycleOptions(options);
        if (isFirstInit) {
          const paramCycle = paramStatementDate
            ? options.find((o) => o.statementDate === paramStatementDate)
            : undefined;
          if (paramCycle) {
            setRepayMode('cycle');
            setSelectedCycleDate(paramCycle.statementDate);
            setDefaultAmountCents(Math.max(0, paramCycle.netCents));
          } else {
            // 默认选中最近一期已出账账期（供「按账期还款」即点即用）
            const latestIssued = [...options].reverse().find((o) => o.issued);
            setSelectedCycleDate(latestIssued?.statementDate ?? options.at(-1)?.statementDate ?? null);
          }
        }
      } else {
        setCycleOptions([]);
      }

      if (isFirstInit) {
        initializedKeyRef.current = initKey;
        setFormError(null);
        setAmountExpr('');

        if (loadedTx && loadedTx.type === 'repayment') {
          setDefaultAmountCents(loadedTx.amountCents);
          setSelectedSourceId(loadedTx.toAccountId ?? DIRECT_REPAYMENT_OPTION_ID);
          setOccurredOn(loadedTx.occurredOn);
          setNote(loadedTx.note);
        } else {
          // 带账期参数进入时默认金额已在账期选项处预填，这里只补齐来源 / 日期 / 备注
          if (!paramStatementDate) {
            const debtCents =
              resolvedLiability && resolvedLiability.balanceCents < 0
                ? Math.abs(resolvedLiability.balanceCents)
                : 0;
            setDefaultAmountCents(debtCents);
          }
          setSelectedSourceId(selectableAssets[0]?.id ?? DIRECT_REPAYMENT_OPTION_ID);
          setOccurredOn(getTodayIsoDate());
          setNote('');
          setFeeInput('');
        }
        // 编辑态回显关联手续费流水金额
        if (loadedTx && loadedTx.type === 'repayment' && loadedTx.toAccountId) {
          const feeRows = await findRepaymentFeeRows(db, loadedTx.id, loadedTx.toAccountId);
          if (active) {
            const feeTotal = feeRows.reduce((sum, row) => sum + row.amountCents, 0);
            setFeeInput(feeTotal > 0 ? (feeTotal / 100).toFixed(2) : '');
          }
        }
      }

      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [db, editId, paramLiabilityId, paramStatementDate, revision]);

  const isDirectRepayment = selectedSourceId === DIRECT_REPAYMENT_OPTION_ID;
  const selectedSourceAccount = useMemo(
    () =>
      isDirectRepayment
        ? null
        : (assetAccounts.find((acc) => acc.id === selectedSourceId) ?? null),
    [assetAccounts, isDirectRepayment, selectedSourceId]
  );

  /** 账户条按近 90 天常用度排序（不改选择推导） */
  const orderedAssetAccounts = useMemo(
    () => orderAccountsForRecording(assetAccounts, usageCounts),
    [assetAccounts, usageCounts]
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
      setDefaultAmountCents(Math.max(0, selectedCycle?.netCents ?? 0));
    } else {
      // 提前还款：尚未出账的本期消费净额预填，允许任意金额（不超过当前总欠款）
      const unissued = cycleOptions.find((o) => !o.issued);
      setDefaultAmountCents(Math.max(0, unissued?.netCents ?? 0));
    }
  };

  const handleSelectCycle = (statementDate: string) => {
    hapticLight();
    setSelectedCycleDate(statementDate);
    setAmountExpr('');
    const option = cycleOptions.find((o) => o.statementDate === statementDate);
    if (repayMode === 'cycle') {
      setDefaultAmountCents(Math.max(0, option?.netCents ?? 0));
    }
  };

  const handleShiftSelectedCycle = (deltaMonths: number) => {
    if (!selectedCycleDate || cycleOptions.length === 0) {
      return;
    }
    const next = addMonthsClamped(selectedCycleDate, deltaMonths);
    if (cycleOptions.some((o) => o.statementDate === next)) {
      handleSelectCycle(next);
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
          ? '留空默认该期消费净额'
          : repayMode === 'advance'
            ? '留空默认未出账消费净额'
            : '留空默认全额还清'
      : null;

  const handlePressKey = (key: AmountKey) => {
    setFormError(null);
    setAmountExpr((prev) => applyAmountKey(prev, key));
  };

  const handleEvaluate = () => {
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

  const handleSave = async () => {
    Keyboard.dismiss();
    setFormError(null);

    let amountCents: number;
    if (amountExpr.trim().length === 0) {
      if (defaultAmountCents > 0) {
        amountCents = defaultAmountCents;
      } else {
        hapticWarning();
        setFormError('请输入大于 0 的还款金额');
        return;
      }
    } else {
      const evaluated = evaluateAmountExpression(amountExpr);
      if (evaluated === null || evaluated <= 0) {
        hapticWarning();
        setFormError('请输入大于 0 的还款金额');
        return;
      }
      if (evaluated > MAX_AMOUNT_CENTS) {
        hapticWarning();
        setFormError('金额超出上限');
        return;
      }
      amountCents = evaluated;
    }

    // 新建还款不允许超过当前总欠款（编辑态按原逻辑允许任意正金额）
    if (!isEditing && liabilityAccount && amountCents > totalDebtCents) {
      hapticWarning();
      setFormError('还款金额不能超过当前总欠款');
      return;
    }

    // 手续费：>= 0 整数分；无账户直接还款无处扣费，禁用
    let feeCents = 0;
    if (feeInput.trim()) {
      const parsedFee = parseYuanToCents(feeInput.trim());
      if (parsedFee === null) {
        hapticWarning();
        setFormError('手续费格式无效（最多两位小数）');
        return;
      }
      feeCents = parsedFee;
    }
    if (feeCents > 0 && isDirectRepayment) {
      hapticWarning();
      setFormError('无账户直接还款不支持手续费，请先选择付款账户');
      return;
    }

    if (!isValidIsoDate(occurredOn)) {
      hapticWarning();
      setFormError('还款日期格式无效');
      return;
    }

    const finalSourceId = isDirectRepayment ? null : selectedSourceAccount?.id ?? null;
    if (!isDirectRepayment && !finalSourceId) {
      hapticWarning();
      setFormError('请选择转出资产账户，或选择「无账户支出」');
      return;
    }

    if (!liabilityAccount && !editingItem) {
      hapticWarning();
      setFormError('缺少目标负债账户');
      return;
    }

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

  const handleDelete = () => {
    if (!editId || !editingItem) {
      return;
    }
    Keyboard.dismiss();
    hapticLight();
    setDeleteError(null);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!editId || deleting) {
      return;
    }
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

  const backdropOpacity = sheetTranslateY.interpolate({
    inputRange: [0, 1, Math.max(240, windowHeight * 0.65)],
    outputRange: [0, 0.34, 0],
    extrapolate: 'clamp',
  });

  const liabilityName = liabilityAccount?.name ?? editingItem?.accountName ?? '负债账户';
  const liabilityCurrentBal = liabilityAccount
    ? describeAccountBalance(liabilityAccount)
    : null;
  const projectedLiabilityNetCents =
    liabilityAccount && effectivePreviewCents > 0 && !isEditing
      ? liabilityAccount.balanceCents + effectivePreviewCents
      : null;
  const liabilityProjectedBal =
    liabilityAccount && projectedLiabilityNetCents !== null
      ? describeAccountBalance({
          ...liabilityAccount,
          balanceCents: projectedLiabilityNetCents,
        })
      : null;
  const willFullyClearDebt =
    liabilityAccount !== null &&
    liabilityAccount.balanceCents < 0 &&
    projectedLiabilityNetCents === 0;

  const sourceCurrentBal = selectedSourceAccount
    ? describeAccountBalance(selectedSourceAccount)
    : null;
  const feePreviewCents = parseYuanToCents(feeInput.trim()) ?? 0;
  const sourceProjectedBal =
    selectedSourceAccount && effectivePreviewCents > 0 && !isEditing
      ? describeAccountBalance({
          ...selectedSourceAccount,
          balanceCents:
            selectedSourceAccount.balanceCents - effectivePreviewCents - feePreviewCents,
        })
      : null;
  const liabilityIconName = liabilityAccount?.icon ?? 'card-outline';
  const isLiabilityFullColorBrand =
    isBrandIconName(liabilityIconName) && !isBrandLineIconName(liabilityIconName);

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
          {
            backgroundColor: theme.colors.surface,
            transform: [{ translateY: sheetTranslateY }],
          },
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
            {/* 顶栏 + 上下双卡全区由单一无冲突下滑手势承接，任何位置下滑皆丝滑跟手退出 */}
            <GestureDetector gesture={sheetDismissPan}>
              <View style={styles.upperInteractiveArea}>
                {/* 顶栏 */}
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
                      {isEditing ? '编辑还款' : '负债还款'}
                    </Text>

                    {isEditing ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="删除还款记录"
                        onPress={handleDelete}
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

                {/* 还款方式与手续费（仅新建；账期选择仅 credit 且已设出账日） */}
                {!isEditing ? (
                  <View style={styles.optionsBlock}>
                    {hasBillingCycles ? (
                      <View style={styles.modeRow}>
                        {(
                          [
                            { key: 'full', label: '全额还款' },
                            { key: 'cycle', label: '按账期还款' },
                            { key: 'advance', label: '提前还款' },
                          ] as const
                        ).map((mode) => {
                          const selected = repayMode === mode.key;
                          return (
                            <Pressable
                              key={mode.key}
                              accessibilityRole="button"
                              accessibilityState={{ selected }}
                              onPress={() => handleSelectRepayMode(mode.key)}
                              style={({ pressed }) => [
                                styles.modePill,
                                {
                                  backgroundColor: selected
                                    ? theme.colors.actionSubtle
                                    : theme.colors.surfaceRaised,
                                  borderColor: selected ? theme.colors.action : theme.colors.border,
                                  borderWidth: theme.borderWidth.hairline,
                                  borderRadius: theme.radius.full,
                                },
                                pressed && { opacity: theme.opacity.pressed },
                              ]}
                            >
                              <Text
                                style={{
                                  color: selected
                                    ? theme.colors.actionTextOnSubtle
                                    : theme.colors.textSecondary,
                                  fontSize: theme.fontSize.xs,
                                  fontWeight: selected
                                    ? theme.fontWeight.semibold
                                    : theme.fontWeight.regular,
                                }}
                              >
                                {mode.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}

                    {hasBillingCycles && repayMode === 'cycle' && selectedCycle ? (
                      <View style={styles.cycleRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="上一期"
                          hitSlop={8}
                          onPress={() => handleShiftSelectedCycle(-1)}
                          style={({ pressed }) => [
                            styles.cycleNavBtn,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <AppIcon name="chevron-back" size={16} color={theme.colors.textSecondary} />
                        </Pressable>
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            textAlign: 'center',
                            color: theme.colors.textSecondary,
                            fontSize: theme.fontSize.xs,
                          }}
                        >
                          {`${formatBillingCycleLabel({ statementDate: selectedCycle.statementDate, startDate: '', endDate: selectedCycle.statementDate, issued: selectedCycle.issued })} · ${selectedCycle.issued ? '已出账' : '未出账'} · 剩余待还 ${formatCentsPlain(selectedCycle.remainingCents, false)}`}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="下一期"
                          hitSlop={8}
                          onPress={() => handleShiftSelectedCycle(1)}
                          style={({ pressed }) => [
                            styles.cycleNavBtn,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <AppIcon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
                        </Pressable>
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.feeRow,
                        {
                          backgroundColor: theme.colors.surfaceRaised,
                          borderColor: theme.colors.border,
                          borderWidth: theme.borderWidth.hairline,
                          borderRadius: theme.radius.md,
                          opacity: isDirectRepayment ? theme.opacity.disabled : 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: theme.colors.textSecondary,
                          fontSize: theme.fontSize.xs,
                        }}
                      >
                        手续费
                      </Text>
                      <TextInput
                        accessibilityLabel="还款手续费"
                        value={isDirectRepayment ? '' : feeInput}
                        onChangeText={(text) => {
                          setFeeInput(truncateExcessDecimalsInput(text));
                          if (formError) {
                            setFormError(null);
                          }
                        }}
                        editable={!isDirectRepayment}
                        keyboardType="decimal-pad"
                        placeholder={isDirectRepayment ? '无账户还款不可用' : '选填，元'}
                        placeholderTextColor={theme.colors.placeholder}
                        style={[
                          styles.feeInput,
                          styles.tabular,
                          { color: theme.colors.text },
                        ]}
                      />
                    </View>
                  </View>
                ) : null}

                {/* 上下双卡占满主舞台（与转账界面视觉和结构完全一致，切换来源零跳动） */}
                <View style={styles.routeStage}>
                  <View style={styles.cardsColumn}>
                    {/* 上卡：付款来源（资产账户 或 无账户支出，由键盘上方横向账户条统一选择） */}
                    <View
                      style={[
                        styles.routeCard,
                        theme.elevation.card,
                        {
                          backgroundColor: theme.colors.actionSubtle,
                          borderColor: theme.colors.action,
                          borderWidth: theme.borderWidth.focus,
                          paddingHorizontal: 15,
                          paddingVertical: 13,
                          borderRadius: theme.radius.lg,
                        },
                      ]}
                    >
                      <View style={styles.cardHeaderRow}>
                        <View style={styles.roleWrap}>
                          <View
                            style={[styles.roleDot, { backgroundColor: theme.colors.action }]}
                          />
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.actionTextOnSubtle,
                              fontSize: theme.fontSize.xs,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {isDirectRepayment ? '直接还款' : '付款账户'}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.activePill,
                            {
                              backgroundColor: theme.colors.surfaceRaised,
                              borderRadius: theme.radius.full,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: theme.colors.actionTextOnSubtle,
                              fontSize: 11,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            下方切换
                          </Text>
                        </View>
                      </View>

                      <View style={styles.cardMainRow}>
                        <View
                          style={[
                            styles.cardIconWrap,
                            // 全彩品牌图标满幅去壳；线框 / 普通图标保留底壳
                            !isDirectRepayment &&
                            selectedSourceAccount &&
                            isBrandIconName(selectedSourceAccount.icon) &&
                            !isBrandLineIconName(selectedSourceAccount.icon)
                              ? null
                              : {
                                  backgroundColor: theme.colors.surfaceRaised,
                                  borderRadius: theme.radius.md,
                                },
                          ]}
                        >
                          <AppIcon
                            name={
                              isDirectRepayment
                                ? 'cash-outline'
                                : (selectedSourceAccount?.icon ?? 'wallet-outline')
                            }
                            size={
                              !isDirectRepayment &&
                              selectedSourceAccount &&
                              isBrandIconName(selectedSourceAccount.icon) &&
                              !isBrandLineIconName(selectedSourceAccount.icon)
                                ? 44
                                : 22
                            }
                            color={theme.colors.action}
                          />
                        </View>

                        <View style={styles.cardNameCol}>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.actionTextOnSubtle,
                              fontSize: theme.fontSize.lg,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {isDirectRepayment
                              ? '无账户支出'
                              : (selectedSourceAccount?.name ?? '请选择付款账户')}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.tabular,
                              {
                                color: theme.colors.actionTextOnSubtle,
                                fontSize: theme.fontSize.xs,
                                marginTop: 2,
                                opacity: 0.85,
                              },
                            ]}
                          >
                            {isDirectRepayment
                              ? '仅减少负债欠款，不扣本地资产'
                              : sourceCurrentBal
                                ? `${sourceCurrentBal.caption} ${sourceCurrentBal.amountText}`
                                : '在下方横向列表点选账户'}
                          </Text>
                        </View>
                      </View>

                      {sourceProjectedBal ? (
                        <View
                          style={[
                            styles.previewStrip,
                            {
                              backgroundColor: theme.colors.surfaceRaised,
                              borderRadius: theme.radius.sm,
                            },
                          ]}
                        >
                          <Text
                            style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}
                          >
                            还款后
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.tabular,
                              {
                                color: sourceProjectedBal.isDebt
                                  ? theme.colors.expense
                                  : theme.colors.textSecondary,
                                fontSize: theme.fontSize.xs,
                                fontWeight: theme.fontWeight.semibold,
                              },
                            ]}
                          >
                            {sourceProjectedBal.caption} {sourceProjectedBal.amountText}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {/* 下卡：目标还款负债账户 */}
                    <View
                      style={[
                        styles.routeCard,
                        theme.elevation.card,
                        {
                          backgroundColor: theme.colors.surfaceRaised,
                          borderColor: theme.colors.border,
                          borderWidth: theme.borderWidth.hairline,
                          paddingHorizontal: 16,
                          paddingVertical: 14,
                          borderRadius: theme.radius.lg,
                        },
                      ]}
                    >
                      <View style={styles.cardHeaderRow}>
                        <View style={styles.roleWrap}>
                          <View
                            style={[styles.roleDot, { backgroundColor: theme.colors.warning }]}
                          />
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.textMuted,
                              fontSize: theme.fontSize.xs,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            还款负债
                          </Text>
                        </View>
                      </View>

                      <View style={styles.cardMainRow}>
                        <View
                          style={[
                            styles.cardIconWrap,
                            isLiabilityFullColorBrand
                              ? null
                              : {
                                  backgroundColor: theme.colors.warningSubtle,
                                  borderRadius: theme.radius.md,
                                },
                          ]}
                        >
                          <AppIcon
                            name={liabilityIconName}
                            size={isLiabilityFullColorBrand ? 44 : 22}
                            color={theme.colors.warningTextOnSubtle}
                          />
                        </View>

                        <View style={styles.cardNameCol}>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.text,
                              fontSize: theme.fontSize.lg,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {liabilityName}
                          </Text>
                          {liabilityCurrentBal ? (
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.tabular,
                                {
                                  color: liabilityCurrentBal.isDebt
                                    ? theme.colors.expense
                                    : theme.colors.textMuted,
                                  fontSize: theme.fontSize.xs,
                                  marginTop: 2,
                                },
                              ]}
                            >
                              {liabilityCurrentBal.caption} {liabilityCurrentBal.amountText}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      {liabilityProjectedBal ? (
                        <View
                          style={[
                            styles.previewStrip,
                            {
                              backgroundColor: willFullyClearDebt
                                ? theme.colors.incomeSubtle
                                : theme.colors.surface,
                              borderRadius: theme.radius.sm,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              color: willFullyClearDebt
                                ? theme.colors.incomeTextOnSubtle
                                : theme.colors.textMuted,
                              fontSize: theme.fontSize.xs,
                            }}
                          >
                            还款后
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.tabular,
                              {
                                color: willFullyClearDebt
                                  ? theme.colors.incomeTextOnSubtle
                                  : liabilityProjectedBal.isDebt
                                    ? theme.colors.expense
                                    : theme.colors.textSecondary,
                                fontSize: theme.fontSize.xs,
                                fontWeight: theme.fontWeight.semibold,
                              },
                            ]}
                          >
                            {willFullyClearDebt
                              ? '全额还清'
                              : `${liabilityProjectedBal.caption} ${liabilityProjectedBal.amountText}`}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  {/* 居中向下流向徽标 */}
                  <View pointerEvents="none" style={styles.flowAnchor}>
                    <View
                      style={[
                        styles.flowCircle,
                        theme.elevation.card,
                        {
                          backgroundColor: theme.colors.surfaceRaised,
                          borderColor: theme.colors.borderStrong,
                          borderWidth: theme.borderWidth.hairline,
                          borderRadius: theme.radius.full,
                        },
                      ]}
                    >
                      <AppIcon name="arrow-down" size={18} color={theme.colors.action} />
                    </View>
                  </View>
                </View>
              </View>
            </GestureDetector>

            {/* 底部复用统一横向账户条（含「无账户支出」+ 全部资产账户）与 4×4 自制计算键盘 */}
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
              onEvaluate={handleEvaluate}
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
                setFormError(null);
              }}
              occurredOn={occurredOn}
              onPressDate={() => {
                hapticLight();
                setDateSheetOpen(true);
              }}
              selectedCategoryLabel={isDirectRepayment ? '直接还款' : '资产账户还款'}
              formError={formError}
              notePlaceholder="账单还款、提前结清等..."
              noteAccessibilityLabel="还款备注"
              forceClearSecondary
              saveAccessibilityLabel={isEditing ? '保存还款修改' : '保存还款'}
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
  dismissContainer: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  sheetPage: {
    flex: 1,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  upperInteractiveArea: {
    flex: 1,
    minHeight: 0,
  },
  dragIndicatorRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 6,
    paddingBottom: 2,
  },
  dragIndicatorBar: {
    width: 34,
    height: 4,
  },
  topBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionsBlock: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 8,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modePill: {
    flex: 1,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cycleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cycleNavBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    minHeight: 38,
    gap: 8,
  },
  feeInput: {
    flex: 1,
    minHeight: 36,
    paddingVertical: 4,
    fontSize: 14,
    textAlign: 'right',
    includeFontPadding: false,
  },
  routeStage: {
    flex: 1,
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardsColumn: {
    flex: 1,
    gap: 14,
  },
  routeCard: {
    flex: 1,
    minHeight: 108,
    justifyContent: 'space-between',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  roleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  roleDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  activePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 6,
  },
  cardIconWrap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardNameCol: {
    flex: 1,
    minWidth: 0,
  },
  previewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  flowAnchor: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowCircle: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
