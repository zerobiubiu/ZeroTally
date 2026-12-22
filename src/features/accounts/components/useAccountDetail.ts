import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, Easing } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import type { SqlExecutor } from '../../../db/types';
import { copyTextToClipboard } from '../../../shared/clipboard/clipboard';
import { getTodayIsoDate } from '../../../shared/date/date';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { listCategories } from '../../categories/service';
import type { Category } from '../../categories/types';
import {
  getSettleCategoryMemory,
  saveSettleCategoryMemory,
  type SettleCategoryMemory,
} from '../../settings';
import {
  DEFAULT_LEDGER_PAGE_SIZE,
  mergePaginatedTransactions,
  shouldTriggerLazyLoadMore,
} from '../../transactions/pagination-rules';
import { groupTransactionsByDay } from '../../transactions/rules';
import {
  getAccountBalanceFlows,
  getCreditCycles,
  getMergedCounterpartyBreakdown,
  listAccountTransactionsPage,
  settleAccountBalance,
  type CreditCycle,
} from '../../transactions/service';
import type { TransactionListItem } from '../../transactions/types';
import { billingStatementDateForOccurrence } from '../rules/billing-cycle-rules';
import {
  computeDetailCollapseRange,
  resolveFloatingActionVisibility,
} from '../rules/detail-scroll-rules';
import type { BalanceFlow } from '../rules/interest-rules';
import { getAccountById } from '../service';
import type { Account } from '../types';

export interface AccountDetailLedger {
  accountId: string;
  flows: readonly BalanceFlow[];
  parties: readonly { counterparty: string; balanceCents: number; mergedCents: number }[];
}

interface UseAccountDetailParams {
  db: SqlExecutor;
  accountId: string;
  revision: number;
  notifyChange: () => void;
  scrollViewRef: RefObject<ComponentRef<typeof Animated.ScrollView> | null>;
}

/**
 * 账户详情页数据加载、分页流水、信用账期滑切、吸顶收起与底部 FAB 动画编排 Hook。
 */
export function useAccountDetail({
  db,
  accountId,
  revision,
  notifyChange,
  scrollViewRef,
}: UseAccountDetailParams) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loadedAccountId, setLoadedAccountId] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [hasMoreTx, setHasMoreTx] = useState(false);
  const [loadingMoreTx, setLoadingMoreTx] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [settleMemory, setSettleMemory] = useState<SettleCategoryMemory>({
    incomeCategoryId: null,
    expenseCategoryId: null,
  });
  const [balanceDays, setBalanceDays] = useState<ReadonlySet<string>>(() => new Set());
  const [settleOpen, setSettleOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [heroCardHeight, setHeroCardHeight] = useState(196);
  const [miniCardInteractive, setMiniCardInteractive] = useState(false);
  const [fabVisible, setFabVisible] = useState(true);
  /** 平账弹窗预填目标（利息计入余额通道），null=常规空输入 */
  const [settlePrefillCents, setSettlePrefillCents] = useState<number | null>(null);
  /** 本次平账是否为利息入账（提交后顺延计息起点） */
  const [settleAsInterest, setSettleAsInterest] = useState(false);
  /** 信用账期：当前查看期出账日（null=本期未出账）与区间聚合 */
  const [cycleStatementDate, setCycleStatementDate] = useState<string | null>(null);
  const [cycles, setCycles] = useState<readonly CreditCycle[]>([]);
  /** 欠款 / 借出：计息所需余额变动流、本账户对方子账、同名对方跨账户合并净额 */
  const [ledger, setLedger] = useState<AccountDetailLedger | null>(null);

  const [scrollY] = useState(() => new Animated.Value(0));
  const [fabAnim] = useState(() => new Animated.Value(1));
  const [cycleTranslateX] = useState(() => new Animated.Value(0));
  const cycleDraggingRef = useRef(false);
  const shiftCycleRef = useRef<(deltaMonths: number) => void>(() => {});
  const prevScrollYRef = useRef(0);
  const accumulatedDeltaYRef = useRef(0);
  const fabVisibleRef = useRef(true);
  const miniInteractiveRef = useRef(false);
  const collapseRangeRef = useRef(computeDetailCollapseRange(196));
  const requestSeqRef = useRef(0);
  const loadedTxCountRef = useRef(0);
  const hasMoreTxRef = useRef(false);
  const loadingMoreTxRef = useRef(false);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const checkLazyLoadRef = useRef<(offsetY: number) => void>(() => {});
  const lastAccountIdRef = useRef<string | undefined>(undefined);

  const collapseRange = useMemo(
    () => computeDetailCollapseRange(heroCardHeight),
    [heroCardHeight]
  );

  useEffect(() => {
    collapseRangeRef.current = collapseRange;
  }, [collapseRange]);

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const seq = ++requestSeqRef.current;
    const isSameAccount = lastAccountIdRef.current === accountId;
    lastAccountIdRef.current = accountId;
    loadingMoreTxRef.current = false;
    const initialLimit = isSameAccount
      ? Math.max(DEFAULT_LEDGER_PAGE_SIZE, loadedTxCountRef.current)
      : DEFAULT_LEDGER_PAGE_SIZE;

    void (async () => {
      const [acc, page, cats, memory] = await Promise.all([
        getAccountById(db, accountId),
        listAccountTransactionsPage(db, accountId, { limit: initialLimit, offset: 0 }),
        listCategories(db),
        getSettleCategoryMemory(db),
      ]);
      if (requestSeqRef.current === seq) {
        loadedTxCountRef.current = page.items.length;
        hasMoreTxRef.current = page.hasMore;
        setAccount(acc);
        setLoadedAccountId(accountId);
        setTransactions(page.items);
        setHasMoreTx(page.hasMore);
        setLoadingMoreTx(false);
        setCategories(cats);
        setSettleMemory(memory);
      }
    })();

    return () => {
      requestSeqRef.current += 1;
    };
  }, [db, accountId, revision]);

  const loadMoreAccountTransactions = useCallback(() => {
    if (!accountId || !hasMoreTxRef.current || loadingMoreTxRef.current) {
      return;
    }
    const seq = requestSeqRef.current;
    loadingMoreTxRef.current = true;
    setLoadingMoreTx(true);

    void (async () => {
      try {
        const page = await listAccountTransactionsPage(db, accountId, {
          limit: DEFAULT_LEDGER_PAGE_SIZE,
          offset: loadedTxCountRef.current,
        });
        if (requestSeqRef.current !== seq) {
          return;
        }
        setTransactions((prev) => {
          const merged = mergePaginatedTransactions(prev, page.items);
          loadedTxCountRef.current = merged.length;
          return merged;
        });
        hasMoreTxRef.current = page.hasMore;
        setHasMoreTx(page.hasMore);
      } finally {
        if (requestSeqRef.current === seq) {
          loadingMoreTxRef.current = false;
          setLoadingMoreTx(false);
        }
      }
    })();
  }, [accountId, db]);

  const checkLazyLoad = useCallback(
    (offsetY: number) => {
      if (
        shouldTriggerLazyLoadMore({
          contentOffsetY: offsetY,
          layoutHeight: viewportHeightRef.current,
          contentHeight: contentHeightRef.current,
          hasMore: hasMoreTxRef.current,
          loadingMore: loadingMoreTxRef.current,
        })
      ) {
        loadMoreAccountTransactions();
      }
    },
    [loadMoreAccountTransactions]
  );

  useEffect(() => {
    checkLazyLoadRef.current = checkLazyLoad;
  }, [checkLazyLoad]);

  useEffect(() => {
    if (!copiedField) {
      return;
    }
    const timer = setTimeout(() => setCopiedField(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedField]);

  const animateFabVisibility = useCallback(
    (nextVisible: boolean) => {
      if (fabVisibleRef.current === nextVisible) {
        return;
      }
      fabVisibleRef.current = nextVisible;
      setFabVisible(nextVisible);
      if (nextVisible) {
        Animated.spring(fabAnim, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 360,
          damping: 28,
          mass: 0.85,
        }).start();
      } else {
        Animated.timing(fabAnim, {
          toValue: 0,
          duration: 165,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      }
    },
    [fabAnim]
  );

  const [onAnimatedScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
      useNativeDriver: true,
    })
  );

  useEffect(() => {
    const listenerId = scrollY.addListener(({ value: y }) => {
      // 1. 底部悬浮「记一笔」显隐判定
      const nextFab = resolveFloatingActionVisibility({
        scrollY: y,
        prevScrollY: prevScrollYRef.current,
        currentlyVisible: fabVisibleRef.current,
        accumulatedDeltaY: accumulatedDeltaYRef.current,
      });
      prevScrollYRef.current = y;
      accumulatedDeltaYRef.current = nextFab.accumulatedDeltaY;
      if (nextFab.visible !== fabVisibleRef.current) {
        animateFabVisibility(nextFab.visible);
      }

      // 2. 吸顶小卡片交互开关（跨过可见阈值才切换，避免滚动期高频重渲染）
      const shouldEnableMini = y >= collapseRangeRef.current.startY + 12;
      if (shouldEnableMini !== miniInteractiveRef.current) {
        miniInteractiveRef.current = shouldEnableMini;
        setMiniCardInteractive(shouldEnableMini);
      }

      // 3. 抵达 90% 滚动位置时触底懒加载下一页老流水（解除 1000 笔上限）
      checkLazyLoadRef.current(y);
    });
    return () => {
      scrollY.removeListener(listenerId);
    };
  }, [scrollY, animateFabVisibility]);

  const sections = useMemo(
    () => groupTransactionsByDay(transactions, 'native'),
    [transactions]
  );
  const todayIso = getTodayIsoDate();
  const showYearInSections = useMemo(
    () => transactions.some((item) => item.occurredOn.slice(0, 4) !== todayIso.slice(0, 4)),
    [transactions, todayIso]
  );

  const toggleDayBalance = useCallback((day: string) => {
    hapticLight();
    setBalanceDays((prev) => {
      const next = new Set(prev);
      if (next.has(day)) {
        next.delete(day);
      } else {
        next.add(day);
      }
      return next;
    });
  }, []);

  const handleCopy = (field: string, value: string) => {
    copyTextToClipboard(value);
    hapticLight();
    setCopiedField(field);
  };

  const handleExpandHeroCard = () => {
    hapticLight();
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    animateFabVisibility(true);
  };

  const handleScrollViewportLayout = (height: number) => {
    viewportHeightRef.current = height;
    checkLazyLoad(prevScrollYRef.current);
  };

  const handleScrollContentSizeChange = (height: number) => {
    contentHeightRef.current = height;
    checkLazyLoad(prevScrollYRef.current);
  };

  const handleHeroLayout = (height: number) => {
    const h = Math.round(height);
    if (h > 0 && Math.abs(h - heroCardHeight) > 2) {
      setHeroCardHeight(h);
    }
  };

  const statementDay = account?.statementDay ?? null;
  const statementDayRule = account?.statementDayRule ?? 'next';
  const isCreditWithCycle = account?.templateType === 'credit' && statementDay !== null;
  const currentCycleStatement = isCreditWithCycle
    ? billingStatementDateForOccurrence(statementDay!, todayIso, statementDayRule)
    : null;
  const viewedStatementDate = cycleStatementDate ?? currentCycleStatement;
  const viewedCycle =
    cycles.find((cycle) => cycle.statementDate === viewedStatementDate) ??
    cycles[cycles.length - 1] ??
    null;
  const resolvedStatementDate = viewedCycle?.statementDate ?? viewedStatementDate;
  const activeLedger = ledger && account && ledger.accountId === account.id ? ledger : null;

  const animateCycleTransition = useCallback(
    (direction: 'prev' | 'next') => {
      cycleTranslateX.setValue(direction === 'next' ? 24 : -24);
      Animated.spring(cycleTranslateX, {
        toValue: 0,
        useNativeDriver: true,
        stiffness: 340,
        damping: 28,
        mass: 0.8,
      }).start();
    },
    [cycleTranslateX]
  );

  const springCycleBack = useCallback(() => {
    Animated.spring(cycleTranslateX, {
      toValue: 0,
      useNativeDriver: true,
      stiffness: 340,
      damping: 28,
      mass: 0.85,
    }).start();
  }, [cycleTranslateX]);

  const handleShiftCycle = useCallback(
    (deltaMonths: number) => {
      if (!resolvedStatementDate || !currentCycleStatement) {
        return;
      }
      const index = cycles.findIndex((cycle) => cycle.statementDate === resolvedStatementDate);
      const next = cycles[index + deltaMonths]?.statementDate;
      if (!next) {
        springCycleBack();
        return;
      }
      hapticSelection();
      setCycleStatementDate(next === currentCycleStatement ? null : next);
      animateCycleTransition(deltaMonths > 0 ? 'next' : 'prev');
    },
    [animateCycleTransition, currentCycleStatement, cycles, resolvedStatementDate, springCycleBack]
  );

  useEffect(() => {
    shiftCycleRef.current = handleShiftCycle;
  }, [handleShiftCycle]);

  // 信用账期区左右滑切期：activeOffsetX ±12px 优先识别水平滑切，failOffsetY ±14px 礼让外层竖向滚动
  const cyclePanGesture = usePanGesture({
    enabled: isCreditWithCycle && cycles.length > 1,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      cycleDraggingRef.current = true;
    },
    onUpdate: (event) => {
      if (!cycleDraggingRef.current) {
        return;
      }
      const damped = Math.max(-28, Math.min(28, event.translationX * 0.45));
      cycleTranslateX.setValue(damped);
    },
    onDeactivate: (event) => {
      if (!cycleDraggingRef.current) {
        return;
      }
      cycleDraggingRef.current = false;
      const projected = event.translationX + event.velocityX * 0.12;
      if (projected < -36 || (event.velocityX < -420 && event.translationX < -12)) {
        shiftCycleRef.current(1);
      } else if (projected > 36 || (event.velocityX > 420 && event.translationX > 12)) {
        shiftCycleRef.current(-1);
      } else {
        springCycleBack();
      }
    },
    onFinalize: (_event) => {
      if (cycleDraggingRef.current) {
        cycleDraggingRef.current = false;
        springCycleBack();
      }
    },
  });

  // 信用账期：与还款页共用同一口径
  useEffect(() => {
    if (!account || account.templateType !== 'credit') {
      return;
    }
    let active = true;
    void getCreditCycles(db, account, todayIso).then((items) => {
      if (active) {
        setCycles(items);
      }
    });
    return () => {
      active = false;
    };
  }, [db, account, todayIso]);

  // 欠款 / 借出：计息流水与同名对方跨账户合并（业务聚合收口至 transactions 服务层）
  useEffect(() => {
    if (!account || (account.templateType !== 'debt' && account.templateType !== 'lent')) {
      return;
    }
    let active = true;
    void (async () => {
      const [flows, parties] = await Promise.all([
        getAccountBalanceFlows(db, account.id),
        getMergedCounterpartyBreakdown(db, account),
      ]);
      if (active) {
        setLedger({
          accountId: account.id,
          flows,
          parties,
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [db, account]);

  const handleOpenSettle = (prefillCents: number | null = null, asInterest = false) => {
    hapticLight();
    setSettleAsInterest(asInterest);
    setSettlePrefillCents(prefillCents);
    setSettleOpen(true);
  };

  const handleRememberSettleCategory = (type: 'income' | 'expense', categoryId: string) => {
    const patch =
      type === 'income' ? { incomeCategoryId: categoryId } : { expenseCategoryId: categoryId };
    setSettleMemory((prev) => ({ ...prev, ...patch }));
    void saveSettleCategoryMemory(db, patch);
  };

  const handleSubmitSettle = async ({
    targetBalanceCents,
    generateRecord,
    categoryId,
  }: {
    targetBalanceCents: number;
    generateRecord: boolean;
    categoryId?: string;
  }) => {
    if (!account) {
      return;
    }
    await settleAccountBalance(db, account.id, targetBalanceCents, {
      generateRecord,
      categoryId,
      interestPosting: settleAsInterest,
    });
    notifyChange();
  };

  const loadingAccount = Boolean(accountId) && loadedAccountId !== accountId;

  return {
    account,
    loadingAccount,
    transactions,
    sections,
    hasMoreTx,
    loadingMoreTx,
    categories,
    settleMemory,
    balanceDays,
    settleOpen,
    setSettleOpen,
    copiedField,
    collapseRange,
    miniCardInteractive,
    fabVisible,
    settlePrefillCents,
    settleAsInterest,
    cycles,
    isCreditWithCycle,
    viewedCycle,
    resolvedStatementDate,
    activeLedger,
    todayIso,
    showYearInSections,
    scrollY,
    fabAnim,
    cycleTranslateX,
    cyclePanGesture,
    onAnimatedScroll,
    toggleDayBalance,
    handleCopy,
    handleExpandHeroCard,
    handleScrollViewportLayout,
    handleScrollContentSizeChange,
    handleHeroLayout,
    handleShiftCycle,
    handleOpenSettle,
    handleRememberSettleCategory,
    handleSubmitSettle,
  };
}
