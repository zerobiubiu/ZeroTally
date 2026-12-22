/**
 * 货币与汇率设置页：
 * - 选择账本基准货币（切换时原子换算历史汇率快照与预算金额）；
 * - 查看/刷新自动汇率，按币种手动覆盖或恢复自动；
 * - 所有交易仍按原币记账并保存交易时汇率快照，切换基准只影响折算与统计展示。
 */
import { Stack } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  ExchangeRateSheet,
  clearManualExchangeRate,
  setBaseCurrency,
  setManualExchangeRate,
  useCurrency,
} from '../src/features/currency';
import {
  SUPPORTED_CURRENCIES,
  formatExchangeRate,
  getCurrencyMeta,
  type CurrencyCode,
} from '../src/shared/currency/currency';
import {
  hapticLight,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useToast } from '../src/shared/ui/ToastProvider';
import { useTheme } from '../src/theme/theme-context';

function formatUpdatedAt(iso: string | null): string {
  if (!iso) return '尚未同步';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export default function CurrencySettingsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, notifyChange } = useDatabase();
  const { showToast } = useToast();
  const {
    ready,
    baseCurrency,
    effectiveRates,
    manualCurrencies,
    refreshing,
    refreshRates,
    lastUpdatedAt,
  } = useCurrency();

  const [pendingBase, setPendingBase] = useState<CurrencyCode | null>(null);
  const [switchingBase, setSwitchingBase] = useState(false);
  const [rateTarget, setRateTarget] = useState<CurrencyCode | null>(null);
  const [clearingCode, setClearingCode] = useState<CurrencyCode | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const otherCurrencies = useMemo(
    () => SUPPORTED_CURRENCIES.filter((meta) => meta.code !== baseCurrency),
    [baseCurrency]
  );

  const handleRefresh = async () => {
    if (refreshing) return;
    hapticLight();
    setActionError(null);
    const result = await refreshRates(true);
    if (result.error) {
      hapticWarning();
      setActionError(result.error);
      showToast({ message: result.error, tone: 'warning' });
      return;
    }
    hapticSuccess();
    notifyChange();
    showToast({ message: '汇率已刷新', tone: 'success' });
  };

  const handleConfirmBaseChange = async () => {
    if (!pendingBase || switchingBase) return;
    setSwitchingBase(true);
    setActionError(null);
    try {
      await setBaseCurrency(db, pendingBase);
      hapticSuccess();
      notifyChange();
      showToast({ message: `基准货币已切换为 ${pendingBase}`, tone: 'success' });
      setPendingBase(null);
    } catch (err) {
      hapticWarning();
      const message = err instanceof Error ? err.message : '切换基准货币失败';
      setActionError(message);
      showToast({ message, tone: 'warning' });
      setPendingBase(null);
    } finally {
      setSwitchingBase(false);
    }
  };

  const handleSaveRate = async (rate: number) => {
    if (!rateTarget) return;
    await setManualExchangeRate(db, rateTarget, rate);
    hapticSuccess();
    notifyChange();
    showToast({ message: `已保存 1 ${rateTarget} = ${formatExchangeRate(rate)} ${baseCurrency}`, tone: 'success' });
    setRateTarget(null);
  };

  const handleClearManual = async (code: CurrencyCode) => {
    if (clearingCode) return;
    setClearingCode(code);
    setActionError(null);
    try {
      await clearManualExchangeRate(db, code);
      hapticSuccess();
      notifyChange();
      showToast({ message: `${code} 已恢复自动汇率`, tone: 'success' });
    } catch (err) {
      hapticWarning();
      const message = err instanceof Error ? err.message : '恢复自动汇率失败';
      setActionError(message);
      showToast({ message, tone: 'warning' });
    } finally {
      setClearingCode(null);
    }
  };

  const pendingBaseMeta = pendingBase ? getCurrencyMeta(pendingBase) : null;
  const rateTargetMeta = rateTarget ? getCurrencyMeta(rateTarget) : null;
  const rateTargetPerBase = rateTarget ? effectiveRates[rateTarget] : undefined;
  const rateTargetToBase =
    typeof rateTargetPerBase === 'number' && rateTargetPerBase > 0
      ? 1 / rateTargetPerBase
      : null;

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '货币与汇率' }} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: 16,
          paddingBottom: Math.max(insets.bottom, 16) + 24,
          gap: 14,
        }}
      >
        {!ready ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.action} />
          </View>
        ) : (
          <>
            <SurfaceCard padding="lg" style={{ gap: theme.spacing.sm }}>
              <View style={styles.baseRow}>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                    当前基准货币
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.xxl,
                      fontWeight: theme.fontWeight.semibold,
                      marginTop: 2,
                    }}
                  >
                    {getCurrencyMeta(baseCurrency).name}（{baseCurrency}）
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="刷新实时汇率"
                  disabled={refreshing}
                  onPress={() => void handleRefresh()}
                  style={({ pressed }) => [
                    styles.refreshBtn,
                    {
                      backgroundColor: theme.colors.actionSurface,
                      borderRadius: theme.radius.sm,
                      opacity: refreshing ? theme.opacity.disabled : 1,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.action,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {refreshing ? '刷新中…' : '刷新汇率'}
                  </Text>
                </Pressable>
              </View>
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                最近更新：{formatUpdatedAt(lastUpdatedAt)} · 自动汇率约每 10 分钟按需刷新，离线时沿用缓存或手动值
              </Text>
              <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
                每个账户可设置自己的结算货币；交易按原币记账并保存交易时汇率快照，折算为基准币用于统计、预算与总资产。单笔交易可在记一笔或交易详情中手动修改汇率。
              </Text>
            </SurfaceCard>

            {actionError ? (
              <Text style={{ color: theme.colors.expense, fontSize: theme.fontSize.xs }}>
                {actionError}
              </Text>
            ) : null}

            <View>
              <SectionHeader title="账本基准货币" />
              <SurfaceCard padding="lg" style={{ gap: theme.spacing.sm }}>
                <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
                  切换基准货币会按当前汇率把历史交易的基准币折算额和各月预算换算为新基准；账户原币余额与交易原币金额保持不变。
                </Text>
                <View style={styles.currencyGrid}>
                  {SUPPORTED_CURRENCIES.map((meta) => {
                    const selected = meta.code === baseCurrency;
                    return (
                      <Pressable
                        key={meta.code}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (selected || switchingBase) return;
                          hapticLight();
                          setPendingBase(meta.code);
                        }}
                        style={({ pressed }) => [
                          styles.currencyChip,
                          {
                            backgroundColor: selected
                              ? theme.colors.actionSubtle
                              : theme.colors.surfaceGrouped,
                            borderColor: selected ? theme.colors.action : theme.colors.border,
                            borderRadius: theme.radius.sm,
                          },
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <Text
                          style={{
                            color: selected
                              ? theme.colors.actionTextOnSubtle
                              : theme.colors.text,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                          }}
                        >
                          {meta.code}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            color: selected
                              ? theme.colors.actionTextOnSubtle
                              : theme.colors.textMuted,
                            fontSize: 11,
                            marginTop: 2,
                          }}
                        >
                          {meta.name} {meta.symbol}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </SurfaceCard>
            </View>

            <View>
              <SectionHeader title="汇率表（1 外币 = 基准币）" />
              <SurfaceCard>
                {otherCurrencies.map((meta, idx) => {
                  const perBase = effectiveRates[meta.code];
                  const toBase =
                    typeof perBase === 'number' && perBase > 0 ? 1 / perBase : null;
                  const isManual = manualCurrencies.includes(meta.code);
                  const clearing = clearingCode === meta.code;
                  return (
                    <View
                      key={meta.code}
                      style={[
                        styles.rateRow,
                        idx < otherCurrencies.length - 1 && {
                          borderBottomWidth: theme.borderWidth.hairline,
                          borderBottomColor: theme.colors.divider,
                        },
                      ]}
                    >
                      <View style={styles.flex}>
                        <Text
                          style={{
                            color: theme.colors.text,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                          }}
                        >
                          {meta.name} · {meta.code}
                        </Text>
                        <Text
                          style={{
                            color: theme.colors.textMuted,
                            fontSize: theme.fontSize.xs,
                            marginTop: 2,
                          }}
                        >
                          {toBase !== null
                            ? `1 ${meta.code} = ${formatExchangeRate(toBase)} ${baseCurrency}`
                            : '暂无汇率'}{' '}
                          · {isManual ? '手动覆盖' : '自动汇率'}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`修改 ${meta.code} 汇率`}
                        onPress={() => {
                          hapticLight();
                          setRateTarget(meta.code);
                        }}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.rateAction,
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
                          改汇率
                        </Text>
                      </Pressable>
                      {isManual ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`恢复 ${meta.code} 自动汇率`}
                          disabled={clearing}
                          onPress={() => void handleClearManual(meta.code)}
                          hitSlop={6}
                          style={({ pressed }) => [
                            styles.rateAction,
                            pressed && { opacity: theme.opacity.pressed },
                          ]}
                        >
                          <Text
                            style={{
                              color: clearing ? theme.colors.textMuted : theme.colors.textSecondary,
                              fontSize: theme.fontSize.xs,
                            }}
                          >
                            {clearing ? '恢复中…' : '恢复自动'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </SurfaceCard>
            </View>
          </>
        )}
      </ScrollView>

      <ConfirmDialog
        visible={pendingBase !== null}
        title="切换基准货币？"
        message={
          pendingBaseMeta
            ? `将把账本基准货币从 ${baseCurrency} 切换为 ${pendingBase}（${pendingBaseMeta.name}）。
汇率表、历史交易的基准币折算额与月度预算会按当前汇率原子换算；账户原币余额与交易原币金额不会改变。`
            : ''
        }
        confirmLabel="切换基准货币"
        loading={switchingBase}
        onCancel={() => {
          if (!switchingBase) setPendingBase(null);
        }}
        onConfirm={() => void handleConfirmBaseChange()}
      />

      <ExchangeRateSheet
        visible={rateTarget !== null}
        fromCurrency={rateTarget ?? baseCurrency}
        toCurrency={baseCurrency}
        initialRate={rateTargetToBase ?? 1}
        title={rateTargetMeta ? `修改 ${rateTargetMeta.name}（${rateTargetMeta.code}）汇率` : '修改汇率'}
        description={
          rateTarget && rateTargetMeta
            ? `1 ${rateTargetMeta.name}（${rateTarget}）兑换多少 ${getCurrencyMeta(baseCurrency).name}（${baseCurrency}）`
            : undefined
        }
        onClose={() => setRateTarget(null)}
        onSave={handleSaveRate}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { paddingVertical: 48, alignItems: 'center' },
  baseRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  refreshBtn: { paddingHorizontal: 12, paddingVertical: 8 },
  currencyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  currencyChip: {
    width: '31%',
    minHeight: 52,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    justifyContent: 'center',
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rateAction: { paddingHorizontal: 4, paddingVertical: 4 },
});
