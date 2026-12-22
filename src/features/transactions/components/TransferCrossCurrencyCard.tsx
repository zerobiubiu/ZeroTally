/**
 * 跨币种转账并排双金额输入卡 + 参考汇率栏（B2-c 独立纯白卡）：
 * - 空值聚焦时光标位于占位字符左侧头部，有值聚焦时光标位于文本右侧末端；
 * - 值点击区与清除按钮保持兄弟 Pressable 结构，避免无障碍焦点吞没。
 */
import React from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  getCurrencyDecimals,
  getCurrencyMeta,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { InputCaret } from './InputCaret';
import type { TransferSlot } from './TransferRoutePanel';

export interface TransferCrossCurrencyCardProps {
  sourceCurrency: CurrencyCode;
  targetCurrency: CurrencyCode;
  activeSlot: TransferSlot;
  amountExpr: string;
  toAmountExpr: string;
  rateHint?: string | null;
  resolvedCrossRate?: number | null;
  onChangeActiveSlot: (slot: TransferSlot) => void;
  onPressRate?: () => void;
  onClearAmounts?: () => void;
}

export function TransferCrossCurrencyCard({
  sourceCurrency,
  targetCurrency,
  activeSlot,
  amountExpr,
  toAmountExpr,
  rateHint = null,
  resolvedCrossRate = null,
  onChangeActiveSlot,
  onPressRate,
  onClearAmounts,
}: TransferCrossCurrencyCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const sourceMeta = getCurrencyMeta(sourceCurrency);
  const targetMeta = getCurrencyMeta(targetCurrency);

  const renderCrossInputBox = (slot: TransferSlot) => {
    const isSource = slot === 'source';
    const isActive = activeSlot === slot;
    const currency = isSource ? sourceCurrency : targetCurrency;
    const meta = isSource ? sourceMeta : targetMeta;
    const expr = isSource ? amountExpr : toAmountExpr;
    const hasValue = expr.length > 0;
    const placeholder = getCurrencyDecimals(currency) === 0 ? '0' : '0.00';
    const accent = isSource ? theme.colors.action : theme.colors.transfer;

    return (
      <View style={styles.currencyCol}>
        <Text
          numberOfLines={1}
          style={{
            color: isActive ? accent : theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            fontWeight: isActive ? theme.fontWeight.semibold : theme.fontWeight.regular,
          }}
        >
          {`${isSource ? '转出' : '转入'} ${currency}`}
        </Text>

        <View
          style={[
            styles.inputBox,
            {
              backgroundColor: isActive
                ? theme.colors.surfaceRaised
                : theme.colors.surfaceGrouped,
              borderColor: isActive ? accent : theme.colors.border,
              borderWidth: isActive ? theme.borderWidth.focus : theme.borderWidth.hairline,
              borderRadius: theme.radius.sm,
              paddingHorizontal: isActive ? 9 : 10,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${isSource ? '转出' : '转入'}金额，${expr || placeholder} ${currency}`}
            accessibilityState={{ selected: isActive }}
            onPress={() => {
              Keyboard.dismiss();
              hapticSelection();
              onChangeActiveSlot(slot);
            }}
            style={({ pressed }) => [
              styles.inputValueWrap,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: hasValue
                  ? isActive
                    ? accent
                    : theme.colors.text
                  : theme.colors.placeholder,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {meta.symbol}
            </Text>
            {!hasValue && isActive ? <InputCaret color={accent} /> : null}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.62}
              style={[
                styles.tabular,
                styles.valueText,
                {
                  color: hasValue
                    ? isActive
                      ? accent
                      : theme.colors.text
                    : theme.colors.placeholder,
                  fontSize: theme.fontSize.base,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {expr || placeholder}
            </Text>
            {hasValue && isActive ? <InputCaret color={accent} /> : null}
          </Pressable>

          {hasValue && onClearAmounts ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空转账金额"
              hitSlop={6}
              onPress={onClearAmounts}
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
    );
  };

  return (
    <SurfaceCard>
      <View style={styles.currencyColumns}>
        {renderCrossInputBox('source')}
        {renderCrossInputBox('target')}
      </View>
      {rateHint ? (
        <>
          <InsetDivider inset={14} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${rateHint}，点按修改转账汇率`}
            onPress={() => {
              Keyboard.dismiss();
              onPressRate?.();
            }}
            style={({ pressed }) => [
              styles.rateRow,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
              参考汇率
            </Text>
            <Text
              numberOfLines={1}
              style={[
                styles.tabular,
                {
                  flexShrink: 1,
                  color: resolvedCrossRate
                    ? theme.colors.action
                    : theme.colors.warningTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {resolvedCrossRate ? `${rateHint} · 改汇率` : `${rateHint} · 去设置`}
            </Text>
          </Pressable>
        </>
      ) : null}
    </SurfaceCard>
  );
}

const styles = StyleSheet.create({
  currencyColumns: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  currencyCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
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
  rateRow: {
    minHeight: 38,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
