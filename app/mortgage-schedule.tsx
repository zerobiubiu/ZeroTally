/**
 * 房贷还款计划查看页：
 * 按当前剩余本金、利率、期数与每月还款日静态推算剩余全部期数的本息拆解，
 * 用于核对银行账单与提前还款前的整体预估；列表虚拟化以承载最长 600 期。
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { getAccountById } from '../src/features/accounts/service';
import { MortgageRatePanel } from '../src/features/recurring/components/MortgageRatePanel';
import {
  buildMortgageSchedule,
  normalizeMortgageRateAdjustments,
  resolveMortgageAnnualRateBps,
  resolveMortgageScheduleStartIso,
  summarizeMortgageSchedule,
} from '../src/features/recurring/mortgage-rules';
import { listRecurringPlans } from '../src/features/recurring/service';
import type { RecurringPlan } from '../src/features/recurring/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { normalizeCurrencyCode, type CurrencyCode } from '../src/shared/currency/currency';
import { getTodayIsoDate } from '../src/shared/date/date';
import { formatCentsToYuan } from '../src/shared/money/money';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export default function MortgageScheduleScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision } = useDatabase();
  const { amountsHidden } = useSecurity();
  const params = useLocalSearchParams<{ planId?: string | string[] }>();
  const planId = firstParam(params.planId);
  const todayIso = getTodayIsoDate();

  const [plan, setPlan] = useState<RecurringPlan | null>(null);
  const [currency, setCurrency] = useState<CurrencyCode>('CNY');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const plans = await listRecurringPlans(db);
      const found = plans.find((item) => item.id === planId) ?? null;
      const account = found ? await getAccountById(db, found.accountId) : null;
      if (active) {
        setPlan(found);
        setCurrency(normalizeCurrencyCode(account?.currency));
        setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, planId, revision]);

  const schedule = useMemo(() => {
    if (!plan?.mortgage) {
      return [];
    }
    return buildMortgageSchedule({
      method: plan.mortgage.method,
      remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
      annualRateBps: plan.mortgage.annualRateBps,
      remainingMonths: plan.mortgage.remainingMonths,
      dayOfCycle: plan.dayOfCycle,
      startFromIso: resolveMortgageScheduleStartIso({
        lastPaymentDate: plan.mortgage.lastPaymentDate,
        todayIso,
        dayOfCycle: plan.dayOfCycle,
      }),
      rateAdjustments: normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments),
    });
  }, [plan, todayIso]);

  const totals = useMemo(() => summarizeMortgageSchedule(schedule), [schedule]);
  const fmt = (cents: number): string => formatCentsToYuan(cents, currency);

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '还款计划' }} />
      {!loaded ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.action} />
        </View>
      ) : !plan?.mortgage ? (
        <View style={{ marginTop: 32, paddingHorizontal: 16 }}>
          <EmptyState
            icon="calendar-outline"
            title="未找到房贷计划"
            description="该计划可能已被删除，或不是房贷类型。"
          />
        </View>
      ) : (
        <FlatList
          data={schedule}
          keyExtractor={(item) => String(item.period)}
          initialNumToRender={20}
          contentContainerStyle={{
            padding: 16,
            paddingBottom: Math.max(insets.bottom, 16) + 24,
            gap: 8,
          }}
          ListHeaderComponent={
            <View style={{ gap: 10 }}>
              <View
                style={[
                  styles.summaryCard,
                  { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.md },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.text,
                    fontSize: 16,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {plan.name}
                </Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                  {plan.mortgage.method === 'equal_installment' ? '等额本息' : '等额本金'} · 年利率{' '}
                  {(resolveMortgageAnnualRateBps(
                    plan.mortgage.annualRateBps,
                    normalizeMortgageRateAdjustments(plan.mortgage.rateAdjustments),
                    todayIso.slice(0, 7)
                  ) / 100).toFixed(2)}
                  % · 每月 {plan.dayOfCycle} 日
                </Text>
                <View style={[styles.metricRow, { marginTop: 8 }]}>
                  <Metric
                    label="剩余本金"
                    value={maskSensitiveAmount(fmt(plan.mortgage.remainingPrincipalCents), amountsHidden)}
                  />
                  <Metric label="剩余期数" value={`${plan.mortgage.remainingMonths} 期`} />
                </View>
                <View style={[styles.metricRow, { marginTop: 6 }]}>
                  <Metric
                    label="剩余总还款"
                    value={maskSensitiveAmount(fmt(totals.totalPaymentCents), amountsHidden)}
                  />
                  <Metric
                    label="其中利息"
                    value={maskSensitiveAmount(fmt(totals.totalInterestCents), amountsHidden)}
                  />
                </View>
                {totals.lastDueOn ? (
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 8 }}>
                    按当前状态预计 {totals.lastDueOn} 还清
                  </Text>
                ) : null}
              </View>
              <MortgageRatePanel plan={plan} todayIso={todayIso} currency={currency} />

              <Text style={{ color: theme.colors.textMuted, fontSize: 12, lineHeight: 16 }}>
                本表按当前剩余本金、分段利率与期数推算，实际金额以银行账单为准；若本期已过还款日仍未入账，首期即本期应还，已入账则从下期开始。实际入账与提前还款也使用对应到期月份的执行利率。
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.row,
                { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.sm },
              ]}
            >
              <View style={styles.flex}>
                <Text
                  style={{
                    color: theme.colors.text,
                    fontSize: 14,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  第 {item.period} 期 · {item.dueOn}
                </Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                  本金 {maskSensitiveAmount(fmt(item.principalCents), amountsHidden)} · 利息{' '}
                  {maskSensitiveAmount(fmt(item.interestCents), amountsHidden)}
                </Text>
              </View>
              <View style={styles.amountCol}>
                <Text
                  style={[
                    styles.tabular,
                    { color: theme.colors.text, fontSize: 14, fontWeight: theme.fontWeight.semibold },
                  ]}
                >
                  {maskSensitiveAmount(fmt(item.paymentCents), amountsHidden)}
                </Text>
                <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
                  剩本金 {maskSensitiveAmount(fmt(item.remainingPrincipalCents), amountsHidden)}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeScreen>
  );
}

function Metric({ label, value }: { label: string; value: string }): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={styles.flex}>
      <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>{label}</Text>
      <Text
        style={[
          styles.tabular,
          {
            color: theme.colors.text,
            fontSize: 16,
            fontWeight: theme.fontWeight.semibold,
            marginTop: 2,
          },
        ]}
      >
        {value}
      </Text>
    </View>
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
  },
  summaryCard: {
    padding: 14,
  },
  metricRow: {
    flexDirection: 'row',
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  amountCol: {
    alignItems: 'flex-end',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});