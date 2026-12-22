/**
 * 信用还款目标账单卡片（紧凑免滚动布局）：
 * - 单行左图右值收敛账户图标、名称、账期元信息与当前待还总额，并在待还金额下方直接紧邻「还款后」状态；
 * - 跨币种时仅在底部增加 34dp 折算扣款行；有出账日的新建还款下方附紧凑分段模式切换与两行切期条。
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import type { CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../../../shared/ui/SlidingSegmentedControl';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import type { describeAccountBalance } from '../../accounts/rules';
import { formatBillingCycleLabel } from '../../accounts/rules/billing-cycle-rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import type { CreditCycle } from '../service';
import type { RepayMode } from './useRepaymentForm';

const REPAY_MODE_OPTIONS: readonly SlidingSegmentOption<RepayMode>[] = [
  { value: 'full', label: '全额还款' },
  { value: 'cycle', label: '按账期还款' },
  { value: 'advance', label: '提前还款' },
];

export interface RepaymentBillCardProps {
  liabilityAccount: Account | null;
  liabilityName: string;
  liabilityCurrency: CurrencyCode;
  sourceCurrency: CurrencyCode;
  liabilityCurrentBal: ReturnType<typeof describeAccountBalance> | null;
  liabilityProjectedBal: ReturnType<typeof describeAccountBalance> | null;
  willFullyClearDebt: boolean;
  effectivePreviewCents: number;
  isCrossCurrency: boolean;
  hasSourceAccount: boolean;
  rateHint: string | null;
  resolvedCrossRate: number | null;
  sourceDeductionCents: number | null;
  isEditing: boolean;
  hasBillingCycles: boolean;
  repayMode: RepayMode;
  selectedCycle: CreditCycle | null;
  canGoPrevCycle: boolean;
  canGoNextCycle: boolean;
  amountsHidden: boolean;
  onSelectRepayMode: (mode: RepayMode) => void;
  onShiftSelectedCycle: (deltaMonths: number) => void;
  onPressRate: () => void;
}

export function RepaymentBillCard({
  liabilityAccount,
  liabilityName,
  liabilityCurrency,
  sourceCurrency,
  liabilityCurrentBal,
  liabilityProjectedBal,
  willFullyClearDebt,
  effectivePreviewCents,
  isCrossCurrency,
  hasSourceAccount,
  rateHint,
  resolvedCrossRate,
  sourceDeductionCents,
  isEditing,
  hasBillingCycles,
  repayMode,
  selectedCycle,
  canGoPrevCycle,
  canGoNextCycle,
  amountsHidden,
  onSelectRepayMode,
  onShiftSelectedCycle,
  onPressRate,
}: RepaymentBillCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const iconName = liabilityAccount?.icon ?? 'card-outline';
  const isFullColor = isFullColorBrandIconName(iconName);

  const metaParts: string[] = [liabilityCurrency];
  if (liabilityAccount?.statementDay) {
    metaParts.push(`${liabilityAccount.statementDay}日出账`);
  }
  if (liabilityAccount?.repaymentDay) {
    metaParts.push(`${liabilityAccount.repaymentDay}日还款`);
  }

  const showProjected =
    !isEditing && effectivePreviewCents > 0 && liabilityProjectedBal !== null;
  const showCrossCurrencyRow = isCrossCurrency && hasSourceAccount && Boolean(rateHint);

  return (
    <View style={styles.section}>
      <SurfaceCard>
        <View style={styles.headerRow}>
          <View
            style={[
              styles.iconWrap,
              isFullColor
                ? null
                : {
                    backgroundColor: theme.colors.warningSubtle,
                    borderRadius: theme.radius.md,
                  },
            ]}
          >
            <AppIcon
              name={iconName}
              size={isFullColor ? 36 : 19}
              color={theme.colors.warningTextOnSubtle}
            />
          </View>

          <View style={styles.nameCol}>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {liabilityName}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                marginTop: 2,
              }}
            >
              {metaParts.join(' · ')}
            </Text>
          </View>

          {liabilityCurrentBal ? (
            <View style={styles.balanceCol}>
              <View style={styles.debtLine}>
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.caption }}>
                  {liabilityCurrentBal.isDebt ? '待还' : liabilityCurrentBal.caption}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                  style={[
                    styles.tabular,
                    {
                      color: liabilityCurrentBal.isDebt
                        ? theme.colors.expense
                        : theme.colors.text,
                      fontSize: theme.fontSize.lg,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {maskSensitiveAmount(liabilityCurrentBal.amountText, amountsHidden)}
                </Text>
              </View>

              {showProjected && liabilityProjectedBal ? (
                willFullyClearDebt ? (
                  <StatusBadge
                    label="全额还清"
                    tone="income"
                    icon="checkmark-circle"
                    size="sm"
                    style={styles.projectedBadge}
                  />
                ) : (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color: liabilityProjectedBal.isDebt
                          ? theme.colors.expense
                          : theme.colors.textMuted,
                        fontSize: theme.fontSize.caption,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {`还后${liabilityProjectedBal.caption} ${maskSensitiveAmount(
                      liabilityProjectedBal.amountText,
                      amountsHidden
                    )}`}
                  </Text>
                )
              ) : null}
            </View>
          ) : null}
        </View>

        {showCrossCurrencyRow ? (
          <>
            <InsetDivider inset={14} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${rateHint}，点按修改还款汇率`}
              onPress={() => {
                Keyboard.dismiss();
                onPressRate();
              }}
              style={({ pressed }) => [
                styles.rateRow,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                折算扣款
              </Text>
              <View style={styles.rateRight}>
                {sourceDeductionCents !== null && sourceDeductionCents > 0 ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskSensitiveAmount(
                      formatCentsToYuan(sourceDeductionCents, sourceCurrency),
                      amountsHidden
                    )}
                  </Text>
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      flexShrink: 1,
                      color: resolvedCrossRate
                        ? theme.colors.action
                        : theme.colors.warningTextOnSubtle,
                      fontSize: theme.fontSize.caption,
                    },
                  ]}
                >
                  {resolvedCrossRate ? `${rateHint} · 改` : `${rateHint} · 去设置`}
                </Text>
              </View>
            </Pressable>
          </>
        ) : null}
      </SurfaceCard>

      {hasBillingCycles && !isEditing ? (
        <View style={styles.modeGroup}>
          <SlidingSegmentedControl
            options={REPAY_MODE_OPTIONS}
            value={repayMode}
            onChange={onSelectRepayMode}
            height={36}
            fullWidth
            shape="pill"
            trackTone="surfaceRaised"
            textSize="xs"
          />

          {repayMode === 'cycle' && selectedCycle ? (
            <SurfaceCard>
              <View style={styles.cycleBar}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="上一期"
                  accessibilityState={{ disabled: !canGoPrevCycle }}
                  disabled={!canGoPrevCycle}
                  hitSlop={4}
                  onPress={() => onShiftSelectedCycle(-1)}
                  style={({ pressed }) => [
                    styles.cycleNavBtn,
                    !canGoPrevCycle && { opacity: theme.opacity.disabled },
                    pressed && canGoPrevCycle && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="chevron-back" size={16} color={theme.colors.textSecondary} />
                </Pressable>

                <View style={styles.cycleCenter}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.caption,
                    }}
                  >
                    {`${formatBillingCycleLabel(selectedCycle)} · ${selectedCycle.issued ? '已出账' : '未出账'}`}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color:
                          selectedCycle.remainingCents > 0
                            ? theme.colors.expense
                            : theme.colors.text,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {`剩余待还 ${maskSensitiveAmount(
                      formatCentsToYuan(selectedCycle.remainingCents, liabilityCurrency),
                      amountsHidden
                    )}`}
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="下一期"
                  accessibilityState={{ disabled: !canGoNextCycle }}
                  disabled={!canGoNextCycle}
                  hitSlop={4}
                  onPress={() => onShiftSelectedCycle(1)}
                  style={({ pressed }) => [
                    styles.cycleNavBtn,
                    !canGoNextCycle && { opacity: theme.opacity.disabled },
                    pressed && canGoNextCycle && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
                </Pressable>
              </View>
            </SurfaceCard>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameCol: {
    flex: 1,
    minWidth: 0,
  },
  balanceCol: {
    alignItems: 'flex-end',
    maxWidth: '48%',
  },
  debtLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  projectedBadge: {
    alignSelf: 'flex-end',
    marginTop: 2,
  },
  rateRow: {
    minHeight: 34,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rateRight: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  modeGroup: {
    gap: 8,
  },
  cycleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 2,
  },
  cycleNavBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cycleCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    gap: 1,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
