/**
 * 约束简报（Workflow B / C）：
 * - 设置侧栏一级入口直达的「周期账单」管理中心，支持固定周期支出、弹性月薪、房贷与信用卡日历四大模式
 */
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../src/features/accounts/rules/account-order-rules';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { normalizeCurrencyCode } from '../src/shared/currency/currency';
import { countAccountUsage } from '../src/features/accounts/usage-query';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { MortgagePrepaySheet } from '../src/features/recurring/components/MortgagePrepaySheet';
import { RecurringEditorSheet } from '../src/features/recurring/components/RecurringEditorSheet';
import { RecurringManualAccountPickerSheet } from '../src/features/recurring/components/RecurringManualAccountPickerSheet';
import { RecurringPlanCard } from '../src/features/recurring/components/RecurringPlanCard';
import { RecurringPostingWarningDialog } from '../src/features/recurring/components/RecurringPostingWarningDialog';
import { SalaryPostSheet } from '../src/features/recurring/components/SalaryPostSheet';
import {
  deleteRecurringPlan,
  executeMortgagePrepayment,
  listRecurringPlans,
  postSalaryPlan,
  upsertRecurringPlan,
} from '../src/features/recurring/service';
import type { RecurringPlan } from '../src/features/recurring/types';
import { useRecurringPosting } from '../src/features/recurring/use-recurring-posting';
import { useSecurity } from '../src/features/security/security-context';
import { useCurrency } from '../src/features/currency';
import { getTodayIsoDate, shiftIsoDate } from '../src/shared/date/date';
import { hapticLight } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

export default function RecurringPlansScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { baseCurrency } = useCurrency();
  const { amountsHidden } = useSecurity();

  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});
  const [categories, setCategories] = useState<Category[]>([]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<RecurringPlan | null>(null);
  const [salaryTarget, setSalaryTarget] = useState<RecurringPlan | null>(null);
  const [prepayPickPlan, setPrepayPickPlan] = useState<RecurringPlan | null>(null);
  const [prepayAccountId, setPrepayAccountId] = useState<string | undefined>(undefined);
  const [prepayTarget, setPrepayTarget] = useState<RecurringPlan | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecurringPlan | null>(null);
  const [undoTarget, setUndoTarget] = useState<RecurringPlan | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const todayIso = getTodayIsoDate();
  const posting = useRecurringPosting({ db, todayIso, onChanged: notifyChange });

  useEffect(() => {
    let active = true;
    void (async () => {
      const sinceIso = shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS);
      const [planList, accList, catList, usage] = await Promise.all([
        listRecurringPlans(db),
        listAccounts(db, { includeArchived: true }),
        listCategories(db),
        countAccountUsage(db, sinceIso),
      ]);
      if (active) {
        setPlans(planList);
        setAccounts(accList);
        setAccountUsage(usage);
        setCategories(catList);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  const orderedAccounts = useMemo(
    () => orderAccountsForRecording(accounts, accountUsage),
    [accounts, accountUsage],
  );

  const accountMap = useMemo(() => {
    const map = new Map<string, Account>();
    for (const acc of accounts) {
      map.set(acc.id, acc);
    }
    return map;
  }, [accounts]);

  const activeToastText = toastMsg ?? posting.toast?.text ?? null;
  const activeToastUndoId = toastMsg ? null : (posting.toast?.undoPlanId ?? null);

  const showToast = (msg: string) => {
    posting.setToast(null);
    setToastMsg(msg);
  };

  const dismissToast = () => {
    setToastMsg(null);
    posting.setToast(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    await deleteRecurringPlan(db, deleteTarget.id);
    setDeleteTarget(null);
    notifyChange();
    hapticLight();
  };

  const handleConfirmUndo = async () => {
    if (!undoTarget) {
      return;
    }
    const targetId = undoTarget.id;
    setUndoTarget(null);
    await posting.undo(targetId);
  };

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen
        options={{
          title: '周期账单',
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="现金流与订阅"
                hitSlop={10}
                onPress={() => {
                  hapticLight();
                  router.push('/cashflow');
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="trending-up-outline" size={22} color={theme.colors.action} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="新增周期计划"
                hitSlop={10}
                onPress={() => {
                  hapticLight();
                  setEditingPlan(null);
                  setEditorOpen(true);
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="add" size={24} color={theme.colors.action} />
              </Pressable>
            </View>
          ),
        }}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 12,
        }}
      >
        {activeToastText ? (
          <View
            style={[
              styles.toastBar,
              { backgroundColor: theme.colors.actionSurface, borderRadius: 10 },
            ]}
          >
            <Text
              style={{
                flex: 1,
                color: theme.colors.actionTextOnSubtle,
                fontSize: 12,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {activeToastText}
            </Text>
            {activeToastUndoId ? (
              <Pressable
                hitSlop={8}
                accessibilityRole="button"
                onPress={() => {
                  const undoId = activeToastUndoId;
                  dismissToast();
                  void posting.undo(undoId);
                }}
              >
                <Text style={{ color: theme.colors.action, fontSize: 12, fontWeight: '600' }}>
                  撤回
                </Text>
              </Pressable>
            ) : null}
            <Pressable hitSlop={8} onPress={dismissToast}>
              <AppIcon name="close" size={14} color={theme.colors.action} />
            </Pressable>
          </View>
        ) : null}

        {plans.length === 0 ? (
          <View style={{ marginTop: 32 }}>
            <EmptyState
              icon="repeat-outline"
              title="暂无周期账单计划"
              description="支持房租/宽带/订阅自动记账、弹性月薪（含提前延时与扣款）、等额本息/等额本金房贷提前还款与信用卡还款日追踪"
              actionLabel="新增周期计划"
              onAction={() => {
                setEditingPlan(null);
                setEditorOpen(true);
              }}
            />
          </View>
        ) : (
          plans.map((plan) => (
            <RecurringPlanCard
              key={plan.id}
              plan={plan}
              account={accountMap.get(plan.accountId)}
              accountsById={accountMap}
              todayIso={todayIso}
              amountsHidden={amountsHidden}
              postingPlanId={posting.postingPlanId}
              onRequestPost={(target) => void posting.requestPost(target)}
              onOpenSalaryPost={setSalaryTarget}
              onOpenMortgagePrepay={(target) => {
                if (target.deductMode === 'manual') {
                  setPrepayPickPlan(target);
                } else {
                  setPrepayAccountId(undefined);
                  setPrepayTarget(target);
                }
              }}
              onOpenMortgageSchedule={(planId) => {
                router.push({ pathname: '/mortgage-schedule', params: { planId } });
              }}
              onOpenRepayment={(liabilityAccountId) => {
                router.push({ pathname: '/repayment', params: { liabilityAccountId } });
              }}
              onRequestUndo={setUndoTarget}
              onEdit={(target) => {
                setEditingPlan(target);
                setEditorOpen(true);
              }}
              onRequestDelete={setDeleteTarget}
            />
          ))
        )}
      </ScrollView>

      <RecurringEditorSheet
        visible={editorOpen}
        editingPlan={editingPlan}
        accounts={orderedAccounts}
        categories={categories}
        onClose={() => setEditorOpen(false)}
        onSave={async (input) => {
          await upsertRecurringPlan(db, input);
          notifyChange();
        }}
      />

      <SalaryPostSheet
        plan={salaryTarget}
        currency={normalizeCurrencyCode(accountMap.get(salaryTarget?.accountId ?? '')?.currency)}
        onClose={() => setSalaryTarget(null)}
        onConfirm={async (planId, adjustment) => {
          const res = await postSalaryPlan(db, planId, adjustment);
          notifyChange();
          showToast(
            `已入账实发月薪 ${formatCentsToYuan(
              res.transaction.amountCents,
              normalizeCurrencyCode(res.transaction.currency)
            )}`
          );
        }}
      />

      <MortgagePrepaySheet
        plan={prepayTarget}
        currency={normalizeCurrencyCode(
          accountMap.get(prepayAccountId ?? prepayTarget?.accountId ?? '')?.currency ?? baseCurrency
        )}
        onClose={() => {
          setPrepayTarget(null);
          setPrepayAccountId(undefined);
        }}
        onConfirm={async (params) => {
          const resolvedAccountId = prepayAccountId;
          const res = await executeMortgagePrepayment(db, params.planId, {
            ...params,
            ...(resolvedAccountId ? { accountId: resolvedAccountId } : {}),
          });
          notifyChange();
          const prepayCurrency = normalizeCurrencyCode(
            accountMap.get(resolvedAccountId ?? prepayTarget?.accountId ?? '')?.currency ??
              baseCurrency
          );
          showToast(
            res.simulation.paidOff
              ? '恭喜！该房贷已全部提前结清'
              : `已执行提前还款，次月新月供 ${formatCentsToYuan(
                  res.simulation.newFirstMonthPaymentCents,
                  prepayCurrency
                )}`
          );
        }}
      />

      <RecurringManualAccountPickerSheet
        plan={posting.pickingAccountPlan ?? prepayPickPlan}
        accounts={orderedAccounts}
        onSelect={(accountId) => {
          if (posting.pickingAccountPlan) {
            void posting.confirmAccountPick(accountId);
            return;
          }
          const target = prepayPickPlan;
          setPrepayPickPlan(null);
          if (target) {
            setPrepayAccountId(accountId);
            setPrepayTarget(target);
          }
        }}
        onCancel={() => {
          if (posting.pickingAccountPlan) {
            posting.cancelAccountPick();
          } else {
            setPrepayPickPlan(null);
          }
        }}
      />

      <RecurringPostingWarningDialog
        pending={posting.pending}
        onCancel={posting.cancelPending}
        onConfirm={() => void posting.confirmPending()}
      />

      <ConfirmDialog
        visible={undoTarget !== null}
        title="撤回本期入账"
        message={`将删除「${undoTarget?.name ?? ''}」最近一次入账流水，并恢复账户余额与房贷剩余本金/期数。`}
        icon="arrow-undo-outline"
        tone="warning"
        confirmLabel="撤回本期入账"
        onCancel={() => setUndoTarget(null)}
        onConfirm={() => void handleConfirmUndo()}
      />

      <ConfirmDialog
        visible={deleteTarget !== null}
        title="删除周期计划"
        message={`删除「${deleteTarget?.name ?? ''}」仅停止后续计划，不会删除已入账的历史流水。`}
        icon="trash-outline"
        tone="destructive"
        confirmLabel="删除这项计划"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  toastBar: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
