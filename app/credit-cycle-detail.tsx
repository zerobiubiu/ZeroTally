/**
 * 约束简报（Workflow B）：
 * - 信用账期详情独立二级页：承载账期完整统计、出账日当天消费归属规则切换、「去还这一期」主动作按钮、本期消费与退款明细以及指定本期还款记录
 * - 手势与联动：顶部账期总览卡支持左右跟手滑动切换上下期；单源复用 TransactionRow 与 useTransactionListInteractions
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { CreditCycleSummaryCard } from '../src/features/accounts/components/CreditCycleSummaryCard';
import { getAccountById, updateAccountStatementDayRule } from '../src/features/accounts/service';
import type { Account, StatementDayRule } from '../src/features/accounts/types';
import { useSecurity } from '../src/features/security/security-context';
import { useLedgerRowNoteSetting } from '../src/features/settings';
import { TransactionRow } from '../src/features/transactions/components/TransactionRow';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import { groupTransactionsByDay } from '../src/features/transactions/rules';
import { getCreditCycleDetail, type CreditCycleDetail } from '../src/features/transactions/service';
import { formatDaySectionTitle, getTodayIsoDate } from '../src/shared/date/date';
import { hapticLight, hapticSelection, hapticWarning } from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../src/shared/ui/SlidingSegmentedControl';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const RULE_OPTIONS: readonly SlidingSegmentOption<StatementDayRule>[] = [
  { value: 'next', label: '计入下一期' },
  { value: 'current', label: '计入本期' },
];

export default function CreditCycleDetailScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();
  const showRowNote = useLedgerRowNoteSetting(db, revision);

  const params = useLocalSearchParams<{
    accountId?: string | string[];
    statementDate?: string | string[];
  }>();
  const accountId = firstParam(params.accountId) ?? '';
  const initialStatementDate = firstParam(params.statementDate) ?? null;

  const [account, setAccount] = useState<Account | null>(null);
  const [selectedStatementDate, setSelectedStatementDate] = useState<string | null>(
    initialStatementDate,
  );
  const [detail, setDetail] = useState<CreditCycleDetail | null>(null);
  const [loading, setLoading] = useState(() => Boolean(accountId));
  const [updatingRule, setUpdatingRule] = useState(false);

  const [cycleTranslateX] = useState(() => new Animated.Value(0));
  const draggingRef = useRef(false);
  const shiftCycleRef = useRef<(delta: number) => void>(() => {});
  const requestSeqRef = useRef(0);

  const todayIso = getTodayIsoDate();
  const interactions = useTransactionListInteractions();

  useEffect(() => {
    if (!accountId) {
      return;
    }
    const seq = ++requestSeqRef.current;
    void (async () => {
      const acc = await getAccountById(db, accountId);
      if (requestSeqRef.current !== seq) {
        return;
      }
      if (!acc) {
        setAccount(null);
        setDetail(null);
        setLoading(false);
        return;
      }
      const nextDetail = await getCreditCycleDetail(db, acc, selectedStatementDate, todayIso);
      if (requestSeqRef.current !== seq) {
        return;
      }
      setAccount(acc);
      setDetail(nextDetail);
      if (nextDetail && nextDetail.cycle.statementDate !== selectedStatementDate) {
        setSelectedStatementDate(nextDetail.cycle.statementDate);
      }
      setLoading(false);
    })();
  }, [accountId, db, revision, selectedStatementDate, todayIso]);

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
    [cycleTranslateX],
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

  const cycles = useMemo(() => detail?.cycles ?? [], [detail?.cycles]);
  const activeCycle = detail?.cycle ?? null;
  const activeIndex = useMemo(
    () =>
      activeCycle
        ? cycles.findIndex((c) => c.statementDate === activeCycle.statementDate)
        : -1,
    [activeCycle, cycles],
  );

  const handleShiftCycle = useCallback(
    (delta: number) => {
      if (activeIndex < 0) {
        return;
      }
      const target = cycles[activeIndex + delta];
      if (!target) {
        springCycleBack();
        return;
      }
      hapticSelection();
      setSelectedStatementDate(target.statementDate);
      animateCycleTransition(delta > 0 ? 'next' : 'prev');
    },
    [activeIndex, animateCycleTransition, cycles, springCycleBack],
  );

  useEffect(() => {
    shiftCycleRef.current = handleShiftCycle;
  }, [handleShiftCycle]);

  const cycleSwipeGesture = usePanGesture({
    enabled: cycles.length > 1,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      draggingRef.current = true;
    },
    onUpdate: (event) => {
      if (!draggingRef.current) {
        return;
      }
      const damped = Math.max(-28, Math.min(28, event.translationX * 0.45));
      cycleTranslateX.setValue(damped);
    },
    onDeactivate: (event) => {
      if (!draggingRef.current) {
        return;
      }
      draggingRef.current = false;
      const projected = event.translationX + event.velocityX * 0.12;
      if (projected < -36 || (event.velocityX < -420 && event.translationX < -12)) {
        shiftCycleRef.current(1);
      } else if (projected > 36 || (event.velocityX > 420 && event.translationX > 12)) {
        shiftCycleRef.current(-1);
      } else {
        springCycleBack();
      }
    },
    onFinalize: () => {
      if (draggingRef.current) {
        draggingRef.current = false;
        springCycleBack();
      }
    },
  });

  const handleSwitchRule = async (nextRule: StatementDayRule) => {
    if (!account || updatingRule || nextRule === account.statementDayRule) {
      return;
    }
    setUpdatingRule(true);
    try {
      const updated = await updateAccountStatementDayRule(db, account.id, nextRule);
      setAccount(updated);
      notifyChange();
    } catch {
      hapticWarning();
    } finally {
      setUpdatingRule(false);
    }
  };

  const spendingSections = useMemo(
    () => groupTransactionsByDay(detail?.spendingItems ?? [], 'native'),
    [detail?.spendingItems],
  );

  if (loading) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账期详情' }} />
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      </SafeScreen>
    );
  }

  if (!account || !detail || !activeCycle) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账期详情' }} />
        <View style={styles.center}>
          <EmptyState
            icon="card-outline"
            title="暂无账期信息"
            description="请先在账户编辑页设置信用卡出账日"
          />
        </View>
      </SafeScreen>
    );
  }

  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex >= 0 && activeIndex < cycles.length - 1;
  const canRepay = !account.isArchived && activeCycle.remainingCents > 0;

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: `${account.name} · 账期` }} />

      <ScrollView
        style={styles.flex}
        onScrollBeginDrag={interactions.closeAllSwipes}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: theme.spacing.lg,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
            gap: theme.spacing.lg,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <GestureDetector gesture={cycleSwipeGesture}>
          <Animated.View style={{ transform: [{ translateX: cycleTranslateX }] }}>
            <CreditCycleSummaryCard
              cycle={activeCycle}
              currency={account.currency}
              amountsHidden={amountsHidden}
              canGoPrev={canGoPrev}
              canGoNext={canGoNext}
              canRepay={canRepay}
              onShiftCycle={handleShiftCycle}
              onPressRepay={() => {
                hapticLight();
                router.push({
                  pathname: '/repayment',
                  params: {
                    liabilityAccountId: account.id,
                    statementDate: activeCycle.statementDate,
                  },
                });
              }}
            />
          </Animated.View>
        </GestureDetector>

        <SurfaceCard padding="md">
          <View style={styles.ruleRow}>
            <View style={styles.flex}>
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                出账日当天消费
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                每月 {account.statementDay} 日消费归属，切换后立即重算全部账期
              </Text>
            </View>
            <SlidingSegmentedControl
              options={RULE_OPTIONS}
              value={account.statementDayRule}
              onChange={(next) => {
                void handleSwitchRule(next);
              }}
              height={44}
              shape="rounded"
              trackTone="surface"
              textSize="xs"
              style={styles.ruleSegmented}
            />
          </View>
        </SurfaceCard>

        <View>
          <SectionHeader title="本期消费明细" right={`${detail.spendingItems.length} 笔`} />
          {spendingSections.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="本期暂无消费记录"
              description={`${activeCycle.startDate} 至 ${activeCycle.endDate} 期间未产生支出或退款`}
            />
          ) : (
            <View style={{ gap: theme.spacing.md }}>
              {spendingSections.map((section) => (
                <View key={section.occurredOn}>
                  <Text
                    style={{
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                      marginBottom: theme.spacing.xs,
                      paddingHorizontal: 4,
                    }}
                  >
                    {formatDaySectionTitle(section.occurredOn)}
                  </Text>
                  <SurfaceCard>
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
                        showNote={showRowNote}
                        showOriginalAmount
                      />
                    ))}
                  </SurfaceCard>
                </View>
              ))}
            </View>
          )}
        </View>

        {detail.repaymentItems.length > 0 ? (
          <View>
            <SectionHeader title="指定本期还款" right={`${detail.repaymentItems.length} 笔`} />
            <SurfaceCard>
              {detail.repaymentItems.map((item, idx) => (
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
                  showDivider={idx < detail.repaymentItems.length - 1}
                  showNote={showRowNote}
                />
              ))}
            </SurfaceCard>
          </View>
        ) : null}

        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: 12,
            lineHeight: 16,
            paddingHorizontal: 4,
          }}
        >
          指定还本期的还款优先抵扣本期，其余未指定账期的还款按最早账期顺序自动抵扣；左右滑动顶部账期卡可快速切换上下期。
        </Text>
      </ScrollView>

      {interactions.overlays}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ruleSegmented: { width: 172 },
});
