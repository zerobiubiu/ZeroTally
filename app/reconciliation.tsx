/**
 * 账户对账中心：
 * - 选择账户，录入实际余额/欠款（带符号），对照当前账面余额计算差额；
 * - 展示上次对账后新增或修改过的流水以定位差额，并保留对账历史；
 * - 差额修正复用账户详情页既有「平账」流程，不在此页直接改动余额。
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { ReconciliationRecordsSection } from '../src/features/accounts/reconciliation/components/ReconciliationRecordsSection';
import {
  getAccountReconciliationData,
  saveAccountReconciliation,
  type AccountReconciliationData,
} from '../src/features/accounts/reconciliation';
import { describeAccountBalance } from '../src/features/accounts/rules';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { getCurrencyMeta, normalizeCurrencyCode, type CurrencyCode } from '../src/shared/currency/currency';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import {
  formatCentsToYuan,
  parseSignedYuanToCents,
  truncateExcessDecimalsInput,
} from '../src/shared/money/money';
import { Button } from '../src/shared/ui/Button';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { OptionChip } from '../src/shared/ui/OptionChip';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function signedCentsText(cents: number, currency: CurrencyCode): string {
  return `${cents >= 0 ? '+' : '-'}${formatCentsToYuan(Math.abs(cents), currency)}`;
}

export default function ReconciliationScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();
  const params = useLocalSearchParams<{ accountId?: string | string[] }>();
  const initialAccountId = firstParam(params.accountId) ?? '';

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState(initialAccountId);
  const [data, setData] = useState<AccountReconciliationData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [actualInput, setActualInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const all = await listAccounts(db, { includeArchived: true });
        if (!active) return;
        setAccounts(all);
        setSelectedAccountId((current) => {
          if (current && all.some((item) => item.id === current)) return current;
          if (initialAccountId && all.some((item) => item.id === initialAccountId)) {
            return initialAccountId;
          }
          return all.find((item) => !item.isArchived)?.id ?? all[0]?.id ?? '';
        });
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : '读取账户列表失败');
      }
    })();
    return () => {
      active = false;
    };
  }, [db, initialAccountId, revision]);

  const loadData = useCallback(
    async (accountId: string) => {
      if (!accountId) {
        setData(null);
        setLoaded(true);
        return;
      }
      try {
        const result = await getAccountReconciliationData(db, accountId);
        setData(result);
        setLoadError(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '读取对账数据失败');
      } finally {
        setLoaded(true);
      }
    },
    [db]
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const accountId = selectedAccountId;
      if (!accountId) {
        if (active) {
          setData(null);
          setLoaded(true);
        }
        return;
      }
      try {
        const result = await getAccountReconciliationData(db, accountId);
        if (active) {
          setData(result);
          setLoadError(null);
        }
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : '读取对账数据失败');
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision, selectedAccountId]);

  const account = data?.account ?? null;
  const accountCurrency = normalizeCurrencyCode(account?.currency);
  const parsedActual = useMemo(() => {
    const trimmed = actualInput.trim();
    if (!trimmed) return null;
    return parseSignedYuanToCents(trimmed, accountCurrency);
  }, [actualInput, accountCurrency]);
  const previewDelta =
    account && parsedActual !== null ? parsedActual - account.balanceCents : null;

  const handleSelectAccount = (accountId: string) => {
    hapticLight();
    setSelectedAccountId(accountId);
    setLoaded(false);
    setData(null);
    setActualInput('');
    setNoteInput('');
    setFormError(null);
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!account || saving) return;
    if (account.isArchived) {
      setFormError('已归档账户不可对账，请先在账户管理恢复归档');
      return;
    }
    if (actualInput.trim().length === 0) {
      setFormError('请输入该账户当前实际余额');
      return;
    }
    if (parsedActual === null) {
      setFormError('请输入有效金额（支持负数，且小数位不超过账户币种精度）');
      return;
    }
    if (noteInput.trim().length > 80) {
      setFormError('对账备注不能超过 80 个字符');
      return;
    }
    setSaving(true);
    setFormError(null);
    setFeedback(null);
    try {
      const saved = await saveAccountReconciliation(db, {
        accountId: account.id,
        actualBalanceCents: parsedActual,
        note: noteInput,
      });
      hapticSuccess();
      setActualInput('');
      setNoteInput('');
      setFeedback(
        saved.record.deltaCents === 0
          ? '已保存对账记录：账面与实际一致。'
          : `已保存对账记录：差额 ${maskSensitiveAmount(
              signedCentsText(saved.record.deltaCents, accountCurrency),
              amountsHidden
            )}，可在账户详情点「平账」修正账面余额。`
      );
      notifyChange();
      await loadData(account.id);
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '保存对账记录失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '账户对账' }} />
      <ScrollView
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        {loadError ? (
          <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{loadError}</Text>
        ) : null}

        <SurfaceCard padding="md">
          <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginBottom: 8 }}>
            选择对账账户
          </Text>
          {accounts.length === 0 ? (
            <Text style={{ color: theme.colors.textMuted, fontSize: 14 }}>暂无账户</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {accounts.map((item) => (
                  <OptionChip
                    key={item.id}
                    label={item.isArchived ? `${item.name}（已归档）` : item.name}
                    selected={selectedAccountId === item.id}
                    onPress={() => handleSelectAccount(item.id)}
                  />
                ))}
              </View>
            </ScrollView>
          )}
        </SurfaceCard>

        {!loaded && !data ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.action} />
          </View>
        ) : !account ? (
          <EmptyState icon="scale-outline" title="请选择需要核对的账户" />
        ) : (
          <>
            <SurfaceCard padding="md">
              <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>当前账面余额</Text>
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.text,
                    fontSize: 24,
                    fontWeight: theme.fontWeight.semibold,
                    marginTop: 2,
                  },
                ]}
              >
                {maskSensitiveAmount(
                  describeAccountBalance(account).amountText,
                  amountsHidden
                )}
              </Text>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4 }}>
                {describeAccountBalance(account).caption} · 录入实际余额时保留正负号：欠款 / 透支为负
                （如 -1200.50）。
              </Text>

              <View
                style={[
                  styles.inputRow,
                  {
                    backgroundColor: theme.colors.surfaceGrouped,
                    borderRadius: 10,
                    marginTop: 12,
                  },
                ]}
              >
                <Text style={{ color: theme.colors.textSecondary, fontSize: 18, fontWeight: '600' }}>
                  {getCurrencyMeta(accountCurrency).symbol}
                </Text>
                <TextInput
                  accessibilityLabel="账户实际余额"
                  value={actualInput}
                  onChangeText={(text) => {
                    setActualInput(
                      truncateExcessDecimalsInput(text.replace(/，/g, ','), accountCurrency)
                    );
                    setFormError(null);
                    setFeedback(null);
                  }}
                  placeholder="输入实际余额，例如 -1200.50"
                  placeholderTextColor={theme.colors.placeholder}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  style={[styles.amountInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>

              <TextInput
                accessibilityLabel="对账备注"
                value={noteInput}
                onChangeText={(text) => {
                  setNoteInput(text);
                  setFormError(null);
                  setFeedback(null);
                }}
                placeholder="备注（选填，例如 核对银行卡 App）"
                placeholderTextColor={theme.colors.placeholder}
                maxLength={80}
                style={[
                  styles.noteInput,
                  {
                    color: theme.colors.text,
                    backgroundColor: theme.colors.surfaceGrouped,
                    borderColor: theme.colors.border,
                  },
                ]}
              />

              {previewDelta !== null ? (
                <View
                  style={[
                    styles.previewBox,
                    {
                      backgroundColor: theme.colors.surfaceGrouped,
                      borderRadius: 10,
                      marginTop: 10,
                    },
                  ]}
                >
                  <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
                    差额（实际 − 账面）
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color:
                          previewDelta === 0 ? theme.colors.action : theme.colors.text,
                        fontSize: 16,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {previewDelta === 0
                      ? `${formatCentsToYuan(0, accountCurrency)}（一致）`
                      : maskSensitiveAmount(
                          signedCentsText(previewDelta, accountCurrency),
                          amountsHidden
                        )}
                  </Text>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 4 }}>
                    负差额表示实际余额低于账面（负债账户即欠款更多），保存记录不会自动改动余额。
                  </Text>
                </View>
              ) : null}

              {formError ? (
                <Text style={{ color: theme.colors.expense, fontSize: 12, marginTop: 8 }}>
                  {formError}
                </Text>
              ) : null}
              {feedback ? (
                <Text style={{ color: theme.colors.action, fontSize: 12, marginTop: 8 }}>
                  {feedback}
                </Text>
              ) : null}

              <Button
                label="保存本次对账"
                loading={saving}
                disabled={account.isArchived}
                onPress={() => void handleSave()}
                style={{ marginTop: 12 }}
              />
            </SurfaceCard>

            <ReconciliationRecordsSection
              account={account}
              data={data ?? {
                account,
                history: [],
                latest: null,
                changedSinceLastCheck: [],
                changedCount: 0,
              }}
              amountsHidden={amountsHidden}
              onViewAccountTransactions={() =>
                router.push({
                  pathname: '/search',
                  params: { accountId: account.id, title: `${account.name}流水` },
                })
              }
              onOpenAccountDetail={() =>
                router.push({ pathname: '/account-detail', params: { id: account.id } })
              }
            />
          </>
        )}
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 36, alignItems: 'center' },
  inputRow: {
    minHeight: 50,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '600',
    includeFontPadding: false,
  },
  noteInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    marginTop: 10,
  },
  previewBox: { padding: 10 },
  tabular: { fontVariant: ['tabular-nums'] },
});
