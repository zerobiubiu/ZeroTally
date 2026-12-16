import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/theme-context';
import { AppIcon } from './AppIcon';

export type StatusBadgeTone =
  | 'action'
  | 'expense'
  | 'income'
  | 'transfer'
  | 'warning'
  | 'neutral';

export interface StatusBadgeProps {
  label: string;
  tone?: StatusBadgeTone;
  /** 可选语义图标，与文案形成双通道（不单靠颜色） */
  icon?: string;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

/**
 * 统一语义状态胶囊：内建 AA 对比度配对与图标 + 文字双通道。
 */
export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
  size = 'sm',
  style,
}: StatusBadgeProps): React.JSX.Element {
  const { theme } = useTheme();
  const palette =
    tone === 'action'
      ? { bg: theme.colors.actionSubtle, fg: theme.colors.actionTextOnSubtle }
      : tone === 'expense'
        ? { bg: theme.colors.expenseSubtle, fg: theme.colors.expenseTextOnSubtle }
        : tone === 'income'
          ? { bg: theme.colors.incomeSubtle, fg: theme.colors.incomeTextOnSubtle }
          : tone === 'transfer'
            ? { bg: theme.colors.transferSubtle, fg: theme.colors.transferTextOnSubtle }
            : tone === 'warning'
              ? { bg: theme.colors.warningSubtle, fg: theme.colors.warningTextOnSubtle }
              : { bg: theme.colors.chipInactive, fg: theme.colors.textSecondary };
  const fontSize = size === 'sm' ? theme.fontSize.xs : theme.fontSize.sm;

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: palette.bg,
          borderRadius: theme.radius.full,
          paddingHorizontal: size === 'sm' ? 7 : 10,
          paddingVertical: size === 'sm' ? 2 : 4,
        },
        style,
      ]}
    >
      {icon ? <AppIcon name={icon} size={size === 'sm' ? 12 : 14} color={palette.fg} /> : null}
      <Text
        numberOfLines={1}
        style={{
          color: palette.fg,
          fontSize,
          fontWeight: theme.fontWeight.semibold,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
  },
});
