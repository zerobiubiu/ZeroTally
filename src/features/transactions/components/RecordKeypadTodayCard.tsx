/**
 * 记一笔键盘右侧「今天」日期按钮：
 * - 收起态 64×60dp 圆角 12dp 卡片，使用主题「今天」底色与 1px 描边
 * - 展开过程中在 RecordKeypad 内原地缩放淡出（p∈[0,0.22] 线性）
 */
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { formatRelativeDateLabel } from '../../../shared/date/date';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export interface RecordKeypadTodayCardProps {
  occurredOn: string;
  onPress: () => void;
}

export function RecordKeypadTodayCard({
  occurredOn,
  onPress,
}: RecordKeypadTodayCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`选择日期，当前 ${formatRelativeDateLabel(occurredOn)}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.dateCard,
        {
          backgroundColor: theme.colors.accountTodayBg,
          borderColor: theme.colors.accountTodayBorder,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <AppIcon name="calendar-outline" size={17} color={theme.colors.action} />
      <Text
        numberOfLines={1}
        style={{
          color: theme.colors.text,
          fontSize: theme.fontSize.xs,
          fontWeight: theme.fontWeight.semibold,
          marginTop: 2,
        }}
      >
        {formatRelativeDateLabel(occurredOn)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dateCard: {
    width: 64,
    height: 60,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
