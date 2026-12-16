import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  formatCentsPlain,
  parseYuanToCents,
  truncateExcessDecimalsInput,
} from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { describeAccountBalance } from '../../accounts/rules';
import { formatBillingCycleLabel } from '../../accounts/rules/billing-cycle-rules';
import type { Account } from '../../accounts/types';
import { maskSensitiveAmount } from '../../security/rules';
import type { CreditCycle } from '../service';

const REPAY_MODES = [
  { key: 'full', label: '全额还款' },
  { key: 'cycle', label: '按账期还款' },
  { key: 'advance', label: '提前还款' },
] as const;

export interface RepaymentRouteStageProps {
  liabilityAccount: Account | null;
  liabilityName: string;
  selectedSourceAccount: Account | null;
  isDirectRepayment: boolean;
  isEditing: boolean;
  hasBillingCycles: boolean;
  repayMode: 'full' | 'cycle' | 'advance';
  selectedCycle: CreditCycle | null;
  feeInput: string;
  effectivePreviewCents: number;
  amountsHidden: boolean;
  onSelectRepayMode: (mode: 'full' | 'cycle' | 'advance') => void;
  onShiftSelectedCycle: (deltaMonths: number) => void;
  onChangeFeeInput: (value: string) => void;
}

export function RepaymentRouteStage({
  liabilityAccount,
  liabilityName,
  selectedSourceAccount,
  isDirectRepayment,
  isEditing,
  hasBillingCycles,
  repayMode,
  selectedCycle,
  feeInput,
  effectivePreviewCents,
  amountsHidden,
  onSelectRepayMode,
  onShiftSelectedCycle,
  onChangeFeeInput,
}: RepaymentRouteStageProps): React.JSX.Element {
  const { theme } = useTheme();

  const liabilityCurrentBal = liabilityAccount ? describeAccountBalance(liabilityAccount) : null;
  const projectedLiabilityNetCents =
    liabilityAccount && effectivePreviewCents > 0 && !isEditing
      ? liabilityAccount.balanceCents + effectivePreviewCents
      : null;
  const liabilityProjectedBal =
    liabilityAccount && projectedLiabilityNetCents !== null
      ? describeAccountBalance({ ...liabilityAccount, balanceCents: projectedLiabilityNetCents })
      : null;
  const willFullyClearDebt =
    liabilityAccount !== null &&
    liabilityAccount.balanceCents < 0 &&
    projectedLiabilityNetCents === 0;

  const sourceCurrentBal = selectedSourceAccount
    ? describeAccountBalance(selectedSourceAccount)
    : null;
  const feePreviewCents = parseYuanToCents(feeInput.trim()) ?? 0;
  const sourceProjectedBal =
    selectedSourceAccount && effectivePreviewCents > 0 && !isEditing
      ? describeAccountBalance({
          ...selectedSourceAccount,
          balanceCents:
            selectedSourceAccount.balanceCents - effectivePreviewCents - feePreviewCents,
        })
      : null;
  const liabilityIconName = liabilityAccount?.icon ?? 'card-outline';
  const isLiabilityFullColorBrand = isFullColorBrandIconName(liabilityIconName);

  return (
    <>
      {liabilityAccount ? (
        <View style={styles.optionsBlock}>
          {hasBillingCycles && !isEditing ? (
            <View style={styles.modeRow}>
              {REPAY_MODES.map((mode) => {
                const selected = repayMode === mode.key;
                return (
                  <Pressable
                    key={mode.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => onSelectRepayMode(mode.key)}
                    style={({ pressed }) => [
                      styles.modePill,
                      {
                        backgroundColor: selected
                          ? theme.colors.actionSubtle
                          : theme.colors.surfaceRaised,
                        borderColor: selected ? theme.colors.action : theme.colors.border,
                        borderWidth: theme.borderWidth.hairline,
                        borderRadius: theme.radius.full,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      style={{
                        color: selected
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textSecondary,
                        fontSize: theme.fontSize.xs,
                        fontWeight: selected
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                      }}
                    >
                      {mode.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          {hasBillingCycles && !isEditing && repayMode === 'cycle' && selectedCycle ? (
            <View style={styles.cycleRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="上一期"
                hitSlop={8}
                onPress={() => onShiftSelectedCycle(-1)}
                style={({ pressed }) => [
                  styles.cycleNavBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="chevron-back" size={16} color={theme.colors.textSecondary} />
              </Pressable>
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  textAlign: 'center',
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                }}
              >
                {`${formatBillingCycleLabel(selectedCycle)} · ${selectedCycle.issued ? '已出账' : '未出账'} · 剩余待还 ${maskSensitiveAmount(formatCentsPlain(selectedCycle.remainingCents, false), amountsHidden)}`}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="下一期"
                hitSlop={8}
                onPress={() => onShiftSelectedCycle(1)}
                style={({ pressed }) => [
                  styles.cycleNavBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
              </Pressable>
            </View>
          ) : null}

          <View
            style={[
              styles.feeRow,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.border,
                borderWidth: theme.borderWidth.hairline,
                borderRadius: theme.radius.md,
                opacity: isDirectRepayment ? theme.opacity.disabled : 1,
              },
            ]}
          >
            <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.xs }}>
              手续费
            </Text>
            <TextInput
              accessibilityLabel="还款手续费"
              value={isDirectRepayment ? '' : feeInput}
              onChangeText={(text) => onChangeFeeInput(truncateExcessDecimalsInput(text))}
              editable={!isDirectRepayment}
              keyboardType="decimal-pad"
              placeholder={isDirectRepayment ? '无账户还款不可用' : '选填，元'}
              placeholderTextColor={theme.colors.placeholder}
              style={[styles.feeInput, styles.tabular, { color: theme.colors.text }]}
            />
          </View>
        </View>
      ) : null}

      <View style={styles.routeStage}>
        <View style={styles.cardsColumn}>
          <View
            style={[
              styles.routeCard,
              theme.elevation.card,
              {
                backgroundColor: theme.colors.actionSubtle,
                borderColor: theme.colors.action,
                borderWidth: theme.borderWidth.focus,
                paddingHorizontal: 15,
                paddingVertical: 13,
                borderRadius: theme.radius.lg,
              },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.roleWrap}>
                <View style={[styles.roleDot, { backgroundColor: theme.colors.action }]} />
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {isDirectRepayment ? '直接还款' : '付款账户'}
                </Text>
              </View>

              <View
                style={[
                  styles.activePill,
                  { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.full },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: 12,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  下方切换
                </Text>
              </View>
            </View>

            <View style={styles.cardMainRow}>
              <View
                style={[
                  styles.cardIconWrap,
                  !isDirectRepayment &&
                  selectedSourceAccount &&
                  isFullColorBrandIconName(selectedSourceAccount.icon)
                    ? null
                    : {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.md,
                      },
                ]}
              >
                <AppIcon
                  name={
                    isDirectRepayment
                      ? 'cash-outline'
                      : (selectedSourceAccount?.icon ?? 'wallet-outline')
                  }
                  size={
                    !isDirectRepayment &&
                    selectedSourceAccount &&
                    isFullColorBrandIconName(selectedSourceAccount.icon)
                      ? 44
                      : 22
                  }
                  color={theme.colors.action}
                />
              </View>

              <View style={styles.cardNameCol}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.lg,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {isDirectRepayment
                    ? '无账户支出'
                    : (selectedSourceAccount?.name ?? '请选择付款账户')}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.actionTextOnSubtle,
                      fontSize: theme.fontSize.xs,
                      marginTop: 2,
                      opacity: 0.85,
                    },
                  ]}
                >
                  {isDirectRepayment
                    ? '仅减少负债欠款，不扣本地资产'
                    : sourceCurrentBal
                      ? `${sourceCurrentBal.caption} ${maskSensitiveAmount(sourceCurrentBal.amountText, amountsHidden)}`
                      : '在下方横向列表点选账户'}
                </Text>
              </View>
            </View>

            {sourceProjectedBal ? (
              <View
                style={[
                  styles.previewStrip,
                  { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.sm },
                ]}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
                  还款后
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: sourceProjectedBal.isDebt
                        ? theme.colors.expense
                        : theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {sourceProjectedBal.caption}{' '}
                  {maskSensitiveAmount(sourceProjectedBal.amountText, amountsHidden)}
                </Text>
              </View>
            ) : null}
          </View>

          <View
            style={[
              styles.routeCard,
              theme.elevation.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.border,
                borderWidth: theme.borderWidth.hairline,
                paddingHorizontal: 16,
                paddingVertical: 14,
                borderRadius: theme.radius.lg,
              },
            ]}
          >
            <View style={styles.cardHeaderRow}>
              <View style={styles.roleWrap}>
                <View style={[styles.roleDot, { backgroundColor: theme.colors.warning }]} />
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  还款负债
                </Text>
              </View>
            </View>

            <View style={styles.cardMainRow}>
              <View
                style={[
                  styles.cardIconWrap,
                  isLiabilityFullColorBrand
                    ? null
                    : {
                        backgroundColor: theme.colors.warningSubtle,
                        borderRadius: theme.radius.md,
                      },
                ]}
              >
                <AppIcon
                  name={liabilityIconName}
                  size={isLiabilityFullColorBrand ? 44 : 22}
                  color={theme.colors.warningTextOnSubtle}
                />
              </View>

              <View style={styles.cardNameCol}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.text,
                    fontSize: theme.fontSize.lg,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {liabilityName}
                </Text>
                {liabilityCurrentBal ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color: liabilityCurrentBal.isDebt
                          ? theme.colors.expense
                          : theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {liabilityCurrentBal.caption}{' '}
                    {maskSensitiveAmount(liabilityCurrentBal.amountText, amountsHidden)}
                  </Text>
                ) : null}
              </View>
            </View>

            {liabilityProjectedBal ? (
              <View
                style={[
                  styles.previewStrip,
                  {
                    backgroundColor: willFullyClearDebt
                      ? theme.colors.incomeSubtle
                      : theme.colors.surface,
                    borderRadius: theme.radius.sm,
                  },
                ]}
              >
                <Text
                  style={{
                    color: willFullyClearDebt
                      ? theme.colors.incomeTextOnSubtle
                      : theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                  }}
                >
                  还款后
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: willFullyClearDebt
                        ? theme.colors.incomeTextOnSubtle
                        : liabilityProjectedBal.isDebt
                          ? theme.colors.expense
                          : theme.colors.textSecondary,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {willFullyClearDebt
                    ? '全额还清'
                    : `${liabilityProjectedBal.caption} ${maskSensitiveAmount(liabilityProjectedBal.amountText, amountsHidden)}`}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View pointerEvents="none" style={styles.flowAnchor}>
          <View
            style={[
              styles.flowCircle,
              theme.elevation.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderColor: theme.colors.borderStrong,
                borderWidth: theme.borderWidth.hairline,
                borderRadius: theme.radius.full,
              },
            ]}
          >
            <AppIcon name="arrow-down" size={18} color={theme.colors.action} />
          </View>
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  optionsBlock: { paddingHorizontal: 14, paddingTop: 10, gap: 8 },
  modeRow: { flexDirection: 'row', gap: 8 },
  modePill: { flex: 1, height: 32, alignItems: 'center', justifyContent: 'center' },
  cycleRow: { flexDirection: 'row', alignItems: 'center' },
  cycleNavBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  feeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    minHeight: 38,
    gap: 8,
  },
  feeInput: {
    flex: 1,
    minHeight: 36,
    paddingVertical: 4,
    fontSize: 14,
    textAlign: 'right',
    includeFontPadding: false,
  },
  routeStage: { flex: 1, position: 'relative', paddingHorizontal: 14, paddingVertical: 14 },
  cardsColumn: { flex: 1, gap: 14 },
  routeCard: { flex: 1, minHeight: 108, justifyContent: 'space-between' },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roleWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roleDot: { width: 7, height: 7, borderRadius: 999 },
  activePill: { paddingHorizontal: 8, paddingVertical: 2 },
  cardMainRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 6 },
  cardIconWrap: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  cardNameCol: { flex: 1, minWidth: 0 },
  previewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  flowAnchor: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flowCircle: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
});
