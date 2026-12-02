/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（顶部支出/收入/转账切换 + 底部大号金额与唯一实色「保存 / =」主按钮）、次（上方二级分类网格或上下占满整页的转账双卡 + 键盘上方统一横向直选账户条与日期触发块）、弱（顶部下滑抓手、关闭、分类管理入口、编辑态删除）
 * - 统一体验：支出、收入与转账完全复用键盘上方同一横向直选账户条；转账页聚焦上方「转出账户」或下方「转入账户」卡后直接在下方账户条点选切换，点选对端账户自动互换
 * - 动效与手势：配合透明模态从下向上滑入与返回向下滑出；采集首帧位移基准消除 RNGH v3 激活跳动，支持顶栏、转账双卡区及分类顶部顺滑跟手下滑退出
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
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  GestureDetector,
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { isTransferOnlyTemplate } from '../src/features/accounts/rules';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../src/features/accounts/account-order-rules';
import { countAccountUsage } from '../src/features/accounts/usage-query';
import { CategoryHierarchyPicker } from '../src/features/categories/components/CategoryHierarchyPicker';
import { buildCategoryTree } from '../src/features/categories/rules';
import { listCategories } from '../src/features/categories/service';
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
import {
  TransferRoutePanel,
  type TransferSlot,
} from '../src/features/transactions/components/TransferRoutePanel';
import { CounterpartyField } from '../src/features/transactions/components/CounterpartyField';
import {
  EMPTY_CATEGORY_ACCOUNT_MEMORY,
  isAccountSelectableForTxType,
  recordCategoryAccountMemory,
  resolveRememberedAccountId,
} from '../src/features/transactions/rules';
import {
  createTransaction,
  deleteTransaction,
  getCategoryAccountMemory,
  getCounterpartyBreakdown,
  getTransactionById,
  updateTransaction,
} from '../src/features/transactions/service';
import type {
  CategoryAccountMemory,
  TransactionListItem,
  TransactionType,
} from '../src/features/transactions/types';
import { getTodayIsoDate, isValidIsoDate, shiftIsoDate } from '../src/shared/date/date';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { centsToInputString, MAX_AMOUNT_CENTS } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

type RecordableTransactionType = Exclude<TransactionType, 'refund' | 'repayment' | 'adjustment'>;

const TYPE_TABS: readonly { value: RecordableTransactionType; label: string }[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function RecordScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();

  const [sheetTranslateY] = useState(() => new Animated.Value(0));
  const windowHeightRef = useRef(windowHeight);
  const scrollOffsetYRef = useRef(0);
  const dismissingRef = useRef(false);
  const headerDraggingRef = useRef(false);
  const headerOriginYRef = useRef<number | null>(null);
  const transferDraggingRef = useRef(false);
  const transferOriginYRef = useRef<number | null>(null);
  const bodyDraggingRef = useRef(false);
  const bodyOriginYRef = useRef<number | null>(null);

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

  // 顶部栏、抓手与转账双卡非滚动区：随时 1:1 零跳动顺滑跟手下滑退出
  const headerDismissPan = usePanGesture({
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
      headerDraggingRef.current = true;
      headerOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!headerDraggingRef.current || dismissingRef.current) {
        return;
      }
      if (headerOriginYRef.current === null) {
        headerOriginYRef.current = event.translationY;
      }
      const deltaY = Math.max(0, event.translationY - headerOriginYRef.current);
      sheetTranslateY.setValue(deltaY);
    },
    onDeactivate: (event) => {
      if (!headerDraggingRef.current || dismissingRef.current) {
        return;
      }
      const deltaY = Math.max(0, event.translationY - (headerOriginYRef.current ?? 0));
      headerDraggingRef.current = false;
      headerOriginYRef.current = null;
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, event.velocityY) * 0.14;
      if (projected > threshold || (event.velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, event.velocityY);
      } else {
        springSheetBack();
      }
    },
    onFinalize: () => {
      if (headerDraggingRef.current && !dismissingRef.current) {
        headerDraggingRef.current = false;
        headerOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  // 转账双卡非滚动主舞台：独立手势实例避免与顶栏 GestureDetector 共享同一 handler tag
  const transferDismissPan = usePanGesture({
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
      transferDraggingRef.current = true;
      transferOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!transferDraggingRef.current || dismissingRef.current) {
        return;
      }
      if (transferOriginYRef.current === null) {
        transferOriginYRef.current = event.translationY;
      }
      const deltaY = Math.max(0, event.translationY - transferOriginYRef.current);
      sheetTranslateY.setValue(deltaY);
    },
    onDeactivate: (event) => {
      if (!transferDraggingRef.current || dismissingRef.current) {
        return;
      }
      const deltaY = Math.max(0, event.translationY - (transferOriginYRef.current ?? 0));
      transferDraggingRef.current = false;
      transferOriginYRef.current = null;
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, event.velocityY) * 0.14;
      if (projected > threshold || (event.velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, event.velocityY);
      } else {
        springSheetBack();
      }
    },
    onFinalize: () => {
      if (transferDraggingRef.current && !dismissingRef.current) {
        transferDraggingRef.current = false;
        transferOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  // 分类滚动区：仅当已处于列表顶部（scrollOffsetY <= 2）时向下拉跟手滑出，不与正常滚动冲突
  const nativeScrollGesture = useNativeGesture({
    disableReanimated: true,
  });

  const bodyDismissPan = usePanGesture({
    enabled: true,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 12,
    failOffsetY: -12,
    failOffsetX: [-32, 32],
    onActivate: () => {
      if (dismissingRef.current || scrollOffsetYRef.current > 2) {
        bodyDraggingRef.current = false;
        return;
      }
      Keyboard.dismiss();
      bodyDraggingRef.current = true;
      bodyOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!bodyDraggingRef.current || dismissingRef.current) {
        return;
      }
      if (bodyOriginYRef.current === null) {
        bodyOriginYRef.current = event.translationY;
      }
      const deltaY = Math.max(0, event.translationY - bodyOriginYRef.current);
      sheetTranslateY.setValue(deltaY);
    },
    onDeactivate: (event) => {
      if (!bodyDraggingRef.current || dismissingRef.current) {
        return;
      }
      const deltaY = Math.max(0, event.translationY - (bodyOriginYRef.current ?? 0));
      bodyDraggingRef.current = false;
      bodyOriginYRef.current = null;
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, event.velocityY) * 0.14;
      if (projected > threshold || (event.velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, event.velocityY);
      } else {
        springSheetBack();
      }
    },
    onFinalize: () => {
      if (bodyDraggingRef.current && !dismissingRef.current) {
        bodyDraggingRef.current = false;
        bodyOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const bodyScrollGesture = useSimultaneousGestures(bodyDismissPan, nativeScrollGesture);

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
    prefilledType === 'income' || prefilledType === 'transfer' ? prefilledType : 'expense'
  );
  const [activeTransferSlot, setActiveTransferSlot] = useState<TransferSlot>('source');
  const [amountExpr, setAmountExpr] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  /** undefined = 自动展开当前选中分类所属一级；null = 用户手动收起 */
  const [expandedRootId, setExpandedRootId] = useState<string | null | undefined>(undefined);
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [occurredOn, setOccurredOn] = useState<string>(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  /** 转账对方（仅涉及欠款 / 借出账户时使用，空串沿用账户默认对方） */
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
    EMPTY_CATEGORY_ACCOUNT_MEMORY
  );
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});
  /**
   * 账户手动锁定状态：
   * - true：编辑旧账、复制再记、从特定账户详情进入，或本次手动点选过账户 → 切换分类不再自动改账户；
   * - false：普通新增记一笔 → 切换分类时按四层记忆规则自动带出上次使用账户。
   */
  const [accountLocked, setAccountLocked] = useState<boolean>(() =>
    Boolean(editId || copyFromId || prefilledAccountId)
  );
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!savedNotice) {
      return;
    }
    const timer = setTimeout(() => setSavedNotice(null), 1800);
    return () => clearTimeout(timer);
  }, [savedNotice]);

  useEffect(() => {
    let active = true;
    const initKey = `${editId ?? ''}|${copyFromId ?? ''}|${prefilledAccountId ?? ''}|${prefilledType ?? ''}`;
    const isFirstInit = initializedKeyRef.current !== initKey;

    void (async () => {
      const sourceTxId = editId ?? copyFromId;
      const [allAccounts, allCategories, loadedTx, memory, usage] = await Promise.all([
        listAccounts(db, { includeArchived: true }),
        listCategories(db, { includeArchived: true }),
        sourceTxId ? getTransactionById(db, sourceTxId) : Promise.resolve(null),
        getCategoryAccountMemory(db),
        countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
      ]);
      if (!active) {
        return;
      }

      const existingTx = editId ? loadedTx : null;
      const templateTx = !editId && copyFromId ? loadedTx : null;

      const visibleAccounts = allAccounts.filter(
        (acc) =>
          (!acc.isArchived && acc.isSelectable) ||
          (existingTx && (acc.id === existingTx.accountId || acc.id === existingTx.toAccountId)) ||
          (!existingTx &&
            !acc.isArchived &&
            prefilledType === 'transfer' &&
            prefilledAccountId === acc.id &&
            ((acc.templateType === 'debt' && acc.balanceCents < 0) ||
              (acc.templateType === 'lent' && acc.balanceCents > 0)))
      );
      setAccountUsage(usage);

      const existingCategory = existingTx?.categoryId
        ? allCategories.find((c) => c.id === existingTx.categoryId)
        : undefined;
      const visibleCategories = allCategories.filter(
        (cat) =>
          !cat.isArchived ||
          (existingCategory &&
            (cat.id === existingCategory.id || cat.id === existingCategory.parentId))
      );

      setAccounts(visibleAccounts);
      setCategories(visibleCategories);
      setAccountMemory(memory);
      setEditingItem(existingTx);

      if (isFirstInit) {
        initializedKeyRef.current = initKey;

        if (
          existingTx &&
          existingTx.type !== 'refund' &&
          existingTx.type !== 'repayment' &&
          existingTx.type !== 'adjustment'
        ) {
          setTxType(existingTx.type);
          setAmountExpr(centsToInputString(existingTx.amountCents));
          setCategoryId(existingTx.categoryId);
          setExpandedRootId(undefined);
          setAccountId(existingTx.accountId);
          setToAccountId(existingTx.toAccountId ?? '');
          setOccurredOn(existingTx.occurredOn);
          setNote(existingTx.note);
          setCounterparty(existingTx.counterparty);
          setAccountLocked(true);
        } else if (
          templateTx &&
          templateTx.type !== 'refund' &&
          templateTx.type !== 'repayment' &&
          templateTx.type !== 'adjustment'
        ) {
          setTxType(templateTx.type);
          setAmountExpr(centsToInputString(templateTx.amountCents));
          const copiedCategoryId =
            templateTx.categoryId && visibleCategories.some((c) => c.id === templateTx.categoryId)
              ? templateTx.categoryId
              : null;
          setCategoryId(copiedCategoryId);
          setExpandedRootId(undefined);
          const rawCopiedAccount = visibleAccounts.find((a) => a.id === templateTx.accountId);
          const copiedSourceValid =
            rawCopiedAccount && isAccountSelectableForTxType(rawCopiedAccount, templateTx.type);
          const copiedSource = copiedSourceValid
            ? rawCopiedAccount.id
            : templateTx.type === 'transfer'
              ? (visibleAccounts[0]?.id ?? '')
              : resolveRememberedAccountId({
                  txType: templateTx.type,
                  categoryId: copiedCategoryId,
                  categories: visibleCategories,
                  accounts: visibleAccounts,
                  memory,
                });
          const copiedTarget =
            (templateTx.toAccountId &&
              visibleAccounts.find((a) => a.id === templateTx.toAccountId)?.id) ||
            visibleAccounts.find((a) => a.id !== copiedSource)?.id ||
            '';
          setAccountId(copiedSource);
          setToAccountId(copiedTarget);
          setOccurredOn(getTodayIsoDate());
          setNote(templateTx.note);
          setCounterparty(templateTx.counterparty);
          setAccountLocked(Boolean(copiedSourceValid));
        } else {
          const initialType: RecordableTransactionType =
            prefilledType === 'income' || prefilledType === 'transfer' ? prefilledType : 'expense';
          const prefilledAcc = prefilledAccountId
            ? visibleAccounts.find((a) => a.id === prefilledAccountId)?.id
            : undefined;

          // 预填账户须满足当前类型的模板交易限制（debt/lent 仅转账、投资理财禁支出），不满足则回退记忆规则
          const prefilledUsable =
            prefilledAcc && isAccountSelectableForTxType(
              visibleAccounts.find((a) => a.id === prefilledAcc)!,
              initialType
            )
              ? prefilledAcc
              : undefined;
          let initialSource = prefilledUsable ?? '';
          if (!initialSource && initialType !== 'transfer') {
            const firstCategoryId =
              buildCategoryTree(visibleCategories.filter((c) => c.type === initialType))[0]
                ?.category.id ?? null;
            initialSource = resolveRememberedAccountId({
              txType: initialType,
              categoryId: firstCategoryId,
              categories: visibleCategories,
              accounts: visibleAccounts,
              memory,
            });
          }
          if (!initialSource) {
            initialSource = visibleAccounts[0]?.id ?? '';
          }
          let initialTarget = visibleAccounts.find((a) => a.id !== initialSource)?.id ?? '';
          // 欠款账户「转账还款」：欠款是转入方，付款账户取首个可记支出的账户
          const prefilledAccount = visibleAccounts.find((a) => a.id === prefilledUsable);
          if (initialType === 'transfer' && prefilledAccount?.templateType === 'debt') {
            const payer = visibleAccounts.find(
              (a) => a.id !== prefilledAccount.id && isAccountSelectableForTxType(a, 'expense')
            );
            initialTarget = prefilledAccount.id;
            initialSource = payer?.id ?? initialSource;
            if (initialSource === initialTarget) {
              initialSource = visibleAccounts.find((a) => a.id !== initialTarget)?.id ?? '';
            }
          }

          setAccountId(initialSource);
          setToAccountId(initialTarget);
          setAccountLocked(Boolean(prefilledAcc));
        }
      } else {
        // 后续因「再记」或分类管理返回触发的数据刷新，仅兜底失效账户，不打断当前表单选择
        const fallbackSource = visibleAccounts[0]?.id ?? '';
        setAccountId((prev) =>
          prev && visibleAccounts.some((a) => a.id === prev) ? prev : fallbackSource
        );
        setToAccountId((prev) =>
          prev && visibleAccounts.some((a) => a.id === prev)
            ? prev
            : (visibleAccounts.find((a) => a.id !== fallbackSource)?.id ?? '')
        );
      }

      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [db, editId, copyFromId, prefilledAccountId, prefilledType, revision]);

  const activeCategoriesForType = useMemo(() => {
    if (txType === 'transfer') {
      return [];
    }
    return categories.filter((c) => c.type === txType);
  }, [categories, txType]);

  const categoryTree = useMemo(
    () => buildCategoryTree(activeCategoriesForType),
    [activeCategoriesForType]
  );

  const effectiveCategoryId = useMemo(() => {
    if (txType === 'transfer') {
      return null;
    }
    if (categoryId && activeCategoriesForType.some((c) => c.id === categoryId)) {
      return categoryId;
    }
    return categoryTree[0]?.category.id ?? null;
  }, [txType, categoryId, activeCategoriesForType, categoryTree]);

  const selectedCategoryInfo = useMemo(() => {
    if (!effectiveCategoryId) {
      return null;
    }
    const selected = activeCategoriesForType.find((c) => c.id === effectiveCategoryId);
    if (!selected) {
      return null;
    }
    if (selected.parentId) {
      const parent = activeCategoriesForType.find((c) => c.id === selected.parentId);
      return {
        rootId: parent ? parent.id : selected.id,
        label: parent ? `${parent.name} · ${selected.name}` : selected.name,
      };
    }
    return {
      rootId: selected.id,
      label: selected.name,
    };
  }, [effectiveCategoryId, activeCategoriesForType]);

  const effectiveExpandedRootId = useMemo(() => {
    if (expandedRootId === null) {
      return null;
    }
    if (expandedRootId !== undefined) {
      const exists = categoryTree.some(
        (n) => n.category.id === expandedRootId && n.children.length > 0
      );
      return exists ? expandedRootId : null;
    }
    const defaultRootId = selectedCategoryInfo?.rootId ?? categoryTree[0]?.category.id ?? null;
    if (!defaultRootId) {
      return null;
    }
    const targetNode = categoryTree.find((n) => n.category.id === defaultRootId);
    return targetNode && targetNode.children.length > 0 ? defaultRootId : null;
  }, [expandedRootId, categoryTree, selectedCategoryInfo]);

  const effectiveToAccountId = useMemo(() => {
    if (txType !== 'transfer') {
      return '';
    }
    if (toAccountId && toAccountId !== accountId && accounts.some((a) => a.id === toAccountId)) {
      return toAccountId;
    }
    return accounts.find((a) => a.id !== accountId)?.id ?? '';
  }, [txType, toAccountId, accountId, accounts]);

  const evaluatedAmountCents = useMemo(
    () => evaluateAmountExpression(amountExpr),
    [amountExpr]
  );

  const handleSwapTransferAccounts = () => {
    if (!accountId || !effectiveToAccountId) {
      return;
    }
    const prevFrom = accountId;
    setAccountId(effectiveToAccountId);
    setToAccountId(prevFrom);
    setFormError(null);
  };

  const handleSelectTxType = (nextType: RecordableTransactionType) => {
    Keyboard.dismiss();
    if (nextType === txType) {
      return;
    }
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

      // 新增记账切换「支出 ↔ 收入」时解除单次手动锁定，按新类型默认分类记忆自动带出账户
      if (!isEditing && !prefilledAccountId) {
        setAccountLocked(false);
        const rememberedAccountId = resolveRememberedAccountId({
          txType: nextType,
          categoryId: nextDefaultCategoryId,
          categories,
          accounts,
          memory: accountMemory,
        });
        if (rememberedAccountId) {
          setAccountId(rememberedAccountId);
        }
      }
      // 已选账户在新类型下不可用（debt/lent 仅转账、投资理财禁支出）时回退到新类型首个可选账户
      setAccountId((prev) => {
        const current = accounts.find((a) => a.id === prev);
        if (current && isAccountSelectableForTxType(current, nextType)) {
          return prev;
        }
        return accounts.find((a) => isAccountSelectableForTxType(a, nextType))?.id ?? prev;
      });
    }
  };

  const handleSelectCategory = (pickedCategoryId: string) => {
    Keyboard.dismiss();
    setCategoryId(pickedCategoryId);
    if (formError) {
      setFormError(null);
    }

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
        if (pickedId === effectiveToAccountId) {
          handleSwapTransferAccounts();
        } else {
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
    if (formError) {
      setFormError(null);
    }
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

  const handleSave = async (continueRecording: boolean) => {
    if (saving) {
      return;
    }
    Keyboard.dismiss();
    setFormError(null);

    const amountCents = evaluateAmountExpression(amountExpr);
    if (amountCents === null || amountCents <= 0) {
      hapticWarning();
      setFormError('请输入大于 0 的金额');
      return;
    }
    if (amountCents > MAX_AMOUNT_CENTS) {
      hapticWarning();
      setFormError('金额超出上限');
      return;
    }
    if (!isValidIsoDate(occurredOn)) {
      hapticWarning();
      setFormError('日期格式无效');
      return;
    }
    if (!accountId) {
      hapticWarning();
      setFormError('请选择账户');
      return;
    }
    if (txType === 'transfer') {
      if (!effectiveToAccountId || effectiveToAccountId === accountId) {
        hapticWarning();
        setFormError('转出与转入账户不能相同');
        return;
      }
    } else if (!effectiveCategoryId) {
      hapticWarning();
      setFormError('请选择分类');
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

      if (editId) {
        await updateTransaction(db, editId, payload);
      } else {
        await createTransaction(db, payload);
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
            })
          );
        }
        // 进入下一笔：普通新增重置手动锁定，重新跟随分类记忆；从特定账户进入则维持该账户锁定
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

  const getTabAccentColor = (tab: RecordableTransactionType) =>
    tab === 'expense'
      ? theme.colors.expense
      : tab === 'income'
        ? theme.colors.income
        : theme.colors.transfer;

  const backdropOpacity = sheetTranslateY.interpolate({
    inputRange: [0, 1, Math.max(240, windowHeight * 0.65)],
    outputRange: [0, 0.34, 0],
    extrapolate: 'clamp',
  });

  // 转账涉及的欠款 / 借出账户（决定是否需要记录对方）
  const ledgerAccount =
    txType === 'transfer'
      ? (accounts.find(
          (acc) =>
            (acc.id === accountId || acc.id === effectiveToAccountId) &&
            isTransferOnlyTemplate(acc.templateType)
        ) ?? null)
      : null;

  useEffect(() => {
    if (!ledgerAccount) {
      return;
    }
    let active = true;
    void getCounterpartyBreakdown(db, ledgerAccount).then((items) => {
      if (active) {
        setCounterpartyNames(items.map((item) => item.counterparty).filter(Boolean));
      }
    });
    return () => {
      active = false;
    };
  }, [db, ledgerAccount]);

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

  // 记账账户条呈现顺序 = 近 90 天常用度 + 手动 sortOrder（只改列表顺序，不改任何默认选中推导）；
  // 按当前类型过滤模板交易限制（expense 剔除投资理财，debt/lent 仅转账），编辑回填账户始终保留
  const keypadAccounts = useMemo(() => {
    const filtered = accounts.filter(
      (acc) =>
        isAccountSelectableForTxType(acc, txType) ||
        acc.id === accountId ||
        (txType === 'transfer' && acc.id === effectiveToAccountId)
    );
    return orderAccountsForRecording(filtered, accountUsage);
  }, [accounts, txType, accountId, effectiveToAccountId, accountUsage]);

  return (
    <View style={styles.dismissContainer}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* 向下滑动拖拽露出底页时显示柔和遮罩 */}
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
          {/* 顶部下拉退出热区：轻抓手条 + 关闭 + 支出/收入/转账切换 + 管理/删除入口 */}
          <GestureDetector gesture={headerDismissPan}>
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

              <View
                style={[
                  styles.topBar,
                  {
                    paddingHorizontal: theme.spacing.sm,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="关闭"
                  onPress={() => {
                    hapticLight();
                    router.back();
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.topIconBtn,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="close" size={24} color={theme.colors.text} />
                </Pressable>

                <View style={styles.tabGroup}>
                  {TYPE_TABS.map((tab) => {
                    const selected = txType === tab.value;
                    return (
                      <Pressable
                        key={tab.value}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        onPress={() => handleSelectTxType(tab.value)}
                        style={styles.tabItem}
                      >
                        <Text
                          style={{
                            color: selected ? theme.colors.text : theme.colors.textMuted,
                            fontSize: theme.fontSize.base,
                            fontWeight: selected
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                          }}
                        >
                          {tab.label}
                        </Text>
                        <View
                          style={[
                            styles.tabIndicator,
                            {
                              backgroundColor: selected
                                ? getTabAccentColor(tab.value)
                                : 'transparent',
                              borderRadius: theme.radius.full,
                            },
                          ]}
                        />
                      </Pressable>
                    );
                  })}
                </View>

                {isEditing ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="删除记录"
                    onPress={handleDelete}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.topIconBtn,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="trash-outline" size={21} color={theme.colors.expense} />
                  </Pressable>
                ) : txType !== 'transfer' ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="分类管理"
                    onPress={() => {
                      hapticLight();
                      router.push('/categories');
                    }}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.topIconBtn,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="options-outline" size={22} color={theme.colors.textSecondary} />
                  </Pressable>
                ) : (
                  <View style={styles.topIconBtn} />
                )}
              </View>
            </View>
          </GestureDetector>

          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            keyboardVerticalOffset={topInset}
          >
            {/* 上方主区域：支出/收入显示可滚二级分类网格；转账显示上下占满整页的转出/转入双卡 */}
            {txType !== 'transfer' ? (
              <GestureDetector gesture={bodyScrollGesture}>
                <ScrollView
                  style={styles.flex}
                  keyboardShouldPersistTaps="handled"
                  scrollEventThrottle={16}
                  onScroll={(e) => {
                    scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
                  }}
                  contentContainerStyle={{
                    paddingHorizontal: theme.spacing.sm,
                    paddingTop: theme.spacing.sm,
                    paddingBottom: theme.spacing.lg,
                  }}
                >
                  <CategoryHierarchyPicker
                    nodes={categoryTree}
                    selectedCategoryId={effectiveCategoryId}
                    expandedRootId={effectiveExpandedRootId}
                    onSelectCategory={handleSelectCategory}
                    onToggleExpand={(rootId) => setExpandedRootId(rootId)}
                  />
                </ScrollView>
              </GestureDetector>
            ) : (
              <GestureDetector gesture={transferDismissPan}>
                <View style={styles.flex}>
                  <TransferRoutePanel
                    accounts={accounts}
                    sourceAccountId={accountId}
                    targetAccountId={effectiveToAccountId}
                    activeSlot={activeTransferSlot}
                    onChangeActiveSlot={setActiveTransferSlot}
                    amountCents={evaluatedAmountCents}
                    onSwap={handleSwapTransferAccounts}
                  />
                </View>
              </GestureDetector>
            )}

            {ledgerAccount ? (
              <CounterpartyField
                value={counterparty}
                onChange={setCounterparty}
                fallback={ledgerAccount.counterparty ?? ''}
                suggestions={counterpartyNames}
              />
            ) : null}

            {/* 「再记」轻量保存反馈 */}
            {savedNotice ? (
              <View
                pointerEvents="none"
                style={[
                  styles.savedToast,
                  {
                    backgroundColor: theme.colors.actionSubtle,
                    borderRadius: theme.radius.full,
                    marginBottom: theme.spacing.sm,
                  },
                ]}
              >
                <AppIcon name="checkmark" size={14} color={theme.colors.actionTextOnSubtle} />
                <Text
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                    marginLeft: theme.spacing.xs,
                  }}
                >
                  {savedNotice}
                </Text>
              </View>
            ) : null}

            {/* 下方输入栏 + 统一横向账户条 + 自制数字计算键盘 */}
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

          {/* 自制底部日期面板 */}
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
  dismissContainer: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  sheetPage: {
    flex: 1,
  },
  flex: {
    flex: 1,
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
  tabGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 24,
  },
  tabItem: {
    minHeight: 44,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabIndicator: {
    width: 24,
    height: 3,
    marginTop: 4,
  },
  savedToast: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
});
