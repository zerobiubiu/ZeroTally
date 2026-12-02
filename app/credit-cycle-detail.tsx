/**
 * 约束简报（Workflow B）：
 * - 信用账期详情独立二级页：承载账期完整统计（消费总额/退款抵扣/消费净额/已抵扣还款/剩余待还/还款日）、出账日当天消费归属规则切换、「去还这一期」主动作按钮、本期消费与退款明细以及指定本期还款记录
 * - 手势与联动：顶部账期总览卡支持左右跟手滑动切换上下期（与账户详情页账期卡手势一致），切换「出账日当天消费」归属后立即落库并重算全部账期与明细
 * - 单源一致：明细行复用 TransactionRow 与 useTransactionListInteractions，修改/退款/删除均与总明细单源同步
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { formatBillingCycleLabel } from '../src/features/accounts/billing-cycle-rules';
import { getAccountById, updateAccountStatementDayRule } from '../src/features/accounts/service';
import type { Account, StatementDayRule } from '../src/features/accounts/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { TransactionRow } from '../src/features/transactions/components/TransactionRow';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import { groupTransactionsByDay } from '../src/features/transactions/rules';
import { getCreditCycleDetail, type CreditCycleDetail } from '../src/features/transactions/service';
import { formatDaySectionTitle, getTodayIsoDate } from '../src/shared/date/date';
import { hapticLight, hapticSelection, hapticWarning } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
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

function formatMonthDay(isoDate: string): string {
  return `${Number(isoDate.slice(5, 7))}月${Number(isoDate.slice(8, 10))}日`;
}

const RULE_OPTIONS: readonly SlidingSegmentOption<StatementDayRule>[] = [
  { value: 'next', label: '计入下一期' },
  { value: 'current', label: '计入本期' },
];

export default function CreditCycleDetailScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{
    accountId?: string | string[];
    statementDate?: string | string[];
  }>();
  const accountId = firstParam(params.accountId) ?? '';
  const initialStatementDate = firstParam(params.statementDate) ?? null;

  const [account, setAccount] = useState<Account | null>(null);
  const [selectedStatementDate, setSelectedStatementDate] = useState<string | null>(
    initialStatementDate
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

  const cycles = useMemo(() => detail?.cycles ?? [], [detail?.cycles]);
  const activeCycle = detail?.cycle ?? null;
  const activeIndex = useMemo(
    () =>
      activeCycle
        ? cycles.findIndex((c) => c.statementDate === activeCycle.statementDate)
        : -1,
    [activeCycle, cycles]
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
    [activeIndex, animateCycleTransition, cycles, springCycleBack]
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
    () => groupTransactionsByDay(detail?.spendingItems ?? []),
    [detail?.spendingItems]
  );

  const maskAmount = (cents: number) => maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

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
        contentContainerStyle={{
          padding: theme.spacing.lg,
          paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
          gap: theme.spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* 账期核心总览卡（支持左右滑切期与点按箭头切换，承载「去还这一期」主按钮） */}
        <GestureDetector gesture={cycleSwipeGesture}>
          <Animated.View style={{ transform: [{ translateX: cycleTranslateX }] }}>
            <SurfaceCard padding="lg">
              <View style={styles.cycleHeaderRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="上一期"
                  hitSlop={10}
                  disabled={!canGoPrev}
                  onPress={() => handleShiftCycle(-1)}
                  style={({ pressed }) => [
                    styles.cycleNavBtn,
                    !canGoPrev && { opacity: theme.opacity.disabled },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="chevron-back" size={18} color={theme.colors.textSecondary} />
                </Pressable>

                <View style={styles.cycleTitleWrap}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {`${formatBillingCycleLabel(activeCycle)} · ${activeCycle.issued ? '已出账' : '未出账（本期）'}`}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {`${activeCycle.startDate} 至 ${activeCycle.endDate}${
                      activeCycle.dueDate ? ` · 还款日 ${formatMonthDay(activeCycle.dueDate)}` : ''
                    }`}
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="下一期"
                  hitSlop={10}
                  disabled={!canGoNext}
                  onPress={() => handleShiftCycle(1)}
                  style={({ pressed }) => [
                    styles.cycleNavBtn,
                    !canGoNext && { opacity: theme.opacity.disabled },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
                </Pressable>
              </View>

              {/* 主 KPI：剩余待还与本期消费净额 */}
              <View style={[styles.kpiRow, { marginTop: theme.spacing.lg }]}>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    剩余待还
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.tabular,
                      {
                        color:
                          activeCycle.remainingCents > 0
                            ? theme.colors.expense
                            : theme.colors.income,
                        fontSize: theme.fontSize.xxl,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 4,
                      },
                    ]}
                  >
                    {maskAmount(activeCycle.remainingCents)}
                  </Text>
                </View>

                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    本期消费净额
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: theme.fontSize.xxl,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 4,
                      },
                    ]}
                  >
                    {maskAmount(activeCycle.netCents)}
                  </Text>
                </View>
              </View>

              {/* 三列拆解条：消费总额 / 退款抵扣 / 已抵扣还款 */}
              <View
                style={[
                  styles.breakdownBar,
                  {
                    backgroundColor: theme.colors.surface,
                    borderRadius: theme.radius.md,
                    marginTop: theme.spacing.md,
                    paddingVertical: theme.spacing.sm,
                    paddingHorizontal: theme.spacing.md,
                  },
                ]}
              >
                <View style={styles.breakdownCol}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>消费总额</Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {maskAmount(activeCycle.expenseCents)}
                  </Text>
                </View>

                <View style={styles.breakdownCol}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>退款抵扣</Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color:
                          activeCycle.refundCents > 0
                            ? theme.colors.income
                            : theme.colors.textSecondary,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {maskAmount(activeCycle.refundCents)}
                  </Text>
                </View>

                <View style={styles.breakdownCol}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>已抵扣还款</Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color:
                          activeCycle.repaidCents > 0
                            ? theme.colors.action
                            : theme.colors.textSecondary,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {maskAmount(activeCycle.repaidCents)}
                  </Text>
                </View>
              </View>

              {/* 去还这一期主动作按钮（从账户详情页迁移至此） */}
              {canRepay ? (
                <View style={{ marginTop: theme.spacing.lg }}>
                  <Button
                    label="去还这一期"
                    onPress={() => {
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
                </View>
              ) : activeCycle.netCents > 0 && activeCycle.remainingCents === 0 ? (
                <View
                  style={[
                    styles.settledBadge,
                    {
                      backgroundColor: theme.colors.incomeSubtle,
                      borderRadius: theme.radius.md,
                      marginTop: theme.spacing.md,
                    },
                  ]}
                >
                  <AppIcon
                    name="checkmark-circle"
                    size={16}
                    color={theme.colors.incomeTextOnSubtle}
                  />
                  <Text
                    style={{
                      color: theme.colors.incomeTextOnSubtle,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    本期已结清
                  </Text>
                </View>
              ) : null}
            </SurfaceCard>
          </Animated.View>
        </GestureDetector>

        {/* 出账日当天消费归属规则切换卡 */}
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
              <Text style={{ color: theme.colors.textMuted, fontSize: 11, marginTop: 2 }}>
                每月 {account.statementDay} 日消费归属，切换后立即重算全部账期
              </Text>
            </View>
            <SlidingSegmentedControl
              options={RULE_OPTIONS}
              value={account.statementDayRule}
              onChange={(next) => {
                void handleSwitchRule(next);
              }}
              height={32}
              shape="rounded"
              trackTone="surface"
              textSize="xs"
              style={styles.ruleSegmented}
            />
          </View>
        </SurfaceCard>

        {/* 本期消费与退款明细 */}
        <View>
          <SectionHeader
            title="本期消费明细"
            right={`${detail.spendingItems.length} 笔`}
          />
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
                      />
                    ))}
                  </SurfaceCard>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* 指定归属本期的还款流水（如有） */}
        {detail.repaymentItems.length > 0 ? (
          <View>
            <SectionHeader
              title="指定本期还款"
              right={`${detail.repaymentItems.length} 笔`}
            />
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
                />
              ))}
            </SurfaceCard>
          </View>
        ) : null}

        <Text style={{ color: theme.colors.textMuted, fontSize: 11, lineHeight: 16, paddingHorizontal: 4 }}>
          指定还本期的还款优先抵扣本期，其余未指定账期的还款按最早账期顺序自动抵扣；左右滑动顶部账期卡可快速切换上下期。
        </Text>
      </ScrollView>

      {interactions.overlays}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  cycleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cycleNavBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cycleTitleWrap: {
    flex: 1,
    alignItems: 'center',
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 16,
  },
  breakdownBar: {
    flexDirection: 'row',
    gap: 8,
  },
  breakdownCol: {
    flex: 1,
    minWidth: 0,
  },
  settledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  ruleSegmented: {
    width: 172,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
