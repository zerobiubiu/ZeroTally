import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticMedium } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { AmountKey } from '../amount-expression';
import { batchRecordStyles as styles } from './BatchRecordStyles';

interface BatchKeypadGridProps {
  bottomInset: number;
  hasActiveRow: boolean;
  saving: boolean;
  activeExpr: string;
  /** 0 位小数币种（如 JPY/KRW）禁用小数点键 */
  allowDecimal: boolean;
  /** 当前表达式含未计算 +/- 时提示会先求值 */
  pendingOp: boolean;
  onPressKey: (key: AmountKey) => void;
  onClearAmount: () => void;
  onDuplicateActiveRow: () => void;
  onNextRow: () => void;
}

/**
 * 批量记账内置 4×4 计算键盘：
 * 干净 tonal 键帽，左下「复制」整行副本，右下「下一笔 / = 下一笔」按算式结果落行并继承新增。
 */
export function BatchKeypadGrid({
  bottomInset,
  hasActiveRow,
  saving,
  activeExpr,
  allowDecimal,
  pendingOp,
  onPressKey,
  onClearAmount,
  onDuplicateActiveRow,
  onNextRow,
}: BatchKeypadGridProps): React.JSX.Element {
  const { theme } = useTheme();

  const renderDigitKey = (digit: AmountKey, label = digit, disabled = false) => {
    const isDisabled = !hasActiveRow || disabled;
    return (
      <Pressable
        key={digit}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: isDisabled }}
        disabled={isDisabled}
        onPress={() => onPressKey(digit)}
        style={({ pressed }) => [
          styles.keyCap,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderColor: theme.colors.border,
            borderWidth: theme.borderWidth.hairline,
            borderRadius: theme.radius.md,
            opacity: isDisabled ? theme.opacity.disabled : 1,
          },
          pressed && !isDisabled && { opacity: theme.opacity.pressed, transform: [{ scale: 0.97 }] },
        ]}
      >
        <Text
          style={[
            styles.tabular,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.xl,
              fontWeight: theme.fontWeight.semibold,
            },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const renderOperatorKey = (op: '+' | '-') => {
    const active = activeExpr.at(-1) === op;
    return (
      <Pressable
        key={op}
        accessibilityRole="button"
        accessibilityLabel={op === '+' ? '加' : '减'}
        disabled={!hasActiveRow}
        onPress={() => onPressKey(op)}
        style={({ pressed }) => [
          styles.keyCap,
          {
            backgroundColor: active ? theme.colors.actionSubtle : theme.colors.chipInactive,
            borderRadius: theme.radius.md,
            opacity: hasActiveRow ? 1 : theme.opacity.disabled,
          },
          pressed && hasActiveRow && { opacity: theme.opacity.pressed, transform: [{ scale: 0.97 }] },
        ]}
      >
        <Text
          style={{
            color: active ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary,
            fontSize: theme.fontSize.xxl,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {op}
        </Text>
      </Pressable>
    );
  };

  return (
    <View
      style={{
        paddingHorizontal: theme.spacing.sm,
        paddingTop: theme.spacing.sm,
        paddingBottom: Math.max(bottomInset, theme.spacing.sm),
        gap: 6,
      }}
    >
      <View style={[styles.keyRow, { gap: 6 }]}>
        {renderDigitKey('1')}
        {renderDigitKey('2')}
        {renderDigitKey('3')}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="退格，长按清空金额"
          disabled={!hasActiveRow}
          onPress={() => onPressKey('backspace')}
          onLongPress={() => {
            if (!hasActiveRow) {
              return;
            }
            hapticMedium();
            onClearAmount();
          }}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.chipInactive,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow ? 1 : theme.opacity.disabled,
            },
            pressed && hasActiveRow && { opacity: theme.opacity.pressed, transform: [{ scale: 0.97 }] },
          ]}
        >
          <AppIcon name="backspace-outline" size={22} color={theme.colors.textSecondary} />
        </Pressable>
      </View>

      <View style={[styles.keyRow, { gap: 6 }]}>
        {renderDigitKey('4')}
        {renderDigitKey('5')}
        {renderDigitKey('6')}
        {renderOperatorKey('-')}
      </View>

      <View style={[styles.keyRow, { gap: 6 }]}>
        {renderDigitKey('7')}
        {renderDigitKey('8')}
        {renderDigitKey('9')}
        {renderOperatorKey('+')}
      </View>

      <View style={[styles.keyRow, { gap: 6 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="复制当前行到下一行"
          disabled={!hasActiveRow || saving}
          onPress={onDuplicateActiveRow}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.chipInactive,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow && !saving ? 1 : theme.opacity.disabled,
            },
            pressed &&
              hasActiveRow &&
              !saving && { opacity: theme.opacity.pressed, transform: [{ scale: 0.97 }] },
          ]}
        >
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            复制
          </Text>
        </Pressable>

        {renderDigitKey('0')}
        {renderDigitKey('.', '.', !allowDecimal)}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pendingOp ? '计算并进入下一笔' : '下一笔，按算式结果落行并新增继承行'}
          disabled={!hasActiveRow || saving}
          onPress={() => {
            if (!hasActiveRow) {
              return;
            }
            onNextRow();
          }}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow && !saving ? 1 : theme.opacity.disabled,
            },
            pressed &&
              hasActiveRow &&
              !saving && { opacity: theme.opacity.pressed, transform: [{ scale: 0.97 }] },
          ]}
        >
          <Text
            style={{
              color: theme.colors.onAction,
              fontSize: pendingOp ? theme.fontSize.sm : theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {pendingOp ? '= 下一笔' : '下一笔'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
