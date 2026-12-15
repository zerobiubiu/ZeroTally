/**
 * 平账弹窗内置 4×4 数字计算键盘（与记一笔/还款键盘视觉与键位完全统一）
 */
import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { hapticMedium } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { SettleAmountKey } from '../rules/settle-keypad-rules';
import { settleBalanceStyles as styles } from './SettleBalanceStyles';

export interface SettleBalanceKeypadProps {
  amountExpr: string;
  trailingOp: string | undefined;
  pendingOp: boolean;
  submitting: boolean;
  primaryDisabled: boolean;
  bottomInset: number;
  onPressKey: (key: SettleAmountKey) => void;
  onClear: () => void;
  onPrimaryPress: () => void;
}

export function SettleBalanceKeypad({
  amountExpr,
  trailingOp,
  pendingOp,
  submitting,
  primaryDisabled,
  bottomInset,
  onPressKey,
  onClear,
  onPrimaryPress,
}: SettleBalanceKeypadProps): React.JSX.Element {
  const { theme } = useTheme();

  const renderDigitKey = (digit: SettleAmountKey, label = digit) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => onPressKey(digit)}
      style={({ pressed }) => [
        styles.keyCap,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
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

  const renderOperatorKey = (op: '+' | '-') => {
    const active = trailingOp === op || (op === '-' && amountExpr === '-');
    return (
      <Pressable
        key={op}
        accessibilityRole="button"
        accessibilityLabel={op === '+' ? '加' : '减'}
        onPress={() => onPressKey(op)}
        style={({ pressed }) => [
          styles.keyCap,
          theme.elevation.card,
          {
            backgroundColor: active ? theme.colors.actionSubtle : theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
          },
          pressed && { opacity: theme.opacity.pressed },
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
      style={[
        styles.keypadDock,
        {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.borderWidth.hairline,
          paddingHorizontal: theme.spacing.sm,
          paddingTop: theme.spacing.sm,
          paddingBottom: Math.max(bottomInset, theme.spacing.sm),
          gap: theme.spacing.sm,
        },
      ]}
    >
      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
        {renderDigitKey('1')}
        {renderDigitKey('2')}
        {renderDigitKey('3')}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="退格，长按清空"
          onPress={() => onPressKey('backspace')}
          onLongPress={() => {
            hapticMedium();
            onClear();
          }}
          style={({ pressed }) => [
            styles.keyCap,
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="backspace-outline" size={22} color={theme.colors.textSecondary} />
        </Pressable>
      </View>

      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
        {renderDigitKey('4')}
        {renderDigitKey('5')}
        {renderDigitKey('6')}
        {renderOperatorKey('-')}
      </View>

      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
        {renderDigitKey('7')}
        {renderDigitKey('8')}
        {renderDigitKey('9')}
        {renderOperatorKey('+')}
      </View>

      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="清空金额"
          disabled={submitting}
          onPress={onClear}
          style={({ pressed }) => [
            styles.keyCap,
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
              opacity: submitting ? theme.opacity.disabled : 1,
            },
            pressed && !submitting && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            清空
          </Text>
        </Pressable>

        {renderDigitKey('0')}
        {renderDigitKey('.', '.')}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pendingOp ? '计算结果' : '确认平账'}
          disabled={primaryDisabled}
          onPress={onPrimaryPress}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
              opacity: primaryDisabled ? theme.opacity.disabled : 1,
            },
            pressed && !primaryDisabled && { opacity: theme.opacity.pressed },
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color={theme.colors.onAction} />
          ) : (
            <Text
              style={{
                color: theme.colors.onAction,
                fontSize: pendingOp ? theme.fontSize.xxl : theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {pendingOp ? '=' : '确认'}
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}
