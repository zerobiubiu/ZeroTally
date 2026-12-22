import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { useCurrency } from '../../currency';
import { maskSensitiveAmount } from '../../security/rules';
import { formatDeductOrderSummary } from '../deduct-order-rules';
import { computeNextMortgageInstallment } from '../mortgage-rules';
import { computeCreditCardCycleStatus, getPeriodKeyForDate } from '../rules';
import type { RecurringPlan, RecurringPlanKind } from '../types';

const KIND_BADGE: Record<RecurringPlanKind, string> = {
  fixed_expense: '固定支出',
  salary: '弹性月薪',
  mortgage: '房贷',
  credit_card: '信用卡日历',
};

const FREQ_LABEL = {
  monthly: '每月',
  quarterly: '每季',
  yearly: '每年',
  weekly: '每周',
} as const;

export interface RecurringPlanCardProps {
  plan: RecurringPlan;
  account: Account | undefined;
  accountsById?: ReadonlyMap<string, Account>;
  todayIso: string;
  amountsHidden: boolean;
  postingPlanId: string | null;
  onRequestPost: (plan: RecurringPlan) => void;
  onOpenSalaryPost: (plan: RecurringPlan) => void;
  onOpenMortgagePrepay: (plan: RecurringPlan) => void;
  onOpenMortgageSchedule: (planId: string) => void;
  onOpenRepayment: (accountId: string) => void;
  onRequestUndo: (plan: RecurringPlan) => void;
  onEdit: (plan: RecurringPlan) => void;
  onRequestDelete: (plan: RecurringPlan) => void;
}

export function RecurringPlanCard({
  plan,
  account,
  accountsById,
  todayIso,
  amountsHidden,
  postingPlanId,
  onRequestPost,
  onOpenSalaryPost,
  onOpenMortgagePrepay,
  onOpenMortgageSchedule,
  onOpenRepayment,
  onRequestUndo,
  onEdit,
  onRequestDelete,
}: RecurringPlanCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const { baseCurrency } = useCurrency();
  const currency = normalizeCurrencyCode(account?.currency ?? baseCurrency);
  const fmt = (cents: number): string => formatCentsToYuan(cents, currency);
  const currentPeriod = getPeriodKeyForDate(todayIso, plan.frequency);
  const postedThisPeriod = plan.lastPostedPeriod === currentPeriod;

  const mortgageNext =
    plan.kind === 'mortgage' && plan.mortgage
      ? computeNextMortgageInstallment({
          method: plan.mortgage.method,
          remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
          annualRateBps: plan.mortgage.annualRateBps,
          remainingMonths: plan.mortgage.remainingMonths,
        })
      : null;

  const cardStatus =
    plan.kind === 'credit_card' && plan.creditCard
      ? computeCreditCardCycleStatus(plan.creditCard, todayIso)
      : null;
  const creditDebtCents = account && account.balanceCents < 0 ? Math.abs(account.balanceCents) : 0;

  return (
    <View
      style={[
        styles.planCard,
        { backgroundColor: theme.colors.surfaceRaised, borderRadius: 16 },
      ]}
    >
      <View style={styles.planTop}>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.kindBadge,
                { backgroundColor: theme.colors.actionSurface, borderRadius: 6 },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.actionTextOnSubtle,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {KIND_BADGE[plan.kind]}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                flex: 1,
                color: theme.colors.text,
                fontSize: 16,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {plan.name}
            </Text>
          </View>

          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4 }}>
            {plan.kind === 'credit_card' && plan.creditCard
              ? `${account?.name ?? '未绑定账户'} · 账单日 ${plan.creditCard.statementDay} 日 · 还款日 ${plan.creditCard.dueDay} 日`
              : plan.kind === 'mortgage' && plan.mortgage
                ? `${plan.mortgage.method === 'equal_installment' ? '等额本息' : '等额本金'} · 剩 ${plan.mortgage.remainingMonths} 期 · ${(plan.mortgage.annualRateBps / 100).toFixed(2)}% · 每月 ${plan.dayOfCycle} 日${
                    (plan.deductMode === 'ordered' || plan.deductMode === 'manual') && accountsById
                      ? ` · ${formatDeductOrderSummary(plan, accountsById)}`
                      : ''
                  }`
                : `${FREQ_LABEL[plan.frequency]} ${plan.dayOfCycle} ${plan.frequency === 'weekly' ? '' : '日'} · ${
                    accountsById
                      ? formatDeductOrderSummary(plan, accountsById)
                      : (account?.name ?? '未选账户')
                  }${plan.autoPost && plan.deductMode !== 'manual' ? ' · 自动入账' : ''}`}
          </Text>
        </View>

        <View style={styles.amountCol}>
          <Text
            style={[
              styles.tabular,
              {
                color:
                  plan.kind === 'salary'
                    ? theme.colors.income
                    : plan.kind === 'credit_card' && creditDebtCents > 0
                      ? theme.colors.expense
                      : theme.colors.text,
                fontSize: 16,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {plan.kind === 'mortgage'
              ? mortgageNext
                ? maskSensitiveAmount(fmt(mortgageNext.paymentCents), amountsHidden)
                : '已结清'
              : plan.kind === 'credit_card'
                ? maskSensitiveAmount(fmt(creditDebtCents), amountsHidden)
                : plan.kind === 'salary'
                  ? maskSensitiveAmount(`+${fmt(plan.amountCents)}`, amountsHidden)
                  : maskSensitiveAmount(fmt(plan.amountCents), amountsHidden)}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {plan.kind === 'mortgage'
              ? '下期月供'
              : plan.kind === 'credit_card' && cardStatus
                ? cardStatus.daysUntilDue === 0
                  ? '今日还款'
                  : `${cardStatus.daysUntilDue} 天后还款`
                : postedThisPeriod
                  ? '本期已入账'
                  : '本期未入账'}
          </Text>
        </View>
      </View>

      {plan.kind === 'mortgage' && plan.mortgage && mortgageNext ? (
        <View style={styles.mortgageDetailRow}>
          <Text
            style={[
              styles.flex,
              styles.tabular,
              { color: theme.colors.textSecondary, fontSize: 12 },
            ]}
          >
            剩本金{' '}
            {maskSensitiveAmount(fmt(plan.mortgage.remainingPrincipalCents), amountsHidden)}{' '}
            · 下期本金{' '}
            {maskSensitiveAmount(fmt(mortgageNext.principalCents), amountsHidden)} +
            利息 {maskSensitiveAmount(fmt(mortgageNext.interestCents), amountsHidden)}
            {plan.lastPostedDate ? ` · 上次入账 ${plan.lastPostedDate}` : ''}
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              hapticLight();
              onOpenMortgageSchedule(plan.id);
            }}
          >
            <Text
              style={{
                color: theme.colors.action,
                fontSize: 12,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              还款计划 ›
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={[styles.divider, { backgroundColor: theme.colors.divider }]} />

      <View style={styles.actionsRow}>
        {plan.kind === 'fixed_expense' ? (
          <Pressable
            accessibilityRole="button"
            disabled={postingPlanId !== null}
            onPress={() => onRequestPost(plan)}
            style={({ pressed }) => [
              styles.primaryPill,
              { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
              postingPlanId !== null && { opacity: theme.opacity.disabled },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                fontSize: 12,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {postingPlanId === plan.id
                ? '入账中…'
                : postedThisPeriod
                  ? '再记一笔'
                  : '立即入账'}
            </Text>
          </Pressable>
        ) : null}

        {plan.kind === 'salary' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hapticLight();
              onOpenSalaryPost(plan);
            }}
            style={({ pressed }) => [
              styles.primaryPill,
              { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                fontSize: 12,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              发薪确认（可调日期/扣款）
            </Text>
          </Pressable>
        ) : null}

        {plan.kind === 'mortgage' && (plan.mortgage?.remainingPrincipalCents ?? 0) > 0 ? (
          <>
            <Pressable
              accessibilityRole="button"
              disabled={postingPlanId !== null}
              onPress={() => onRequestPost(plan)}
              style={({ pressed }) => [
                styles.primaryPill,
                { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
                postingPlanId !== null && { opacity: theme.opacity.disabled },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.actionTextOnSubtle,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {postingPlanId === plan.id ? '入账中…' : '记本期月供'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                onOpenMortgagePrepay(plan);
              }}
              style={({ pressed }) => [
                styles.secondaryPill,
                { backgroundColor: theme.colors.chipInactive, borderRadius: 8 },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                提前还款
              </Text>
            </Pressable>
          </>
        ) : null}

        {plan.kind === 'credit_card' && account ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              hapticLight();
              onOpenRepayment(account.id);
            }}
            style={({ pressed }) => [
              styles.primaryPill,
              { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.actionTextOnSubtle,
                fontSize: 12,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              立即还款
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.flex} />

        {plan.lastPosting && postedThisPeriod ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="撤回本期入账"
            hitSlop={8}
            onPress={() => {
              hapticLight();
              onRequestUndo(plan);
            }}
            style={styles.iconAction}
          >
            <AppIcon name="arrow-undo-outline" size={18} color={theme.colors.warning} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="编辑计划"
          hitSlop={8}
          onPress={() => {
            hapticLight();
            onEdit(plan);
          }}
          style={styles.iconAction}
        >
          <AppIcon name="create-outline" size={18} color={theme.colors.textMuted} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="删除计划"
          hitSlop={8}
          onPress={() => {
            hapticLight();
            onRequestDelete(plan);
          }}
          style={styles.iconAction}
        >
          <AppIcon name="trash-outline" size={18} color={theme.colors.expense} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  planCard: { padding: 14 },
  planTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kindBadge: { paddingHorizontal: 6, paddingVertical: 2 },
  amountCol: { alignItems: 'flex-end' },
  divider: { height: 1, marginVertical: 10 },
  mortgageDetailRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryPill: { height: 32, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  secondaryPill: {
    height: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconAction: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
});
