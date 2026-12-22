/**
 * 信用还款并排双输入卡（免滚动紧凑布局 + 标准光标定位）：
 * - 左栏「本次还款」（flex 1.25）、右栏「手续费」（flex 1，默认「无手续费」），直接复用底部 RecordKeypad 计算键盘；
 * - 标准输入光标语义：字段为空（展示占位/默认文本）且聚焦时，闪烁竖线位于占位文字左侧头部；已有输入内容且聚焦时，竖线位于文本右侧末端；
 * - 辅助提示与算式求值均收敛在固定高度顶部标签行内，输入过程卡片高度零跳变；选择「无账户支出」时仅保留全宽还款输入框，高度不变。
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getCurrencyMeta, type CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { InputCaret } from './InputCaret';
import type { RepaymentActiveInput } from './useRepaymentForm';

export interface RepaymentInputsCardProps {
  isDirectRepayment: boolean;
  hasSourceAccount: boolean;
  activeInput: RepaymentActiveInput;
  liabilityCurrency: CurrencyCode;
  sourceCurrency: CurrencyCode;
  amountExpr: string;
  amountPlaceholder: string;
  emptyAmountHint: string | null;
  pendingOp: boolean;
  evaluatedTypedCents: number | null;
  feeInput: string;
  feePendingOp: boolean;
  evaluatedFeeCents: number | null;
  onFocusInput: (target: RepaymentActiveInput) => void;
  onClearAmount: () => void;
  onClearFee: () => void;
}

export function RepaymentInputsCard({
  isDirectRepayment,
  hasSourceAccount,
  activeInput,
  liabilityCurrency,
  sourceCurrency,
  amountExpr,
  amountPlaceholder,
  emptyAmountHint,
  pendingOp,
  evaluatedTypedCents,
  feeInput,
  feePendingOp,
  evaluatedFeeCents,
  onFocusInput,
  onClearAmount,
  onClearFee,
}: RepaymentInputsCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const showFeeColumn = !isDirectRepayment && hasSourceAccount;
  const liabilityMeta = getCurrencyMeta(liabilityCurrency);
  const sourceMeta = getCurrencyMeta(sourceCurrency);

  const amountFocused = !showFeeColumn || activeInput === 'amount';
  const feeFocused = showFeeColumn && activeInput === 'fee';
  const hasAmount = amountExpr.length > 0;
  const hasFee = feeInput.trim().length > 0;
  const feeNegative = evaluatedFeeCents !== null && evaluatedFeeCents < 0;

  const amountHintText =
    pendingOp && evaluatedTypedCents !== null
      ? `= ${formatCentsToYuan(evaluatedTypedCents, liabilityCurrency)}`
      : !hasAmount && emptyAmountHint
        ? emptyAmountHint.replace('留空默认全额还清', '留空全额').replace('留空保持原金额', '留空原额')
        : !showFeeColumn
          ? '无账户直还 · 无手续费'
          : null;
  const amountHintDanger = pendingOp && evaluatedTypedCents !== null && evaluatedTypedCents <= 0;

  const feeHintText = feeNegative
    ? '不能为负'
    : feePendingOp && evaluatedFeeCents !== null
      ? `= ${formatCentsToYuan(evaluatedFeeCents, sourceCurrency)}`
      : '另计支出';

  const boxStyle = (focused: boolean) => ({
    backgroundColor: focused ? theme.colors.surfaceRaised : theme.colors.surfaceGrouped,
    borderColor: focused ? theme.colors.action : theme.colors.border,
    borderWidth: focused ? theme.borderWidth.focus : theme.borderWidth.hairline,
    borderRadius: theme.radius.sm,
    paddingHorizontal: focused ? 9 : 10,
  });

  return (
    <SurfaceCard padding="md">
      <View style={styles.columns}>
        {/* 左列：本次还款（默认激活；直接还款时占满全宽保持高度恒定） */}
        <View style={showFeeColumn ? styles.amountCol : styles.fullCol}>
          <View style={styles.labelRow}>
            <Text
              numberOfLines={1}
              style={{
                color: amountFocused ? theme.colors.action : theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: amountFocused
                  ? theme.fontWeight.semibold
                  : theme.fontWeight.regular,
              }}
            >
              本次还款
            </Text>
            {amountHintText ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    flexShrink: 1,
                    color: amountHintDanger ? theme.colors.expense : theme.colors.textMuted,
                    fontSize: theme.fontSize.caption,
                  },
                ]}
              >
                {amountHintText}
              </Text>
            ) : null}
          </View>

          <View style={[styles.inputBox, boxStyle(amountFocused)]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`本次还款，${amountExpr || amountPlaceholder} ${liabilityCurrency}，${
                amountFocused ? '当前正在使用下方键盘输入' : '点按切换键盘输入还款金额'
              }`}
              accessibilityState={{ selected: amountFocused }}
              onPress={() => onFocusInput('amount')}
              style={({ pressed }) => [
                styles.inputValueWrap,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: hasAmount
                    ? amountFocused
                      ? theme.colors.action
                      : theme.colors.text
                    : theme.colors.placeholder,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {liabilityMeta.symbol}
              </Text>
              {/* 空值占位态：闪烁竖线置于占位字符左侧头部 */}
              {!hasAmount && amountFocused ? <InputCaret color={theme.colors.action} /> : null}
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.62}
                style={[
                  styles.tabular,
                  styles.valueText,
                  {
                    color: hasAmount
                      ? amountFocused
                        ? theme.colors.action
                        : theme.colors.text
                      : theme.colors.placeholder,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {amountExpr || amountPlaceholder}
              </Text>
              {/* 已有输入态：闪烁竖线置于已输入文本右侧末端 */}
              {hasAmount && amountFocused ? <InputCaret color={theme.colors.action} /> : null}
            </Pressable>

            {hasAmount ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清空还款金额"
                hitSlop={6}
                onPress={onClearAmount}
                style={({ pressed }) => [
                  styles.clearBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* 右列：手续费（默认「无手续费」，点按直接复用底部计算键盘） */}
        {showFeeColumn ? (
          <View style={styles.feeCol}>
            <View style={styles.labelRow}>
              <Text
                numberOfLines={1}
                style={{
                  color: feeFocused ? theme.colors.action : theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  fontWeight: feeFocused
                    ? theme.fontWeight.semibold
                    : theme.fontWeight.regular,
                }}
              >
                手续费
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    flexShrink: 1,
                    color: feeNegative ? theme.colors.expense : theme.colors.textMuted,
                    fontSize: theme.fontSize.caption,
                  },
                ]}
              >
                {feeHintText}
              </Text>
            </View>

            <View style={[styles.inputBox, boxStyle(feeFocused)]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`手续费，${hasFee ? `${feeInput} ${sourceCurrency}` : '无手续费'}，${
                  feeFocused ? '当前正在使用下方键盘输入' : '点按使用下方键盘输入手续费'
                }`}
                accessibilityState={{ selected: feeFocused }}
                onPress={() => onFocusInput('fee')}
                style={({ pressed }) => [
                  styles.inputValueWrap,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                {hasFee ? (
                  <>
                    <Text
                      style={{
                        color: feeNegative
                          ? theme.colors.expense
                          : feeFocused
                            ? theme.colors.action
                            : theme.colors.text,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {sourceMeta.symbol}
                    </Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.62}
                      style={[
                        styles.tabular,
                        styles.valueText,
                        {
                          color: feeNegative
                            ? theme.colors.expense
                            : feeFocused
                              ? theme.colors.action
                              : theme.colors.text,
                          fontSize: theme.fontSize.base,
                          fontWeight: theme.fontWeight.semibold,
                        },
                      ]}
                    >
                      {feeInput}
                    </Text>
                    {feeFocused ? <InputCaret color={theme.colors.action} /> : null}
                  </>
                ) : (
                  <>
                    {/* 空值占位态：闪烁竖线置于「无手续费」左侧头部 */}
                    {feeFocused ? <InputCaret color={theme.colors.action} /> : null}
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        color: theme.colors.placeholder,
                        fontSize: theme.fontSize.sm,
                      }}
                    >
                      无手续费
                    </Text>
                  </>
                )}
              </Pressable>

              {hasFee ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="清除手续费"
                  hitSlop={6}
                  onPress={onClearFee}
                  style={({ pressed }) => [
                    styles.clearBtn,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  columns: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
  },
  fullCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  amountCol: {
    flex: 1.25,
    minWidth: 0,
    gap: 6,
  },
  feeCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 6,
    minHeight: 16,
  },
  inputBox: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  inputValueWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  valueText: {
    flexShrink: 1,
  },
  clearBtn: {
    width: 24,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
