/**
 * 快捷记账面板头部与悬浮提示胶囊：
 * - QuickRecordSheetHeader：顶部抓手热区（支持点按展开完整记一笔 + 上拉提示）与标题操作栏（批量记账 / 新增快捷项）
 * - QuickRecordFloatingToast：独立悬浮于面板上方的轻提示/错误反馈胶囊
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export interface QuickRecordSheetHeaderProps {
  readyToExpandFull: boolean;
  onExpandFull: () => void;
  onPressBatchRecord: () => void;
  onPressAdd: () => void;
}

export function QuickRecordSheetHeader({
  readyToExpandFull,
  onExpandFull,
  onPressBatchRecord,
  onPressAdd,
}: QuickRecordSheetHeaderProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="向上滑动展开完整记一笔，向下滑动收起"
        onPress={onExpandFull}
        style={styles.handleZone}
      >
        <View
          style={[
            styles.handleBar,
            {
              backgroundColor: readyToExpandFull
                ? theme.colors.action
                : theme.colors.borderStrong,
              borderRadius: theme.radius.full,
            },
          ]}
        />
        {readyToExpandFull ? (
          <Text
            style={{
              color: theme.colors.action,
              fontSize: 12,
              fontWeight: theme.fontWeight.semibold,
              marginTop: 4,
            }}
          >
            松手展开完整记一笔
          </Text>
        ) : null}
      </Pressable>

      <View
        style={[
          styles.headerRow,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.sm,
            borderBottomColor: theme.colors.border,
            borderBottomWidth: theme.borderWidth.hairline,
          },
        ]}
      >
        <View style={styles.headerTitleGroup}>
          <Text
            style={{
              color: theme.colors.text,
              fontSize: theme.fontSize.lg,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            快捷记账
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="快捷批量记账"
            onPress={onPressBatchRecord}
            hitSlop={6}
            style={({ pressed }) => [
              styles.headerIconBtn,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="layers-outline" size={17} color={theme.colors.text} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="新增快捷项"
            onPress={onPressAdd}
            hitSlop={6}
            style={({ pressed }) => [
              styles.headerIconBtn,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.full,
              },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="add" size={18} color={theme.colors.text} />
          </Pressable>
        </View>
      </View>
    </>
  );
}

export interface QuickRecordFloatingToastProps {
  visible: boolean;
  bottomOffset: number;
  actionError: string | null;
  toastText: string | null;
}

export function QuickRecordFloatingToast({
  visible,
  bottomOffset,
  actionError,
  toastText,
}: QuickRecordFloatingToastProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const message = actionError ?? toastText;
  if (!visible || !message) {
    return null;
  }

  return (
    <View pointerEvents="none" style={[styles.floatingToastWrap, { bottom: bottomOffset }]}>
      <View
        style={[
          styles.floatingToastPill,
          theme.elevation.floating,
          {
            backgroundColor: actionError
              ? theme.colors.expense
              : theme.mode === 'dark'
                ? theme.colors.surfaceOverlay
                : theme.colors.heroBg,
            borderColor:
              !actionError && theme.mode === 'dark' ? theme.colors.borderStrong : 'transparent',
            borderWidth: !actionError && theme.mode === 'dark' ? theme.borderWidth.hairline : 0,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <AppIcon
          name={actionError ? 'alert-circle' : 'checkmark-circle'}
          size={15}
          color={
            actionError
              ? theme.colors.onAction
              : theme.mode === 'dark'
                ? theme.colors.action
                : theme.colors.heroText
          }
        />
        <Text
          numberOfLines={1}
          style={[
            styles.tabular,
            {
              color: actionError
                ? theme.colors.onAction
                : theme.mode === 'dark'
                  ? theme.colors.text
                  : theme.colors.heroText,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: 6,
            },
          ]}
        >
          {message}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  handleZone: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 8,
    minHeight: 28,
  },
  handleBar: {
    width: 40,
    height: 4,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingToastWrap: {
    position: 'absolute',
    left: 24,
    right: 24,
    alignItems: 'center',
    zIndex: 118,
    elevation: 26,
  },
  floatingToastPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    maxWidth: 320,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
