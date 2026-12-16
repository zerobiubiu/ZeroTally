/**
 * 一级分类行右侧左滑操作栏：编辑 / 停用(启用) / 删除
 */
import React from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import {
  categoryManageRowStyles as styles,
  SWIPE_BTN_WIDTH,
  SWIPE_MAX_OVERDRAG,
} from './CategoryManageRowStyles';

export interface SwipeActionDef {
  key: 'edit' | 'toggleArchive' | 'delete';
  label: string;
  icon: string;
  bg: string;
  fg: string;
  onPress: () => void;
}

export interface CategoryRootSwipeActionsProps {
  categoryName: string;
  actions: readonly SwipeActionDef[];
  totalActionsWidth: number;
  swipeX: Animated.Value;
  labelOpacity: Animated.AnimatedInterpolation<number>;
  isSwipeOpen: boolean;
  onActionPress: (action: SwipeActionDef) => void;
}

export function CategoryRootSwipeActions({
  categoryName,
  actions,
  totalActionsWidth,
  swipeX,
  labelOpacity,
  isSwipeOpen,
  onActionPress,
}: CategoryRootSwipeActionsProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.actionsViewport,
        { width: totalActionsWidth + SWIPE_MAX_OVERDRAG },
      ]}
    >
      {actions.map((action, actIdx) => {
        const travelRatio = (actions.length - actIdx) / actions.length;
        const buttonTranslateX = swipeX.interpolate({
          inputRange: [-totalActionsWidth - SWIPE_MAX_OVERDRAG, -totalActionsWidth, 0],
          outputRange: [
            -travelRatio * SWIPE_MAX_OVERDRAG,
            0,
            travelRatio * totalActionsWidth,
          ],
          extrapolateRight: 'clamp',
        });

        return (
          <Animated.View
            key={action.key}
            pointerEvents={isSwipeOpen ? 'auto' : 'none'}
            style={[
              styles.actionSlot,
              {
                left: SWIPE_MAX_OVERDRAG + actIdx * SWIPE_BTN_WIDTH,
                zIndex: actIdx + 1,
                transform: [{ translateX: buttonTranslateX }],
              },
            ]}
          >
            <View
              pointerEvents="none"
              style={[
                styles.actionFillExtend,
                {
                  backgroundColor: action.bg,
                  width: SWIPE_BTN_WIDTH + SWIPE_MAX_OVERDRAG,
                },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${action.label} ${categoryName}`}
              onPress={() => {
                hapticLight();
                onActionPress(action);
              }}
              style={({ pressed }) => [
                styles.actionBtn,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Animated.View style={[styles.actionInner, { opacity: labelOpacity }]}>
                <AppIcon name={action.icon} size={17} color={action.fg} />
                <Text
                  style={{
                    color: action.fg,
                    fontSize: 12,
                    fontWeight: theme.fontWeight.semibold,
                    marginTop: 2,
                  }}
                >
                  {action.label}
                </Text>
              </Animated.View>
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}
