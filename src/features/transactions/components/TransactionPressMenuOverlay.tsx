/**
 * 约束简报（Workflow B / C）：
 * - 明细行长按绽放的顶层动作胶囊浮层（pointerEvents="none" 全透传，触摸跟踪全程由行上长按 PanGesture 托管，零手势抢占）
 * - 视觉定位：浮于整个界面最上层（zIndex 120 / elevation 28，照 QuickScrubOverlay 先例），按行屏幕坐标就近展开在行上方或下方，绝不被列表卡片 overflow 裁剪
 * - 滑选反馈：手指滑入胶囊即高亮放大（选择震动由交互 Hook 统一触发），松手即刻执行；原点取消死区内松手取消
 */
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import {
  PRESS_MENU_CAPSULE_HEIGHT,
  PRESS_MENU_CAPSULE_WIDTH,
  PRESS_MENU_GAP,
  PRESS_MENU_PADDING_X,
  PRESS_MENU_PADDING_Y,
  rowActionColors,
} from '../row-actions-rules';
import type { TransactionPressMenuState } from './useTransactionListInteractions';

export interface TransactionPressMenuOverlayProps {
  menu: TransactionPressMenuState | null;
}

export function TransactionPressMenuOverlay({
  menu,
}: TransactionPressMenuOverlayProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const [anim] = useState(() => new Animated.Value(0));
  const visible = menu !== null;

  useEffect(() => {
    if (!visible) {
      anim.setValue(0);
      return;
    }
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 380,
      damping: 26,
      mass: 0.72,
    }).start();
  }, [anim, visible]);

  if (!menu) {
    return null;
  }

  const { layout, actions, activeIndex } = menu;
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });

  return (
    <View pointerEvents="none" style={styles.overlayWrap}>
      <Animated.View
        style={[
          styles.card,
          theme.elevation.floating,
          {
            left: layout.left,
            top: layout.top,
            width: layout.width,
            height: layout.height,
            backgroundColor: theme.colors.surfaceOverlay,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.lg,
            opacity,
            transform: [{ scale }],
          },
        ]}
      >
        {actions.map((action, index) => {
          const colors = rowActionColors(action.key, theme.colors);
          const active = index === activeIndex;
          return (
            <View
              key={action.key}
              style={[
                styles.capsule,
                {
                  backgroundColor: colors.bg,
                  borderRadius: theme.radius.md,
                  borderColor: active ? colors.fg : 'transparent',
                  opacity: active ? 1 : 0.78,
                  transform: [{ scale: active ? 1.12 : 1 }],
                },
              ]}
            >
              <AppIcon name={action.icon} size={18} color={colors.fg} />
              <Text
                style={{
                  color: colors.fg,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginTop: 2,
                }}
              >
                {action.label}
              </Text>
            </View>
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayWrap: {
    ...StyleSheet.absoluteFill,
    zIndex: 120,
    elevation: 28,
  },
  card: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: PRESS_MENU_PADDING_X,
    paddingVertical: PRESS_MENU_PADDING_Y,
    gap: PRESS_MENU_GAP,
    borderWidth: StyleSheet.hairlineWidth,
  },
  capsule: {
    width: PRESS_MENU_CAPSULE_WIDTH,
    height: PRESS_MENU_CAPSULE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
});