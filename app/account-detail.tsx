/**
 * 约束简报（Workflow B / C）：
 * - 页面结构：顶栏标题 + 右上角双按钮（看板 / 编辑）+ 大号账户信息卡片（余额 / 账户信息逐行与一键复制 / 信用账期或利息头卡 / 次级动作：平账、查看看板）+ 下方直排按日分组流水
 * - 首要动作：底部悬浮主按钮按模板分派——credit=「还款」、debt=「转账还款」、lent=「转账收款」、其余=「记一笔」；平账恒为次级入口，向上滑动查询历史流水时主按钮自动收起隐藏
 * - 吸顶收起：向上滑动至大卡片离屏时，顶部平滑过渡浮现紧凑吸顶小卡片（余额 + 快捷动作，点按回到顶部重新展开大卡片），不改动 ScrollView 内容高度杜绝抖动
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Clipboard,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { SettleBalanceSheet } from '../src/features/accounts/components/SettleBalanceSheet';
import {
  computeDetailCollapseRange,
  resolveFloatingActionVisibility,
} from '../src/features/accounts/detail-scroll-rules';
import {
  billingStatementDateForOccurrence,
  formatBillingCycleLabel,
} from '../src/features/accounts/billing-cycle-rules';
import { nextDueDate } from '../src/features/accounts/due-reminder-rules';
import {
  computeDailySimpleInterestCents,
  computeDepositInterestCents,
  depositMaturityDate,
  formatAnnualRatePercent,
  isFixedDeposit,
  type BalanceFlow,
} from '../src/features/accounts/interest-rules';
import {
  describeAccountBalance,
  formatAccountCardCopyText,
  getAccountCategoryMeta,
} from '../src/features/accounts/rules';
import { getAccountById, listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { TransactionRow } from '../src/features/transactions/components/TransactionRow';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import {
  DEFAULT_LEDGER_PAGE_SIZE,
  mergePaginatedTransactions,
  shouldTriggerLazyLoadMore,
} from '../src/features/transactions/pagination-rules';
import { groupTransactionsByDay } from '../src/features/transactions/rules';
import {
  listAccountTransactionsPage,
  settleAccountBalance,
  getAccountBalanceFlows,
  getCounterpartyBreakdown,
  getCreditCycles,
  type CreditCycle,
} from '../src/features/transactions/service';
import type { TransactionListItem } from '../src/features/transactions/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { formatDaySectionTitle, getTodayIsoDate } from '../src/shared/date/date';
import { hapticLight } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { isFullColorBrandIconName } from '../src/shared/ui/brand-icons';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function formatCounterpartyBalance(balanceCents: number): string {
  return `${balanceCents < 0 ? '欠' : '借出'} ${formatCentsToYuan(Math.abs(balanceCents))}`;
}

export default function AccountDetailScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const accountId = firstParam(params.id) ?? '';

  const [account, setAccount] = useState<Account | null>(null);
  const [loadedAccountId, setLoadedAccountId] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [hasMoreTx, setHasMoreTx] = useState(false);
  const [loadingMoreTx, setLoadingMoreTx] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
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
  const [ledger, setLedger] = useState<{
    accountId: string;
    flows: readonly BalanceFlow[];
    parties: readonly { counterparty: string; balanceCents: number; mergedCents: number }[];
  } | null>(null);

  const scrollViewRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [fabAnim] = useState(() => new Animated.Value(1));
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

  const interactions = useTransactionListInteractions();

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
    loadingMoreTxRef.current = false;
    const initialLimit = Math.max(DEFAULT_LEDGER_PAGE_SIZE, loadedTxCountRef.current);

    void (async () => {
      const [acc, page, cats] = await Promise.all([
        getAccountById(db, accountId),
        listAccountTransactionsPage(db, accountId, { limit: initialLimit, offset: 0 }),
        listCategories(db),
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
      }
    })();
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

  const sections = useMemo(() => groupTransactionsByDay(transactions), [transactions]);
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
    Clipboard.setString(value);
    hapticLight();
    setCopiedField(field);
  };

  const handleExpandHeroCard = () => {
    hapticLight();
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    animateFabVisibility(true);
  };

  const statementDay = account?.statementDay ?? null;
  const isCreditWithCycle = account?.templateType === 'credit' && statementDay !== null;
  const currentCycleStatement = isCreditWithCycle
    ? billingStatementDateForOccurrence(statementDay!, todayIso)
    : null;
  const viewedStatementDate = cycleStatementDate ?? currentCycleStatement;
  const viewedCycle = cycles.find((cycle) => cycle.statementDate === viewedStatementDate) ?? null;
  const activeLedger = ledger && account && ledger.accountId === account.id ? ledger : null;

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

  // 欠款 / 借出：计息流水、对方子账与同名对方跨账户合并
  useEffect(() => {
    if (!account || (account.templateType !== 'debt' && account.templateType !== 'lent')) {
      return;
    }
    let active = true;
    void (async () => {
      const [flows, all] = await Promise.all([
        getAccountBalanceFlows(db, account.id),
        listAccounts(db, { includeArchived: false }),
      ]);
      const peers = all.filter(
        (acc) => acc.templateType === 'debt' || acc.templateType === 'lent'
      );
      const breakdowns = await Promise.all(
        peers.map((acc) => getCounterpartyBreakdown(db, acc))
      );
      const merged = new Map<string, number>();
      let ownIndex = -1;
      for (let i = 0; i < peers.length; i += 1) {
        if (peers[i]!.id === account.id) {
          ownIndex = i;
        }
        for (const item of breakdowns[i]!) {
          merged.set(
            item.counterparty,
            (merged.get(item.counterparty) ?? 0) + item.balanceCents
          );
        }
      }
      const own =
        ownIndex >= 0 ? breakdowns[ownIndex]! : await getCounterpartyBreakdown(db, account);
      if (active) {
        setLedger({
          accountId: account.id,
          flows,
          parties: own.map((item) => ({
            ...item,
            mergedCents: merged.get(item.counterparty) ?? item.balanceCents,
          })),
        });
      }
    })();
    return () => {
      active = false;
    };
  }, [db, account]);

  const loadingAccount = Boolean(accountId) && loadedAccountId !== accountId;
  if (loadingAccount) {
    return (
      <SafeScreen edges={['left', 'right']}>
        <Stack.Screen options={{ title: '账户详情' }} />
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      </SafeScreen>
    );
  }

  if (!account) {
    return (
      <SafeScreen edges={['left', 'right']}>
        <Stack.Screen options={{ title: '账户详情' }} />
        <View style={styles.center}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.base }}>
            账户不存在
          </Text>
        </View>
      </SafeScreen>
    );
  }

  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);
  const maskAmount = (cents: number) => maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);
  const maskedBalanceText = maskSensitiveAmount(balanceInfo.amountText, amountsHidden);
  const isActiveLiability = account.kind === 'liability' && !account.isArchived;
  const isCreditWithDebt =
    account.templateType === 'credit' && !account.isArchived && account.balanceCents < 0;
  const isDebtWithDebt =
    account.templateType === 'debt' && !account.isArchived && account.balanceCents < 0;
  const isLentWithReceivable =
    account.templateType === 'lent' && !account.isArchived && account.balanceCents > 0;
  // 信用有欠款 / 欠款待还 / 借出待收时，即使关闭「记账时可选」也必须保留还款/收款主按钮，避免停刷待还卡无法还款
  const showFloatingRecord =
    !account.isArchived &&
    (isCreditWithDebt || isDebtWithDebt || isLentWithReceivable || account.isSelectable);
  const isFullColorBrand = isFullColorBrandIconName(account.icon);
  const isDebtOrLent = account.templateType === 'debt' || account.templateType === 'lent';
  const fixedDeposit =
    account.templateType === 'investment' &&
    isFixedDeposit({
      depositTermMonths: account.depositTermMonths,
      depositStartDate: account.depositStartDate,
      interestRateBp: account.interestRateBp,
    });
  const dailyInterestCents = isDebtOrLent && activeLedger
    ? computeDailySimpleInterestCents({
        balanceCents: account.balanceCents,
        kind: account.templateType === 'debt' ? 'debt' : 'lent',
        flows: activeLedger.flows,
        interestRateBp: account.interestRateBp,
        interestStartDate: account.interestStartDate,
        asOfIso: todayIso,
      })
    : 0;
  const depositInterestCents = fixedDeposit
    ? computeDepositInterestCents({
        principalCents: account.balanceCents,
        interestRateBp: account.interestRateBp,
        depositTermMonths: account.depositTermMonths,
      })
    : 0;
  const maturityDate =
    fixedDeposit && account.depositStartDate && account.depositTermMonths
      ? depositMaturityDate(account.depositStartDate, account.depositTermMonths)
      : null;
  const accruedInterestCents = fixedDeposit ? depositInterestCents : dailyInterestCents;
  /** 利息计入余额：debt 欠款更负、lent / 固定存款余额更正，走平账通道（默认不生成流水） */
  const interestTargetCents =
    account.templateType === 'debt'
      ? account.balanceCents - accruedInterestCents
      : account.balanceCents + accruedInterestCents;
  const nextDue =
    account.repaymentDay !== null &&
    (account.templateType === 'credit' || isDebtOrLent)
      ? nextDueDate(account.repaymentDay, todayIso)
      : null;
  const cycleRemainingCents = viewedCycle?.remainingCents ?? 0;
  const cycleIssued = viewedCycle?.issued ?? false;
  const depositMatured = maturityDate !== null && maturityDate <= todayIso;
  const showParties = activeLedger !== null && activeLedger.parties.some((item) => item.counterparty);

  const metaParts = [categoryMeta.label];
  if (!account.includeInTotalAssets) {
    metaParts.push('不计入统计');
  } else if (!account.includeInNetWorth) {
    metaParts.push('不计入净资产');
  }
  if (!account.isSelectable && !account.isArchived) {
    metaParts.push('不可选');
  }
  if (account.isArchived) {
    metaParts.push('已归档');
  }

  const cardInfoRows: { key: string; label: string; value: string }[] = [];
  const hasAnyAccountExtra = Boolean(
    account.cardNumber ||
      account.bankName ||
      account.bankBranch ||
      account.openedOn ||
      account.counterparty ||
      account.statementDay !== null ||
      account.repaymentDay !== null ||
      account.creditLimitCents !== null
  );
  if (hasAnyAccountExtra) {
    cardInfoRows.push({ key: 'name', label: '名称', value: account.name });
    if (account.counterparty) {
      cardInfoRows.push({ key: 'counterparty', label: '对方', value: account.counterparty });
    }
    if (account.cardNumber) {
      cardInfoRows.push({ key: 'cardNumber', label: '卡号', value: account.cardNumber });
    }
    if (account.bankName) {
      cardInfoRows.push({ key: 'bankName', label: '银行', value: account.bankName });
    }
    if (account.bankBranch) {
      cardInfoRows.push({ key: 'bankBranch', label: '开户行', value: account.bankBranch });
    }
    if (account.openedOn) {
      cardInfoRows.push({ key: 'openedOn', label: '开户日期', value: account.openedOn });
    }
    if (account.statementDay !== null) {
      cardInfoRows.push({ key: 'statementDay', label: '出账日', value: `每月 ${account.statementDay} 日` });
    }
    if (account.repaymentDay !== null) {
      cardInfoRows.push({
        key: 'repaymentDay',
        label: account.templateType === 'lent' ? '收款日' : '还款日',
        value: `每月 ${account.repaymentDay} 日`,
      });
    }
    if (account.creditLimitCents !== null) {
      cardInfoRows.push({
        key: 'creditLimit',
        label: '额度',
        value: maskAmount(account.creditLimitCents),
      });
    }
  }

  const miniCardOpacity = scrollY.interpolate({
    inputRange: [collapseRange.startY, collapseRange.endY],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const miniCardTranslateY = scrollY.interpolate({
    inputRange: [collapseRange.startY, collapseRange.endY],
    outputRange: [-14, 0],
    extrapolate: 'clamp',
  });
  const heroCardOpacity = scrollY.interpolate({
    inputRange: [Math.max(0, collapseRange.startY - 24), collapseRange.endY],
    outputRange: [1, 0.35],
    extrapolate: 'clamp',
  });

  const fabTranslateY = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [96, 0],
  });
  const fabScale = fabAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  const handleOpenRepayment = (statementDate?: string) => {
    hapticLight();
    router.push({
      pathname: '/repayment',
      params: statementDate
        ? { liabilityAccountId: account.id, statementDate }
        : { liabilityAccountId: account.id },
    });
  };

  const handleOpenRecord = () => {
    hapticLight();
    // debt / lent 虚拟账户只可转账：主 CTA 直达转账预填本账户
    if (isDebtOrLent) {
      router.push({ pathname: '/record', params: { accountId: account.id, type: 'transfer' } });
      return;
    }
    router.push({ pathname: '/record', params: { accountId: account.id } });
  };

  const handleOpenSettle = (prefillCents: number | null = null, asInterest = false) => {
    hapticLight();
    setSettleAsInterest(asInterest);
    setSettlePrefillCents(prefillCents);
    setSettleOpen(true);
  };

  const handleShiftCycle = (deltaMonths: number) => {
    if (!viewedStatementDate || !currentCycleStatement) {
      return;
    }
    const index = cycles.findIndex((cycle) => cycle.statementDate === viewedStatementDate);
    const next = cycles[index + deltaMonths]?.statementDate;
    if (!next) {
      return;
    }
    hapticLight();
    setCycleStatementDate(next === currentCycleStatement ? null : next);
  };

  const floatingCta = isCreditWithDebt
    ? { label: '还款', icon: 'card-outline', onPress: () => handleOpenRepayment() }
    : account.templateType === 'debt'
      ? { label: '转账还款', icon: 'swap-horizontal-outline', onPress: handleOpenRecord }
      : account.templateType === 'lent'
        ? { label: '转账收款', icon: 'swap-horizontal-outline', onPress: handleOpenRecord }
        : { label: '记一笔', icon: 'add', onPress: handleOpenRecord };

  const miniCardHasPrimaryAction = isCreditWithDebt || isDebtWithDebt || isLentWithReceivable;
  const shouldShowBottomFab = showFloatingRecord && !(miniCardInteractive && miniCardHasPrimaryAction);

  return (
    <SafeScreen edges={['left', 'right']}>
      <Stack.Screen
        options={{
          title: account.name,
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="账户看板"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  router.push({
                    pathname: '/account-dashboard',
                    params: { accountId: account.id },
                  });
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="bar-chart-outline" size={22} color={theme.colors.action} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="编辑账户"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  router.push({ pathname: '/account-form', params: { id: account.id } });
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="create-outline" size={22} color={theme.colors.action} />
              </Pressable>
            </View>
          ),
        }}
      />

      <View style={styles.rootWrap}>
        <Animated.ScrollView
          ref={scrollViewRef}
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScrollBeginDrag={interactions.closeAllSwipes}
          onScroll={onAnimatedScroll}
          onLayout={(e) => {
            viewportHeightRef.current = e.nativeEvent.layout.height;
            checkLazyLoad(prevScrollYRef.current);
          }}
          onContentSizeChange={(_, h) => {
            contentHeightRef.current = h;
            checkLazyLoad(prevScrollYRef.current);
          }}
          contentContainerStyle={{
            padding: theme.spacing.lg,
            paddingBottom:
              Math.max(insets.bottom, theme.spacing.lg) + (showFloatingRecord ? 88 : theme.spacing.xl),
          }}
        >
          {/* 顶部账户大卡片：自然随列表上滑并在离屏时过渡为吸顶小卡片 */}
          <Animated.View
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              if (h > 0 && Math.abs(h - heroCardHeight) > 2) {
                setHeroCardHeight(h);
              }
            }}
            style={[
              theme.elevation.card,
              {
                opacity: heroCardOpacity,
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                padding: theme.spacing.lg,
              },
            ]}
          >
            <View style={styles.heroTop}>
              <View
                style={[
                  styles.iconCircle,
                  // 全彩品牌图标满幅去壳；线框 / 普通图标保留语义色底壳
                  isFullColorBrand
                    ? null
                    : {
                        backgroundColor:
                          account.kind === 'liability'
                            ? theme.colors.warningSubtle
                            : theme.colors.actionSubtle,
                        borderRadius: theme.radius.md,
                      },
                ]}
              >
                <AppIcon
                  name={account.icon}
                  size={isFullColorBrand ? 44 : 22}
                  color={
                    account.kind === 'liability'
                      ? theme.colors.warningTextOnSubtle
                      : theme.colors.actionTextOnSubtle
                  }
                />
              </View>
              <View style={styles.flex}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="复制账户名称"
                  onPress={() => handleCopy('heroName', account.name)}
                  style={({ pressed }) => [
                    styles.nameRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.lg,
                      fontWeight: theme.fontWeight.semibold,
                      flexShrink: 1,
                    }}
                  >
                    {account.name}
                  </Text>
                  {copiedField === 'heroName' ? (
                    <Text
                      style={{
                        color: theme.colors.action,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                        marginLeft: 6,
                      }}
                    >
                      已复制
                    </Text>
                  ) : null}
                </Pressable>
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                    marginTop: 2,
                  }}
                >
                  {metaParts.join(' · ')}
                </Text>
              </View>
            </View>

            <View style={{ marginTop: theme.spacing.lg }}>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                {balanceInfo.caption}
              </Text>
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                style={[
                  styles.tabular,
                  {
                    color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
                    fontSize: theme.fontSize.hero,
                    fontWeight: theme.fontWeight.semibold,
                    marginTop: theme.spacing.xs,
                  },
                ]}
              >
                {maskedBalanceText}
              </Text>
            </View>

            {/* 账户信息：逐行点按复制 + 一键复制全部 */}
            {cardInfoRows.length > 0 ? (
              <View
                style={{
                  marginTop: theme.spacing.md,
                  borderTopColor: theme.colors.border,
                  borderTopWidth: theme.borderWidth.hairline,
                  paddingTop: theme.spacing.sm,
                }}
              >
                <View style={styles.cardInfoHeader}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    账户信息
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="复制全部账户信息"
                    hitSlop={8}
                    onPress={() => handleCopy('allCardInfo', formatAccountCardCopyText(account))}
                    style={({ pressed }) => [
                      styles.copyAllBtn,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      style={{
                        color: theme.colors.action,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {copiedField === 'allCardInfo' ? '已复制全部' : '复制全部'}
                    </Text>
                  </Pressable>
                </View>
                {cardInfoRows.map((row) => (
                  <Pressable
                    key={row.key}
                    accessibilityRole="button"
                    accessibilityLabel={`复制${row.label}`}
                    onPress={() => handleCopy(row.key, row.value)}
                    style={({ pressed }) => [
                      styles.infoRow,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      style={{
                        width: 64,
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.sm,
                      }}
                    >
                      {row.label}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        row.key === 'cardNumber' ? styles.tabular : null,
                        {
                          flex: 1,
                          color: theme.colors.text,
                          fontSize: theme.fontSize.sm,
                        },
                      ]}
                    >
                      {row.value}
                    </Text>
                    {copiedField === row.key ? (
                      <Text
                        style={{
                          color: theme.colors.action,
                          fontSize: theme.fontSize.xs,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        已复制
                      </Text>
                    ) : (
                      <AppIcon name="copy-outline" size={16} color={theme.colors.textMuted} />
                    )}
                  </Pressable>
                ))}
              </View>
            ) : null}

            {account.note ? (
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.sm,
                  marginTop: theme.spacing.md,
                }}
              >
                {account.note}
              </Text>
            ) : null}

            {/* 下次还款 / 收款精简行（credit / debt / lent 已设日期时） */}
            {nextDue ? (
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  marginTop: theme.spacing.sm,
                }}
              >
                {`下次${account.templateType === 'lent' ? '收款' : '还款'}：${Number(nextDue.slice(5, 7))}月${Number(nextDue.slice(8, 10))}日${
                  account.reminderDaysBefore ? `（提前 ${account.reminderDaysBefore} 天提醒）` : ''
                }`}
              </Text>
            ) : null}

            {/* 对方子账：一个账户可对应多人；同名对方在其他账户也有往来时追加合并净额 */}
            {showParties ? (
              <View
                style={{
                  marginTop: theme.spacing.md,
                  borderTopColor: theme.colors.border,
                  borderTopWidth: theme.borderWidth.hairline,
                  paddingTop: theme.spacing.sm,
                }}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  对方
                </Text>
                {activeLedger!.parties.map((item) => (
                  <View key={item.counterparty} style={styles.infoRow}>
                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={{ color: theme.colors.text, fontSize: theme.fontSize.sm }}
                      >
                        {item.counterparty || '未归属'}
                      </Text>
                      {item.counterparty && item.mergedCents !== item.balanceCents ? (
                        <Text
                          style={[
                            styles.tabular,
                            { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                          ]}
                        >
                          {amountsHidden
                            ? '全部账户合计 ****'
                            : `全部账户合计 ${formatCounterpartyBalance(item.mergedCents)}`}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: item.balanceCents < 0 ? theme.colors.expense : theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {amountsHidden ? '****' : formatCounterpartyBalance(item.balanceCents)}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* 欠款 / 借出按日单利头卡：应计利息 + 手动计入余额（平账通道） */}
            {isDebtOrLent && account.interestRateBp !== null && account.interestRateBp > 0 ? (
              <View
                style={{
                  marginTop: theme.spacing.md,
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                }}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {`应计利息（年化 ${formatAnnualRatePercent(account.interestRateBp)}，按日单利）`}
                </Text>
                <View style={styles.interestRow}>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        flex: 1,
                        color: theme.colors.text,
                        fontSize: theme.fontSize.lg,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskAmount(dailyInterestCents)}
                  </Text>
                  {!account.isArchived && dailyInterestCents > 0 ? (
                    <Button
                      label="利息计入余额"
                      size="sm"
                      variant="secondary"
                      onPress={() => handleOpenSettle(interestTargetCents, true)}
                    />
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* 固定存款头卡：存期 / 年化 / 到期日 + 到期利息（整期计息，手动入账） */}
            {fixedDeposit && maturityDate ? (
              <View
                style={{
                  marginTop: theme.spacing.md,
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                }}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  {`存期 ${account.depositTermMonths} 个月 · 年化 ${formatAnnualRatePercent(account.interestRateBp!)} · ${maturityDate} 到期${maturityDate <= todayIso ? '（已到期）' : account.reminderDaysBefore ? `（提前 ${account.reminderDaysBefore} 天提醒）` : ''}`}
                </Text>
                <View style={styles.interestRow}>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        flex: 1,
                        color: theme.colors.text,
                        fontSize: theme.fontSize.lg,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {`到期利息 ${maskAmount(depositInterestCents)}`}
                  </Text>
                  {!account.isArchived && depositMatured && depositInterestCents > 0 ? (
                    <Button
                      label="利息计入余额"
                      size="sm"
                      variant="secondary"
                      onPress={() => handleOpenSettle(interestTargetCents, true)}
                    />
                  ) : null}
                </View>
              </View>
            ) : null}

            {/* 信用账期头卡：本期消费净额 / 抵扣后剩余待还 + 上一期 / 下一期切换 + 去还这一期 */}
            {isCreditWithCycle && viewedStatementDate && viewedCycle ? (
              <View
                style={{
                  marginTop: theme.spacing.md,
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.md,
                  padding: theme.spacing.md,
                }}
              >
                <View style={styles.cycleHeaderRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="上一期"
                    hitSlop={8}
                    disabled={viewedStatementDate === cycles[0]?.statementDate}
                    onPress={() => handleShiftCycle(-1)}
                    style={({ pressed }) => [
                      styles.cycleNavBtn,
                      viewedStatementDate === cycles[0]?.statementDate && {
                        opacity: theme.opacity.disabled,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="chevron-back" size={16} color={theme.colors.textSecondary} />
                  </Pressable>
                  <Text
                    style={{
                      flex: 1,
                      textAlign: 'center',
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {`${formatBillingCycleLabel(viewedCycle)} · ${cycleIssued ? '已出账' : '未出账（本期）'}`}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="下一期"
                    hitSlop={8}
                    disabled={viewedStatementDate === currentCycleStatement}
                    onPress={() => handleShiftCycle(1)}
                    style={({ pressed }) => [
                      styles.cycleNavBtn,
                      viewedStatementDate === currentCycleStatement && { opacity: theme.opacity.disabled },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
                  </Pressable>
                </View>
                <View style={styles.cycleAmountsRow}>
                  <View style={styles.flex}>
                    <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>本期消费净额</Text>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.text,
                          fontSize: theme.fontSize.base,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {maskAmount(viewedCycle.netCents)}
                    </Text>
                  </View>
                  <View style={styles.flex}>
                    <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>剩余待还</Text>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: cycleRemainingCents > 0 ? theme.colors.expense : theme.colors.text,
                          fontSize: theme.fontSize.base,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {maskAmount(cycleRemainingCents)}
                    </Text>
                  </View>
                  {isActiveLiability && cycleRemainingCents > 0 ? (
                    <Button
                      label="去还这一期"
                      size="sm"
                      variant="secondary"
                      onPress={() => handleOpenRepayment(viewedStatementDate)}
                    />
                  ) : null}
                </View>
                <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 6 }}>
                  出账日当天消费计入下一期
                </Text>
              </View>
            ) : null}

            {/* 次级操作行：平账（余额校准通道）；看板与编辑均已上提至标题栏右上角，还款等首要动作为底部悬浮主按钮 */}
            {!account.isArchived ? (
              <View style={[styles.actionsRow, { marginTop: theme.spacing.lg }]}>
                <Button
                  label="平账"
                  size="sm"
                  variant="secondary"
                  onPress={() => handleOpenSettle()}
                  style={styles.actionBtn}
                />
              </View>
            ) : null}
          </Animated.View>

          {/* 流水直排：按日分组，日小计可点按在「收支 / 结余」间来回切换 */}
          {transactions.length === 0 ? (
            <View style={{ marginTop: theme.spacing.xl }}>
              <EmptyState icon="swap-horizontal-outline" title="暂无流水" />
            </View>
          ) : (
            <View style={{ marginTop: theme.spacing.lg, gap: theme.spacing.lg }}>
              {sections.map((section) => {
                const showBalance = balanceDays.has(section.occurredOn);
                const hasDayTotals = section.expenseCents > 0 || section.incomeCents > 0;
                const dayBalanceCents = section.incomeCents - section.expenseCents;
                const rawDayBalanceText =
                  dayBalanceCents > 0
                    ? `+${formatCentsToYuan(dayBalanceCents)}`
                    : dayBalanceCents < 0
                      ? `-${formatCentsToYuan(-dayBalanceCents)}`
                      : formatCentsToYuan(0);
                const displayDayBalance = maskSensitiveAmount(rawDayBalanceText, amountsHidden);
                const displayDayExpense = maskAmount(section.expenseCents);
                const displayDayIncome = maskAmount(section.incomeCents);
                return (
                <View key={section.occurredOn}>
                  <View style={[styles.sectionHeader, { marginBottom: theme.spacing.sm }]}>
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        color: theme.colors.textSecondary,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {formatDaySectionTitle(section.occurredOn, todayIso, {
                        showYear: showYearInSections,
                      })}
                    </Text>
                    {hasDayTotals ? (
                      <Pressable
                        style={({ pressed }) => [
                          styles.sectionTotals,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={
                          showBalance
                            ? `当日结余 ${displayDayBalance}，点按切换为收支显示`
                            : '当日收支小计，点按切换为结余显示'
                        }
                        hitSlop={10}
                        onPress={() => toggleDayBalance(section.occurredOn)}
                      >
                        {showBalance ? (
                          <Text
                            style={[
                              styles.tabular,
                              {
                                color:
                                  dayBalanceCents > 0
                                    ? theme.colors.income
                                    : dayBalanceCents < 0
                                      ? theme.colors.expense
                                      : theme.colors.textMuted,
                                fontSize: theme.fontSize.xs,
                              },
                            ]}
                          >
                            结余 {displayDayBalance}
                          </Text>
                        ) : (
                          <>
                            {section.expenseCents > 0 ? (
                              <Text
                                style={[
                                  styles.tabular,
                                  { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                                ]}
                              >
                                支 {displayDayExpense}
                              </Text>
                            ) : null}
                            {section.incomeCents > 0 ? (
                              <Text
                                style={[
                                  styles.tabular,
                                  { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                                ]}
                              >
                                收 {displayDayIncome}
                              </Text>
                            ) : null}
                          </>
                        )}
                      </Pressable>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.listCard,
                      theme.elevation.card,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.lg,
                      },
                    ]}
                  >
                    {section.items.map((item, idx) => (
                      <TransactionRow
                        key={item.id}
                        item={item}
                        perspectiveAccountId={account.id}
                        onPress={interactions.handleInspect}
                        onEdit={interactions.handleEdit}
                        onCopy={interactions.handleCopy}
                        onRefund={interactions.handleRefund}
                        onDelete={interactions.handleDelete}
                        isSwipeOpen={interactions.openSwipeId === item.id}
                        onSwipeOpen={interactions.handleSwipeOpen}
                        onSwipeClose={interactions.handleSwipeClose}
                        pressMenuControls={interactions.pressMenuControls}
                        showDivider={idx < section.items.length - 1}
                      />
                    ))}
                  </View>
                </View>
                );
              })}

              {loadingMoreTx ? (
                <View style={styles.lazyFooter}>
                  <ActivityIndicator size="small" color={theme.colors.action} />
                </View>
              ) : !hasMoreTx && transactions.length >= DEFAULT_LEDGER_PAGE_SIZE ? (
                <Text style={[styles.lazyEndText, { color: theme.colors.placeholder }]}>
                  已加载全部历史流水
                </Text>
              ) : null}
            </View>
          )}
        </Animated.ScrollView>

        {/* 上滑后吸顶收起的紧凑小卡片（点按余额区平滑回顶展开大卡片） */}
        <Animated.View
          pointerEvents={miniCardInteractive ? 'auto' : 'none'}
          style={[
            styles.miniCardWrap,
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderBottomColor: theme.colors.border,
              borderBottomWidth: theme.borderWidth.hairline,
              opacity: miniCardOpacity,
              transform: [{ translateY: miniCardTranslateY }],
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="回到顶部展开账户详情"
            onPress={handleExpandHeroCard}
            style={({ pressed }) => [
              styles.miniCardLeft,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <View
              style={[
                styles.miniIconCircle,
                isFullColorBrand
                  ? null
                  : {
                      backgroundColor:
                        account.kind === 'liability'
                          ? theme.colors.warningSubtle
                          : theme.colors.actionSubtle,
                      borderRadius: theme.radius.sm,
                    },
              ]}
            >
              <AppIcon
                name={account.icon}
                size={isFullColorBrand ? 32 : 16}
                color={
                  account.kind === 'liability'
                    ? theme.colors.warningTextOnSubtle
                    : theme.colors.actionTextOnSubtle
                }
              />
            </View>
            <View style={styles.miniBalanceCol}>
              <Text
                numberOfLines={1}
                style={{ color: theme.colors.textMuted, fontSize: 11 }}
              >
                {balanceInfo.caption}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {maskedBalanceText}
              </Text>
            </View>
          </Pressable>

          <View style={styles.miniCardActions}>
            {isCreditWithDebt ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="信用还款"
                onPress={() => handleOpenRepayment()}
                style={({ pressed }) => [
                  styles.miniPillBtn,
                  {
                    backgroundColor: theme.colors.actionSubtle,
                    borderRadius: theme.radius.full,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  还款
                </Text>
              </Pressable>
            ) : isDebtWithDebt || isLentWithReceivable ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isDebtWithDebt ? '转账还款' : '转账收款'}
                onPress={handleOpenRecord}
                style={({ pressed }) => [
                  styles.miniPillBtn,
                  {
                    backgroundColor: theme.colors.actionSubtle,
                    borderRadius: theme.radius.full,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {isDebtWithDebt ? '转账还款' : '转账收款'}
                </Text>
              </Pressable>
            ) : null}
            {!account.isArchived ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="平账"
                onPress={() => handleOpenSettle()}
                style={({ pressed }) => [
                  styles.miniPillBtn,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.borderStrong,
                    borderWidth: theme.borderWidth.hairline,
                    borderRadius: theme.radius.full,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  平账
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Animated.View>

        {/* 底部悬浮首要主按钮（按模板分派：还款 / 转账还款 / 转账收款 / 记一笔）；吸顶小卡已显首要按钮时隐藏防双按钮 */}
        {shouldShowBottomFab ? (
          <View
            pointerEvents="box-none"
            style={[
              styles.floatingBarContainer,
              {
                bottom: Math.max(insets.bottom, theme.spacing.lg) + 6,
              },
            ]}
          >
            <Animated.View
              pointerEvents={fabVisible ? 'auto' : 'none'}
              style={{
                opacity: fabAnim,
                transform: [{ translateY: fabTranslateY }, { scale: fabScale }],
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${floatingCta.label}（${account.name}）`}
                onPress={floatingCta.onPress}
                style={({ pressed }) => [
                  styles.floatingRecordBtn,
                  theme.elevation.floating,
                  {
                    backgroundColor: theme.colors.action,
                    borderRadius: theme.radius.full,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name={floatingCta.icon} size={20} color={theme.colors.onAction} />
                <Text
                  style={{
                    color: theme.colors.onAction,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                    marginLeft: theme.spacing.xs,
                  }}
                >
                  {floatingCta.label}
                </Text>
              </Pressable>
            </Animated.View>
          </View>
        ) : null}
      </View>

      <SettleBalanceSheet
        visible={settleOpen && !account.isArchived}
        account={account}
        categories={categories}
        initialTargetCents={settlePrefillCents}
        interestPosting={settleAsInterest}
        onClose={() => setSettleOpen(false)}
        onSubmit={async ({ targetBalanceCents, generateRecord, categoryId }) => {
          await settleAccountBalance(db, account.id, targetBalanceCents, {
            generateRecord,
            categoryId,
            interestPosting: settleAsInterest,
          });
          notifyChange();
        }}
      />

      {interactions.overlays}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  rootWrap: {
    flex: 1,
    position: 'relative',
  },
  flex: {
    flex: 1,
  },
  interestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  cycleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cycleNavBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cycleAmountsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardInfoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  copyAllBtn: {
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  infoRow: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  headerBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
  },
  listCard: {
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionTotals: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 32,
    paddingVertical: 6,
    paddingLeft: 12,
  },
  miniCardWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  miniCardLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  miniIconCircle: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniBalanceCol: {
    flex: 1,
    minWidth: 0,
  },
  miniCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniPillBtn: {
    minHeight: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingBarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 15,
    alignItems: 'center',
  },
  floatingRecordBtn: {
    minWidth: 196,
    height: 50,
    paddingHorizontal: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lazyFooter: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  lazyEndText: {
    textAlign: 'center',
    fontSize: 12,
    paddingVertical: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
