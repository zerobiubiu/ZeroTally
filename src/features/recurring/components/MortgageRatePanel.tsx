import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useDatabase } from '../../../db/database-context';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { shiftMonthKey } from '../../../shared/date/date';
import { hapticLight, hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { createId } from '../../../shared/id/id';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BottomSheet } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { OptionChip } from '../../../shared/ui/OptionChip';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import {
  buildMortgageSchedule,
  MAX_MORTGAGE_RATE_BP,
  normalizeMortgageRateAdjustments,
  resolveMortgageAnnualRateBps,
  resolveMortgageScheduleStartIso,
  summarizeMortgageSchedule,
} from '../mortgage-rules';
import { updateMortgageRateAdjustments } from '../service/mortgage-rate';
import type { MortgageRateAdjustment, RecurringPlan } from '../types';

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** 房贷计划页顶部面板：分段利率新增/删除、当前投影摘要与历史计划版本对照。 */
export function MortgageRatePanel({
  plan,
  todayIso,
  currency = 'CNY',
}: {
  plan: RecurringPlan;
  todayIso: string;
  currency?: CurrencyCode;
}): React.JSX.Element | null {
  const { theme } = useTheme();
  const fmt = (cents: number): string =>
    formatCentsToYuan(cents, normalizeCurrencyCode(currency));
  const { db, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const [editorOpen, setEditorOpen] = useState(false);
  const [monthInput, setMonthInput] = useState(todayIso.slice(0, 7));
  const [rateInput, setRateInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<MortgageRateAdjustment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const adjustments = useMemo(
    () => normalizeMortgageRateAdjustments(plan.mortgage?.rateAdjustments),
    [plan.mortgage?.rateAdjustments]
  );
  const history = plan.mortgage?.planHistory ?? [];

  const summary = useMemo(() => {
    if (!plan.mortgage) return null;
    const schedule = buildMortgageSchedule({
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
      rateAdjustments: adjustments,
    });
    return summarizeMortgageSchedule(schedule);
  }, [adjustments, plan, todayIso]);

  if (!plan.mortgage) return null;
  const currentRateBps = resolveMortgageAnnualRateBps(
    plan.mortgage.annualRateBps,
    adjustments,
    todayIso.slice(0, 7)
  );
  const currentMonthKey = todayIso.slice(0, 7);
  const nextMonthKey = shiftMonthKey(currentMonthKey, 1);

  const openEditor = () => {
    hapticLight();
    setMonthInput(nextMonthKey);
    setRateInput((currentRateBps / 100).toFixed(2));
    setNoteInput('');
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSave = async () => {
    if (saving) return;
    const month = monthInput.trim();
    if (!MONTH_KEY_PATTERN.test(month)) {
      setFormError('生效月份格式应为 YYYY-MM，例如 2027-01');
      return;
    }
    if (adjustments.some((item) => item.effectiveFrom === month)) {
      setFormError(`${month} 已有利率调整，请先删除原调整或改用其他月份`);
      return;
    }
    const rateMatch = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(rateInput.trim());
    if (!rateMatch) {
      setFormError('年利率请输入最多两位小数的百分比，例如 3.85');
      return;
    }
    const annualRateBps = Number(rateMatch[1]) * 100 + Number((rateMatch[2] ?? '').padEnd(2, '0'));
    if (!Number.isInteger(annualRateBps) || annualRateBps > MAX_MORTGAGE_RATE_BP) {
      setFormError('年利率须在 0% ~ 100% 之间');
      return;
    }
    const note = noteInput.trim();
    if (note.length > 40) {
      setFormError('备注不能超过 40 个字符');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const next: MortgageRateAdjustment[] = [
        ...adjustments,
        { id: createId('rate'), effectiveFrom: month, annualRateBps, note },
      ];
      await updateMortgageRateAdjustments(db, plan.id, next, {
        todayIso,
        reason: '调整利率前',
      });
      hapticSuccess();
      setEditorOpen(false);
      notifyChange();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '保存利率调整失败');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      const next = adjustments.filter((item) => item.id !== pendingDelete.id);
      await updateMortgageRateAdjustments(db, plan.id, next, {
        todayIso,
        reason: '删除利率调整前',
      });
      hapticSuccess();
      setPendingDelete(null);
      notifyChange();
    } catch (err) {
      hapticWarning();
      setPendingDelete(null);
      setFormError(err instanceof Error ? err.message : '删除利率调整失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      <SurfaceCard padding="md">
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            <Text
              style={{
                color: theme.colors.text,
                fontSize: 14,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              当前执行年利率 {(currentRateBps / 100).toFixed(2)}% · 每月 {plan.dayOfCycle} 日还款
            </Text>
            <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 3 }}>
              {adjustments.length > 0
                ? `已设置 ${adjustments.length} 条分段利率，按到期月份自动切换`
                : '可添加未来生效的利率调整，分段重算剩余计划'}
            </Text>
          </View>
          <Button label="调整利率" size="sm" variant="secondary" onPress={openEditor} />
        </View>

        {summary ? (
          <View style={[styles.metricsRow, { marginTop: 12 }]}>
            <View style={styles.flex}>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>下一期月供</Text>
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
                {maskSensitiveAmount(fmt(summary.nextPaymentCents), amountsHidden)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>剩余总利息</Text>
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
                {maskSensitiveAmount(fmt(summary.totalInterestCents), amountsHidden)}
              </Text>
            </View>
          </View>
        ) : null}

        {adjustments.length > 0 ? (
          <View style={{ marginTop: 12, gap: 6 }}>
            {adjustments.map((item) => (
              <View
                key={item.id}
                style={[
                  styles.adjustmentRow,
                  { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 9 },
                ]}
              >
                <Text
                  style={[
                    styles.tabular,
                    { color: theme.colors.text, fontSize: 14, flex: 1 },
                  ]}
                >
                  {item.effectiveFrom} 起 · 年利率 {(item.annualRateBps / 100).toFixed(2)}%
                  {item.note ? ` · ${item.note}` : ''}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`删除 ${item.effectiveFrom} 利率调整`}
                  hitSlop={10}
                  onPress={() => {
                    hapticLight();
                    setPendingDelete(item);
                  }}
                  style={styles.deleteBtn}
                >
                  <AppIcon name="trash-outline" size={16} color={theme.colors.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </SurfaceCard>

      {history.length > 0 ? (
        <SurfaceCard padding="md">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${historyOpen ? '收起' : '展开'}历史计划版本对照`}
            accessibilityState={{ expanded: historyOpen }}
            onPress={() => {
              hapticLight();
              setHistoryOpen((prev) => !prev);
            }}
            style={styles.headerRow}
          >
            <Text
              style={{
                color: theme.colors.text,
                fontSize: 14,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              历史计划对照（{history.length}）
            </Text>
            <AppIcon
              name={historyOpen ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={theme.colors.placeholder}
            />
          </Pressable>
          {historyOpen ? (
            <View style={{ marginTop: 10, gap: 8 }}>
              {history.map((version) => (
                <View
                  key={version.id}
                  style={[
                    styles.historyItem,
                    { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 9 },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {version.reason || '计划版本'} · 年利率{' '}
                    {(version.annualRateBps / 100).toFixed(2)}%
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: 12, marginTop: 2, lineHeight: 17 },
                    ]}
                  >
                    记录于 {version.capturedAt.slice(0, 10)} · 剩余{' '}
                    {maskSensitiveAmount(
                      fmt(version.remainingPrincipalCents),
                      amountsHidden
                    )}{' '}
                    / {version.remainingMonths} 期
                    {'\n'}
                    当时下期月供{' '}
                    {maskSensitiveAmount(
                      fmt(version.nextPaymentCents),
                      amountsHidden
                    )}{' '}
                    · 剩余总利息{' '}
                    {maskSensitiveAmount(
                      fmt(version.totalInterestCents),
                      amountsHidden
                    )}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </SurfaceCard>
      ) : null}

      <BottomSheet
        visible={editorOpen}
        onClose={() => {
          if (!saving) setEditorOpen(false);
        }}
        title="调整房贷利率"
        subtitle="生效月份及之后到期的期次按新年利率重算，历史流水不追改"
        expandable={false}
        avoidKeyboard
        scrollable
        includeBottomInset={false}
        footer={
          <View
            style={[
              styles.footer,
              {
                borderTopColor: theme.colors.divider,
                paddingBottom: 14,
              },
            ]}
          >
            <Button
              label="取消"
              variant="secondary"
              onPress={() => setEditorOpen(false)}
              style={styles.flex}
            />
            <Button
              label="保存调整"
              loading={saving}
              onPress={() => void handleSave()}
              style={styles.flex}
            />
          </View>
        }
      >
        <View style={{ padding: 16, gap: 14 }}>
          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>生效月份</Text>
            <TextInput
              accessibilityLabel="利率生效月份"
              value={monthInput}
              onChangeText={(text) => {
                setMonthInput(text);
                setFormError(null);
              }}
              placeholder="例如 2027-01"
              placeholderTextColor={theme.colors.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={7}
              style={[
                styles.input,
                styles.tabular,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.surfaceGrouped,
                  borderColor: theme.colors.border,
                },
              ]}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <OptionChip
                label="本月生效"
                selected={monthInput === currentMonthKey}
                onPress={() => setMonthInput(currentMonthKey)}
              />
              <OptionChip
                label="下月生效"
                selected={monthInput === nextMonthKey}
                onPress={() => setMonthInput(nextMonthKey)}
              />
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
              新年利率（%）
            </Text>
            <TextInput
              accessibilityLabel="新年利率百分比"
              value={rateInput}
              onChangeText={(text) => {
                setRateInput(text);
                setFormError(null);
              }}
              inputMode="decimal"
              keyboardType="decimal-pad"
              placeholder="例如 3.85"
              placeholderTextColor={theme.colors.placeholder}
              style={[
                styles.input,
                styles.tabular,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.surfaceGrouped,
                  borderColor: theme.colors.border,
                },
              ]}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>备注（选填）</Text>
            <TextInput
              accessibilityLabel="利率调整备注"
              value={noteInput}
              onChangeText={(text) => {
                setNoteInput(text);
                setFormError(null);
              }}
              placeholder="例如 年度 LPR 调整"
              placeholderTextColor={theme.colors.placeholder}
              maxLength={40}
              style={[
                styles.input,
                {
                  color: theme.colors.text,
                  backgroundColor: theme.colors.surfaceGrouped,
                  borderColor: theme.colors.border,
                },
              ]}
            />
          </View>

          {formError ? (
            <Text style={{ color: theme.colors.expense, fontSize: 12 }}>{formError}</Text>
          ) : null}
        </View>
      </BottomSheet>

      <ConfirmDialog
        visible={pendingDelete !== null}
        title="删除这条利率调整？"
        message={
          pendingDelete
            ? `将移除 ${pendingDelete.effectiveFrom} 起执行的年利率 ${(pendingDelete.annualRateBps / 100).toFixed(2)}%，并从该月起按之前生效的利率重新推算计划。`
            : ''
        }
        icon="trash-outline"
        tone="destructive"
        confirmLabel="确认删除"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={() => void handleDelete()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  metricsRow: { flexDirection: 'row', gap: 12 },
  adjustmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  deleteBtn: {
    minWidth: 32,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyItem: { padding: 10 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
