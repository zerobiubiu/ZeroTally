/**
 * 记账自制 4×4 数字计算键盘网格：
 * - 数字键、退格（长按清空）、加减运算符键、左下「再记/清空」次级键与右下唯一实色主按钮「保存」
 * - 金额仍是算式时，保存直接按结果入账，不必先按等号
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticMedium, hapticSelection } from '../../../shared/haptics/haptics';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import type { AmountKey } from '../amount-expression';

export interface RecordKeypadGridProps {
  trailingOp?: string;
  showClearAsSecondary: boolean;
  saving: boolean;
  disabled: boolean;
  includeBottomInset: boolean;
  /** 展开/收起过渡期间关闭键帽 elevation，避免父级缩放图层单独渲染阴影产生灰框 */
  disableElevation?: boolean;
  saveAccessibilityLabel: string;
  onPressKey: (key: AmountKey) => void;
  onLongPressBackspace: () => void;
  onClearAmount: () => void;
  onSave: (continueRecording: boolean) => void;
}

export function RecordKeypadGrid({
  trailingOp,
  showClearAsSecondary,
  saving,
  disabled,
  includeBottomInset,
  disableElevation = false,
  saveAccessibilityLabel,
  onPressKey,
  onLongPressBackspace,
  onClearAmount,
  onSave,
}: RecordKeypadGridProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();

  const handleDigitKey = (key: AmountKey) => {
    hapticSelection();
    onPressKey(key);
  };

  const handlePrimaryAction = () => {
    if (disabled || saving) {
      return;
    }
    hapticSelection();
    onSave(false);
  };

  const handleSecondaryBottomLeft = () => {
    if (saving) {
      return;
    }
    hapticSelection();
    if (showClearAsSecondary) {
      onClearAmount();
    } else if (!disabled) {
      onSave(true);
    }
  };

  const renderDigitKey = (digit: AmountKey, label = digit) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => handleDigitKey(digit)}
      style={({ pressed }) => [
        styles.keyCap,
        !disableElevation && theme.elevation.card,
        {
          backgroundColor: pressed ? theme.colors.chipInactive : theme.colors.surfaceRaised,
          borderRadius: theme.radius.md,
        },
        pressed && !reducedMotion && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.25}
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
    const active = trailingOp === op;
    return (
      <Pressable
        key={op}
        accessibilityRole="button"
        accessibilityLabel={op === '+' ? '加' : '减'}
        onPress={() => handleDigitKey(op)}
        style={({ pressed }) => [
          styles.keyCap,
          !disableElevation && theme.elevation.card,
          {
            backgroundColor: pressed
              ? theme.colors.chipInactive
              : active
                ? theme.colors.actionSubtle
                : theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
          },
          pressed && !reducedMotion && { transform: [{ scale: 0.97 }] },
        ]}
      >
        <Text
          maxFontSizeMultiplier={1.25}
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
        paddingBottom: includeBottomInset
          ? Math.max(insets.bottom, theme.spacing.sm)
          : theme.spacing.sm,
        gap: theme.spacing.sm,
      }}
    >
      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
        {renderDigitKey('1')}
        {renderDigitKey('2')}
        {renderDigitKey('3')}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="退格，长按清空"
          onPress={() => handleDigitKey('backspace')}
          onLongPress={() => {
            hapticMedium();
            onLongPressBackspace();
          }}
          style={({ pressed }) => [
            styles.keyCap,
            !disableElevation && theme.elevation.card,
            {
              backgroundColor: pressed ? theme.colors.chipInactive : theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
            },
            pressed && !reducedMotion && { transform: [{ scale: 0.97 }] },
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
          accessibilityLabel={showClearAsSecondary ? '清空金额' : '保存并再记一笔'}
          accessibilityState={{ disabled: saving || (!showClearAsSecondary && disabled) }}
          disabled={saving || (!showClearAsSecondary && disabled)}
          onPress={handleSecondaryBottomLeft}
          style={({ pressed }) => [
            styles.keyCap,
            !disableElevation && theme.elevation.card,
            {
              backgroundColor: pressed ? theme.colors.chipInactive : theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
              opacity:
                saving || (!showClearAsSecondary && disabled) ? theme.opacity.disabled : 1,
            },
            pressed && !reducedMotion && { transform: [{ scale: 0.97 }] },
          ]}
        >
          <Text
            maxFontSizeMultiplier={1.25}
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {showClearAsSecondary ? '清空' : '再记'}
          </Text>
        </Pressable>

        {renderDigitKey('0')}
        {renderDigitKey('.', '.')}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saveAccessibilityLabel}
          accessibilityState={{ disabled: disabled || saving, busy: saving }}
          disabled={disabled || saving}
          onPress={handlePrimaryAction}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
              opacity: disabled || saving ? theme.opacity.disabled : 1,
            },
            pressed &&
              !disabled &&
              !saving && [
                { opacity: theme.opacity.pressed },
                !reducedMotion && { transform: [{ scale: 0.97 }] },
              ],
          ]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={theme.colors.onAction} />
          ) : (
            <Text
              maxFontSizeMultiplier={1.25}
              style={{
                color: theme.colors.onAction,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              保存
            </Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  keyRow: {
    flexDirection: 'row',
  },
  keyCap: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
