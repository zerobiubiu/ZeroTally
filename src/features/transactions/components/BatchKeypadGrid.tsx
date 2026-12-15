import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticMedium, hapticSelection } from '../../../shared/haptics/haptics';
import { centsToInputString } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { evaluateAmountExpression, type AmountKey } from '../amount-expression';
import { batchRecordStyles as styles } from './BatchRecordStyles';

interface BatchKeypadGridProps {
  bottomInset: number;
  hasActiveRow: boolean;
  saving: boolean;
  activeExpr: string;
  pendingOp: boolean;
  onPressKey: (key: AmountKey) => void;
  onClearAmount: () => void;
  onEvaluateAmount: (settledExpr: string) => void;
  onDuplicateActiveRow: () => void;
  onNextRow: () => void;
}

/**
 * 批量记账内置 4×4 计算键盘：左下「复制」整行副本，右下「下一笔」落行并继承新增。
 */
export function BatchKeypadGrid({
  bottomInset,
  hasActiveRow,
  saving,
  activeExpr,
  pendingOp,
  onPressKey,
  onClearAmount,
  onEvaluateAmount,
  onDuplicateActiveRow,
  onNextRow,
}: BatchKeypadGridProps): React.JSX.Element {
  const { theme } = useTheme();

  const renderDigitKey = (digit: AmountKey, label = digit) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!hasActiveRow}
      onPress={() => onPressKey(digit)}
      style={({ pressed }) => [
        styles.keyCap,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.md,
          opacity: hasActiveRow ? 1 : theme.opacity.disabled,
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
          theme.elevation.card,
          {
            backgroundColor: active ? theme.colors.actionSubtle : theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
            opacity: hasActiveRow ? 1 : theme.opacity.disabled,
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
      style={{
        paddingHorizontal: theme.spacing.sm,
        paddingTop: theme.spacing.sm,
        paddingBottom: Math.max(bottomInset, theme.spacing.sm),
        gap: theme.spacing.sm,
      }}
    >
      <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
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
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow ? 1 : theme.opacity.disabled,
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
          accessibilityLabel="复制当前行到下一行"
          disabled={!hasActiveRow || saving}
          onPress={onDuplicateActiveRow}
          style={({ pressed }) => [
            styles.keyCap,
            theme.elevation.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow && !saving ? 1 : theme.opacity.disabled,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            复制
          </Text>
        </Pressable>

        {renderDigitKey('0')}
        {renderDigitKey('.', '.')}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pendingOp ? '计算结果' : '下一笔，落行并新增继承行'}
          disabled={!hasActiveRow || saving}
          onPress={() => {
            if (!hasActiveRow) {
              return;
            }
            if (pendingOp) {
              hapticSelection();
              const cents = evaluateAmountExpression(activeExpr);
              if (cents !== null && cents > 0) {
                onEvaluateAmount(centsToInputString(cents));
              }
            } else {
              onNextRow();
            }
          }}
          style={({ pressed }) => [
            styles.keyCap,
            {
              backgroundColor: theme.colors.action,
              borderRadius: theme.radius.md,
              opacity: hasActiveRow && !saving ? 1 : theme.opacity.disabled,
            },
            pressed && hasActiveRow && !saving && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              color: theme.colors.onAction,
              fontSize: pendingOp ? theme.fontSize.xxl : theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {pendingOp ? '=' : '下一笔'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
