/**
 * 现金流与订阅页：
 * - 订阅续费管理（新增/编辑/暂停/删除），复用固定支出周期计划与入账逻辑；
 * - 未来 12 个月现金流预测（可展开每月明细）与当前自然年固定支出构成；
 * - 所有金额遵循隐私脱敏开关。
 */
import { Stack } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import {
  CashflowForecastCard,
  CashflowSummaryCard,
} from '../src/features/recurring/forecast/components/CashflowForecastSections';
import { SubscriptionEditorSheet } from '../src/features/recurring/forecast/components/SubscriptionEditorSheet';
import type { CashflowReport } from '../src/features/recurring/forecast/types';
import { getCashflowReport } from '../src/features/recurring/forecast/service';
import {
  deleteRecurringPlan,
  listRecurringPlans,
  upsertRecurringPlan,
} from '../src/features/recurring/service';
import type { RecurringPlan } from '../src/features/recurring/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { normalizeCurrencyCode } from '../src/shared/currency/currency';
import { getTodayIsoDate } from '../src/shared/date/date';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

function frequencyDescription(plan: RecurringPlan): string {
  if (plan.frequency === 'yearly') {
    return `每年 ${plan.monthOfCycle ?? 1} 月 ${plan.dayOfCycle} 日续费`;
  }
  if (plan.frequency === 'quarterly') {
    return `每季度第 ${plan.monthOfCycle ?? 1} 个月 ${plan.dayOfCycle} 日续费`;
  }
  return `每月 ${plan.dayOfCycle} 日续费`;
}

export default function CashflowScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();
  const todayIso = getTodayIsoDate();

  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [plans, setPlans] = useState<RecurringPlan[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [report, setReport] = useState<CashflowReport | null>(null);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSubscription, setEditingSubscription] = useState<RecurringPlan | null>(null);
  const [pendingDelete, setPendingDelete] = useState<RecurringPlan | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [loadedPlans, loadedAccounts, loadedCategories, loadedReport] = await Promise.all([
          listRecurringPlans(db),
          listAccounts(db),
          listCategories(db),
          getCashflowReport(db, todayIso),
        ]);
        if (!active) return;
        setPlans(loadedPlans);
        setAccounts(loadedAccounts);
        setCategories(loadedCategories);
        setReport(loadedReport);
        setLoadError(null);
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : '读取现金流数据失败');
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, todayIso, revision]);

  const spendableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          !account.isArchived &&
          account.isSelectable &&
          account.templateType !== 'debt' &&
          account.templateType !== 'lent' &&
          account.templateType !== 'investment'
      ),
    [accounts]
  );
  const expenseCategories = useMemo(
    () => categories.filter((cat) => !cat.isArchived && cat.type === 'expense'),
    [categories]
  );
  const accountCurrencyById = useMemo(() => {
    const map = new Map<string, string>();
    for (const account of accounts) {
      map.set(account.id, normalizeCurrencyCode(account.currency));
    }
    return map;
  }, [accounts]);

  const subscriptions = useMemo(
    () =>
      plans
        .filter((plan) => plan.kind === 'fixed_expense' && plan.isSubscription === true)
        .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.createdAt.localeCompare(a.createdAt)),
    [plans]
  );

  const handleAddSubscription = () => {
    hapticLight();
    setEditingSubscription(null);
    setEditorOpen(true);
  };

  const handleEditSubscription = (subscription: RecurringPlan) => {
    hapticLight();
    setEditingSubscription(subscription);
    setEditorOpen(true);
  };

  const handleToggleSubscription = async (subscription: RecurringPlan) => {
    hapticLight();
    try {
      const next = { ...subscription, enabled: !subscription.enabled };
      await upsertRecurringPlan(db, next);
      hapticSuccess();
      notifyChange();
    } catch (err) {
      hapticWarning();
      setNotice({
        title: subscription.enabled ? '暂停失败' : '恢复失败',
        message: err instanceof Error ? err.message : '无法更新订阅状态',
      });
    }
  };

  const handleDeleteSubscription = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await deleteRecurringPlan(db, pendingDelete.id);
      hapticSuccess();
      setPendingDelete(null);
      notifyChange();
    } catch (err) {
      hapticWarning();
      setPendingDelete(null);
      setNotice({
        title: '删除失败',
        message: err instanceof Error ? err.message : '无法删除订阅',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '现金流与订阅' }} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        {!loaded ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.action} />
          </View>
        ) : loadError ? (
          <SurfaceCard padding="md">
            <Text style={{ color: theme.colors.expense, fontSize: 14 }}>{loadError}</Text>
          </SurfaceCard>
        ) : report ? (
          <>
            <CashflowSummaryCard report={report} amountsHidden={amountsHidden} />

            <View>
              <SectionHeader
                title={`订阅续费${subscriptions.length > 0 ? ` (${subscriptions.length})` : ''}`}
                right={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="添加订阅"
                    onPress={handleAddSubscription}
                    style={({ pressed }) => [
                      styles.addPill,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.full,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <AppIcon name="add" size={14} color={theme.colors.action} />
                    <Text
                      style={{
                        color: theme.colors.action,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      添加订阅
                    </Text>
                  </Pressable>
                }
              />
              {subscriptions.length === 0 ? (
                <SurfaceCard padding="md">
                  <EmptyState
                    icon="repeat-outline"
                    title="尚未添加订阅"
                    description="添加月度、季度或年度订阅后，可在预测中查看续费安排与年度固定支出"
                  />
                </SurfaceCard>
              ) : (
                <SurfaceCard>
                  {subscriptions.map((subscription, idx) => (
                    <View key={subscription.id}>
                      <View style={styles.subRow}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`编辑订阅 ${subscription.name}`}
                          onPress={() => handleEditSubscription(subscription)}
                          style={({ pressed }) => [
                            styles.flex,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              color: subscription.enabled
                                ? theme.colors.text
                                : theme.colors.textMuted,
                              fontSize: 14,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {subscription.name}
                            {subscription.enabled ? '' : ' · 已暂停'}
                          </Text>
                          <Text
                            style={[
                              styles.tabular,
                              { color: theme.colors.textMuted, fontSize: 12, marginTop: 2 },
                            ]}
                          >
                            {maskSensitiveAmount(
                              formatCentsToYuan(
                                subscription.amountCents,
                                normalizeCurrencyCode(accountCurrencyById.get(subscription.accountId))
                              ),
                              amountsHidden
                            )}{' '}
                            · {frequencyDescription(subscription)}
                            {subscription.autoPost ? ' · 自动入账' : ''}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            subscription.enabled
                              ? `暂停订阅 ${subscription.name}`
                              : `恢复订阅 ${subscription.name}`
                          }
                          hitSlop={6}
                          onPress={() => void handleToggleSubscription(subscription)}
                          style={({ pressed }) => [
                            styles.subAction,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <Text
                            style={{
                              color: theme.colors.action,
                              fontSize: 12,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {subscription.enabled ? '暂停' : '恢复'}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`删除订阅 ${subscription.name}`}
                          hitSlop={8}
                          onPress={() => {
                            hapticLight();
                            setPendingDelete(subscription);
                          }}
                          style={({ pressed }) => [
                            styles.subAction,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <AppIcon
                            name="trash-outline"
                            size={17}
                            color={theme.colors.textMuted}
                          />
                        </Pressable>
                      </View>
                      {idx < subscriptions.length - 1 ? (
                        <View
                          style={[
                            styles.rowDivider,
                            {
                              backgroundColor: theme.colors.divider,
                              height: theme.borderWidth.hairline,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                  ))}
                </SurfaceCard>
              )}
            </View>

            <CashflowForecastCard
              report={report}
              amountsHidden={amountsHidden}
              expandedMonth={expandedMonth}
              onToggleMonth={(monthKey) => {
                hapticLight();
                setExpandedMonth(expandedMonth === monthKey ? null : monthKey);
              }}
            />
          </>
        ) : null}
      </ScrollView>

      {editorOpen ? (
        <SubscriptionEditorSheet
          visible
          subscription={editingSubscription}
          accounts={spendableAccounts}
          categories={expenseCategories}
          onClose={() => {
            setEditorOpen(false);
            setEditingSubscription(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        visible={pendingDelete !== null}
        title="删除订阅？"
        message={
          pendingDelete
            ? `将删除订阅「${pendingDelete.name}」，不再参与现金流预测；已入账的历史流水不会被删除。`
            : ''
        }
        icon="trash-outline"
        tone="destructive"
        confirmLabel="删除这项订阅"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={() => void handleDeleteSubscription()}
      />

      <ConfirmDialog
        visible={notice !== null}
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        icon="alert-circle-outline"
        tone="destructive"
        confirmLabel="知道了"
        hideCancel
        onCancel={() => setNotice(null)}
        onConfirm={() => setNotice(null)}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 36, alignItems: 'center' },
  addPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  subAction: {
    minWidth: 38,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  rowDivider: { marginHorizontal: 14 },
  tabular: { fontVariant: ['tabular-nums'] },
});
