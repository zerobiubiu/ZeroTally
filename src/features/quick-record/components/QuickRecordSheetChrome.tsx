/**
 * 快捷记账面板头部与悬浮提示胶囊：
 * - QuickRecordSheetHeader：顶部抓手热区 + 三栏对称标题栏（左侧新建「+」/ 居中标题淡入切换 / 右侧同位置「编辑 ⇄ 完成对号」图标过渡动画）
 * - QuickRecordFloatingToast：独立悬浮于面板上方的轻提示/错误反馈胶囊
 */
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { MOTION_DURATION } from '../../../shared/motion/presets';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export interface QuickRecordSheetHeaderProps {
  readyToExpandFull: boolean;
  editingGrid?: boolean;
  busy?: boolean;
  onExpandFull: () => void;
  onToggleEditGrid?: () => void;
  editDisabled: boolean;
  onPressAdd: () => void;
}

export function QuickRecordSheetHeader({
  readyToExpandFull,
  editingGrid = false,
  busy = false,
  onExpandFull,
  onToggleEditGrid,
  editDisabled,
  onPressAdd,
}: QuickRecordSheetHeaderProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [modeAnim] = useState(() => new Animated.Value(editingGrid ? 1 : 0));

  useEffect(() => {
    const target = editingGrid ? 1 : 0;
    if (reducedMotion) {
      Animated.timing(modeAnim, {
        toValue: target,
        duration: MOTION_DURATION.reduced,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(modeAnim, {
      toValue: target,
      duration: 210,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [editingGrid, modeAnim, reducedMotion]);

  const normalOpacity = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const normalScale = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.55],
  });
  const normalRotate = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '-45deg'],
  });
  const doneScale = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 1],
  });
  const doneRotate = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['45deg', '0deg'],
  });
  const addScale = modeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.78],
  });

  const actionDisabled = editingGrid ? busy : editDisabled;

  return (
    <>
      <Pressable
        accessibilityRole={editingGrid ? undefined : 'button'}
        accessibilityLabel={editingGrid ? undefined : '向上滑动展开完整记一笔，向下滑动收起'}
        disabled={editingGrid}
        onPress={onExpandFull}
        style={styles.handleZone}
      >
        <View
          style={[
            styles.handleBar,
            {
              backgroundColor:
                !editingGrid && readyToExpandFull
                  ? theme.colors.action
                  : theme.colors.borderStrong,
              borderRadius: theme.radius.full,
            },
          ]}
        />
        {!editingGrid && readyToExpandFull ? (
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
        {/* 最左侧：新建「+」圆形图标按钮（编辑态淡出并禁用，保留占位确保标题居中） */}
        <Animated.View
          pointerEvents={editingGrid ? 'none' : 'auto'}
          accessibilityElementsHidden={editingGrid}
          importantForAccessibility={editingGrid ? 'no-hide-descendants' : 'auto'}
          style={[
            styles.sideSlot,
            { opacity: normalOpacity },
          ]}
        >
          <Animated.View style={reducedMotion ? undefined : { transform: [{ scale: addScale }] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="新增快捷项"
              accessibilityState={{ disabled: editingGrid }}
              disabled={editingGrid}
              onPress={onPressAdd}
              hitSlop={6}
              style={({ pressed }) => [
                styles.headerIconBtn,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.full,
                },
                pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.94 }] },
              ]}
            >
              <AppIcon name="add" size={20} color={theme.colors.text} />
            </Pressable>
          </Animated.View>
        </Animated.View>

        {/* 中间：居中标题，两态交叉淡入淡出 */}
        <View style={styles.titleCenter} pointerEvents="none">
          <Animated.Text
            accessibilityElementsHidden={editingGrid}
            importantForAccessibility={editingGrid ? 'no' : 'auto'}
            style={[
              styles.titleText,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                opacity: normalOpacity,
              },
            ]}
          >
            快捷记账
          </Animated.Text>
          <Animated.Text
            accessibilityElementsHidden={!editingGrid}
            importantForAccessibility={!editingGrid ? 'no' : 'auto'}
            style={[
              styles.titleText,
              styles.titleAbs,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                opacity: modeAnim,
              },
            ]}
          >
            编辑卡片
          </Animated.Text>
        </View>

        {/* 最右侧：同位置「编辑 ⇄ 完成对号」图标按钮，带底色与双图标缩放旋转过渡 */}
        <View style={styles.sideSlot}>
          {onToggleEditGrid ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editingGrid ? '完成编辑' : '编辑快捷卡片'}
              accessibilityState={{ disabled: actionDisabled }}
              disabled={actionDisabled}
              onPress={onToggleEditGrid}
              hitSlop={6}
              style={({ pressed }) => [
                styles.headerIconBtn,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.full,
                },
                actionDisabled && { opacity: theme.opacity.disabled },
                pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.92 }] },
              ]}
            >
              {/* 编辑态主色圆底覆盖层，纯 opacity 合成 */}
              <Animated.View
                pointerEvents="none"
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: theme.colors.action,
                    borderRadius: theme.radius.full,
                    opacity: modeAnim,
                  },
                ]}
              />

              {/* 常规态：编辑图标 */}
              <Animated.View
                pointerEvents="none"
                style={[styles.iconLayer, { opacity: normalOpacity }]}
              >
                <Animated.View
                  style={
                    reducedMotion
                      ? undefined
                      : { transform: [{ scale: normalScale }, { rotate: normalRotate }] }
                  }
                >
                  <AppIcon name="create-outline" size={18} color={theme.colors.text} />
                </Animated.View>
              </Animated.View>

              {/* 编辑态：完成对号图标 */}
              <Animated.View
                pointerEvents="none"
                style={[styles.iconLayer, { opacity: modeAnim }]}
              >
                <Animated.View
                  style={
                    reducedMotion
                      ? undefined
                      : { transform: [{ scale: doneScale }, { rotate: doneRotate }] }
                  }
                >
                  <AppIcon name="checkmark" size={20} color={theme.colors.onAction} />
                </Animated.View>
              </Animated.View>
            </Pressable>
          ) : null}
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
    minHeight: 48,
  },
  sideSlot: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 28,
  },
  titleText: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  titleAbs: {
    position: 'absolute',
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  iconLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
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
