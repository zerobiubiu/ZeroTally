/**
 * 约束简报（Workflow B / C）：
 * - 明细行长按在手指按点绽放的竖向操作菜单浮层：
 *   1. 不松手滑选期（pinned=false）：全层 pointerEvents="none" 透传触摸，由行上 PanGesture 实时驱动高亮与选择震动，松手即执行；
 *   2. 停留态（pinned=true，长按未滑动直接松手）：切换 pointerEvents="auto"，菜单保留在原地，支持点选动作或点遮罩/返回键关闭；
 * - 视觉定位：浮于整个界面最上层（zIndex 120 / elevation 28），按容器窗口偏移校准坐标，绝不被列表卡片 overflow 或底栏裁切。
 */
import React, { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import {
  PRESS_MENU_ITEM_HEIGHT,
  PRESS_MENU_PADDING_Y,
  type RowActionKey,
} from '../row-actions-rules';
import type { TransactionPressMenuState } from './useTransactionListInteractions';

export interface TransactionPressMenuOverlayProps {
  menu: TransactionPressMenuState | null;
}

export function TransactionPressMenuOverlay({
  menu,
}: TransactionPressMenuOverlayProps): React.JSX.Element {
  const { theme } = useTheme();
  const [anim] = useState(() => new Animated.Value(0));
  const wrapRef = useRef<ComponentRef<typeof View>>(null);
  const [containerOffset, setContainerOffset] = useState({ x: 0, y: 0 });
  const visible = menu !== null;
  const pinned = Boolean(menu?.pinned);

  const syncContainerOffset = () => {
    wrapRef.current?.measureInWindow((x, y) => {
      if (Number.isFinite(x) && Number.isFinite(y)) {
        setContainerOffset((prev) =>
          Math.abs(prev.x - x) > 0.5 || Math.abs(prev.y - y) > 0.5 ? { x, y } : prev
        );
      }
    });
  };

  useEffect(() => {
    if (!visible) {
      anim.setValue(0);
      return;
    }
    syncContainerOffset();
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 400,
      damping: 28,
      mass: 0.7,
    }).start();
  }, [anim, visible]);

  useEffect(() => {
    if (!pinned || !menu) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      menu.onDismiss();
      return true;
    });
    return () => sub.remove();
  }, [menu, pinned]);

  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const opacity = anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });

  const resolveItemColors = (key: RowActionKey, highlighted: boolean) => {
    if (key === 'delete') {
      return {
        bg: highlighted ? theme.colors.expenseSubtle : 'transparent',
        fg: theme.colors.expense,
      };
    }
    if (key === 'refund') {
      return {
        bg: highlighted ? theme.colors.warningSubtle : 'transparent',
        fg: highlighted ? theme.colors.warningTextOnSubtle : theme.colors.text,
      };
    }
    return {
      bg: highlighted ? theme.colors.actionSurface : 'transparent',
      fg: highlighted ? theme.colors.actionTextOnSubtle : theme.colors.text,
    };
  };

  return (
    <View
      ref={wrapRef}
      pointerEvents={pinned ? 'auto' : 'none'}
      collapsable={false}
      onLayout={syncContainerOffset}
      style={styles.overlayWrap}
    >
      {menu && pinned ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭操作菜单"
          onPress={menu.onDismiss}
          style={StyleSheet.absoluteFill}
        />
      ) : null}

      {menu ? (
        <Animated.View
          style={[
            styles.card,
            theme.elevation.floating,
            {
              left: menu.layout.left - containerOffset.x,
              top: menu.layout.top - containerOffset.y,
              width: menu.layout.width,
              minHeight: menu.layout.height,
              backgroundColor: theme.colors.surfaceOverlay,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.lg,
              opacity,
              transform: [{ scale }],
            },
          ]}
        >
          {menu.actions.map((action, index) => {
            const active = index === menu.activeIndex;
            const showDivider = index < menu.actions.length - 1;
            return (
              <React.Fragment key={action.key}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                  disabled={!pinned}
                  onPress={() => menu.onSelectAction(index)}
                  style={({ pressed }) => {
                    const highlighted = active || (pinned && pressed);
                    const { bg } = resolveItemColors(action.key, highlighted);
                    return [
                      styles.menuRow,
                      {
                        backgroundColor: bg,
                        borderRadius: theme.radius.md,
                      },
                    ];
                  }}
                >
                  {({ pressed }) => {
                    const highlighted = active || (pinned && pressed);
                    const { fg } = resolveItemColors(action.key, highlighted);
                    return (
                      <>
                        <AppIcon name={action.icon} size={18} color={fg} />
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            color: fg,
                            fontSize: theme.fontSize.sm,
                            fontWeight: highlighted
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                          }}
                        >
                          {action.label}
                        </Text>
                      </>
                    );
                  }}
                </Pressable>
                {showDivider ? (
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: theme.colors.divider },
                    ]}
                  />
                ) : null}
              </React.Fragment>
            );
          })}
        </Animated.View>
      ) : null}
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
    paddingVertical: PRESS_MENU_PADDING_Y,
    paddingHorizontal: 6,
    borderWidth: StyleSheet.hairlineWidth,
  },
  menuRow: {
    height: PRESS_MENU_ITEM_HEIGHT,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 10,
  },
});
