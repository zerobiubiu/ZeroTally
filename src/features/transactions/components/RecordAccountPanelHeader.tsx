/**
 * 账户展开面板紧凑抬头（方案 A）：
 * - 左侧显示「选择账户 · N 个」，右侧为轻量圆形关闭按钮（hitSlop 保障 48dp 热区）
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export interface RecordAccountPanelHeaderProps {
  count: number;
  disabled: boolean;
  onClose: () => void;
}

export function RecordAccountPanelHeader({
  count,
  disabled,
  onClose,
}: RecordAccountPanelHeaderProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.panelHeader,
        { borderBottomColor: theme.colors.divider },
      ]}
    >
      <View style={styles.headerTitleRow}>
        <Text
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          选择账户
        </Text>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
          }}
        >
          {`${count} 个`}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="收起账户面板"
        hitSlop={10}
        disabled={disabled}
        onPress={onClose}
        style={({ pressed }) => [
          styles.closeBtn,
          {
            backgroundColor: theme.colors.chipInactive,
            borderRadius: theme.radius.full,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="close" size={16} color={theme.colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panelHeader: {
    height: 44,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  closeBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
