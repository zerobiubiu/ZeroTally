/**
 * 首页周期账单快捷条：
 * 仅在有「本期已到日、尚未入账」的固定支出 / 房贷时出现，一键入账并可当场撤回，
 * 避免为了记一笔月供反复进出设置里的周期账单页。
 */
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import { listAccounts } from '../../accounts/service';
import type { Account } from '../../accounts/types';
import { useCurrency } from '../../currency';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { getTodayIsoDate } from '../../../shared/date/date';
import { formatCentsToYuan } from '../../../shared/money/money';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { computeNextMortgageInstallment } from '../mortgage-rules';
import { isPlanDueForDate } from '../rules';
import { listRecurringPlans } from '../service';
import type { RecurringPlan } from '../types';
import { useRecurringPosting } from '../use-recurring-posting';
import { RecurringManualAccountPickerSheet } from './RecurringManualAccountPickerSheet';
import { RecurringPostingWarningDialog } from './RecurringPostingWarningDialog';

export function RecurringQuickStrip(): React.JSX.Element | null {
  const { theme } = useTheme();
  const { baseCurrency } = useCurrency();
  const { amountsHidden } = useSecurity();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const todayIso = getTodayIsoDate();

  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const posting = useRecurringPosting({ db, todayIso, onChanged: notifyChange });

  useEffect(() => {
    let active = true;
    void (async () => {
      const [list, accs] = await Promise.all([
        listRecurringPlans(db),
        listAccounts(db, { includeArchived: true }),
      ]);
      if (active) {
        setPlans(list);
        setAccounts(accs);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  const accountCurrencyById = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      map.set(acc.id, normalizeCurrencyCode(acc.currency));
    }
    return map;
  }, [accounts]);

  const duePlans = useMemo(
    () =>
      plans.filter(
        (plan) =>
          (plan.kind === 'fixed_expense' || plan.kind === 'mortgage') &&
          isPlanDueForDate(plan, todayIso) &&
          (plan.kind !== 'mortgage' || (plan.mortgage?.remainingPrincipalCents ?? 0) > 0)
      ),
    [plans, todayIso]
  );

  if (duePlans.length === 0 && !posting.toast) {
    return null;
  }

  return (
    <View style={{ marginTop: theme.spacing.xl, gap: 8 }}>
      {duePlans.length > 0 ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <View style={styles.headerRow}>
            <View style={styles.headerTitle}>
              <AppIcon name="repeat-outline" size={15} color={theme.colors.action} />
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                本期待入账
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.push('/recurring')}
            >
              <Text style={{ color: theme.colors.action, fontSize: theme.fontSize.xs }}>
                全部计划
              </Text>
            </Pressable>
          </View>

          {duePlans.map((plan) => {
            const next =
              plan.kind === 'mortgage' && plan.mortgage
                ? computeNextMortgageInstallment({
                    method: plan.mortgage.method,
                    remainingPrincipalCents: plan.mortgage.remainingPrincipalCents,
                    annualRateBps: plan.mortgage.annualRateBps,
                    remainingMonths: plan.mortgage.remainingMonths,
                  })
                : null;
            const amountCents = next?.paymentCents ?? plan.amountCents;
            return (
              <View key={plan.id} style={styles.itemRow}>
                <View style={styles.flex}>
                  <Text numberOfLines={1} style={{ color: theme.colors.text, fontSize: 14 }}>
                    {plan.name}
                  </Text>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    {plan.kind === 'mortgage'
                      ? `房贷月供 · 剩 ${plan.mortgage?.remainingMonths ?? 0} 期`
                      : `固定支出 · 每月 ${plan.dayOfCycle} 日`}
                    {plan.deductMode === 'manual'
                      ? ' · 手动选户'
                      : plan.deductMode === 'ordered' && (plan.deductAccountIds?.length ?? 0) > 1
                        ? ' · 按序扣款'
                        : ''}
                    {' · '}
                    {maskSensitiveAmount(
                      formatCentsToYuan(
                        amountCents,
                        normalizeCurrencyCode(
                          accountCurrencyById.get(plan.accountId) ?? baseCurrency
                        )
                      ),
                      amountsHidden
                    )}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`入账 ${plan.name}`}
                  disabled={posting.postingPlanId !== null}
                  onPress={() => void posting.requestPost(plan)}
                  style={({ pressed }) => [
                    styles.pill,
                    { backgroundColor: theme.colors.actionSurface, borderRadius: 8 },
                    posting.postingPlanId !== null && { opacity: theme.opacity.disabled },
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
                    {posting.postingPlanId === plan.id ? '入账中…' : '记一笔'}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      ) : null}

      {posting.toast ? (
        <View
          style={[
            styles.toast,
            { backgroundColor: theme.colors.actionSurface, borderRadius: theme.radius.sm },
          ]}
        >
          <Text
            style={{
              flex: 1,
              color: theme.colors.actionTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {posting.toast.text}
          </Text>
          {posting.toast.undoPlanId ? (
            <Pressable
              hitSlop={8}
              onPress={() => {
                const undoPlanId = posting.toast?.undoPlanId;
                if (undoPlanId) {
                  void posting.undo(undoPlanId);
                }
              }}
            >
              <Text style={{ color: theme.colors.action, fontSize: theme.fontSize.xs }}>撤回</Text>
            </Pressable>
          ) : null}
          <Pressable hitSlop={8} onPress={() => posting.setToast(null)}>
            <AppIcon name="close" size={14} color={theme.colors.action} />
          </Pressable>
        </View>
      ) : null}

      <RecurringManualAccountPickerSheet
        plan={posting.pickingAccountPlan}
        accounts={accounts}
        onSelect={posting.confirmAccountPick}
        onCancel={posting.cancelAccountPick}
      />

      <RecurringPostingWarningDialog
        pending={posting.pending}
        onCancel={posting.cancelPending}
        onConfirm={() => void posting.confirmPending()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  card: {
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pill: {
    height: 30,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toast: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});