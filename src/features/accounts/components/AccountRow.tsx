/**
 * 约束简报（Workflow B）：
 * - 信息层级：主（账户名 + 右对齐余额 16px/600）、次（账户类型 + 余额状态标签 12px/textMuted）
 * - 负债账户以「待还欠款」+ 正数金额展示，避免负号误解
 * - 全彩品牌图标满幅去壳（40px 无底章）；线框与普通图标保留浅色底章
 * - 长按拖拽排序：dragEnabled 时挂载 260ms 长按 Pan 手势，浮起 / 让位动画由上层驱动
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { hapticMedium } from '../../../shared/haptics/haptics';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { MoneyText } from '../../../shared/ui/MoneyText';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { ACCOUNT_DRAG_ACTIVATE_AFTER_MS } from '../rules/drag-sort-rules';
import { describeAccountBalance, getAccountCategoryMeta } from '../rules';
import type { Account } from '../types';

interface AccountRowProps {
  account: Account;
  onPress: (account: Account) => void;
  showDivider?: boolean;
  /** 组内序号（拖拽定位用） */
  index?: number;
  /** 本组可拖拽账户总数（>1 才允许拖拽） */
  activeSiblingCount?: number;
  /** 是否允许长按拖拽（资产页分组内开启；归档页不传） */
  dragEnabled?: boolean;
  /** 当前正被拖拽的是本行 */
  isDraggingThis?: boolean;
  /** 拖拽行的共享纵向位移动画值（由页面统一驱动） */
  activeDragTranslateY?: Animated.Value;
  /** 非拖拽行的让位位移目标值 */
  shiftOffsetY?: number;
  onDragStart?: (accountId: string, fromIndex: number, absoluteY: number) => void;
  onDragMove?: (translationY: number, absoluteY: number) => void;
  onDragEnd?: () => void;
  /** 行高测量回调（大字号下行高变化时动态修正拖拽步距） */
  onMeasureHeight?: (accountId: string, height: number) => void;
}

export function AccountRow({
  account,
  onPress,
  showDivider = false,
  index = 0,
  activeSiblingCount = 1,
  dragEnabled = false,
  isDraggingThis = false,
  activeDragTranslateY,
  shiftOffsetY = 0,
  onDragStart,
  onDragMove,
  onDragEnd,
  onMeasureHeight,
}: AccountRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const { amountsHidden } = useSecurity();
  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);

  const metaParts = [categoryMeta.label];
  // 净资产 ⊆ 总资产不变式的读侧防御：不计入总资产时一律显示「不计入统计」，
  // 不出现「计入净资产但不计入总资产」的非法态文案
  if (!account.includeInTotalAssets) {
    metaParts.push('不计入统计');
  } else if (!account.includeInNetWorth) {
    metaParts.push('不计入净资产');
  }
  if (!account.isSelectable && !account.isArchived) {
    metaParts.push('不可选');
  }
  if (account.isArchived) {
    metaParts.push('已归档');
  }

  const isFullColorBrand = isFullColorBrandIconName(account.icon);
  const iconBg =
    account.kind === 'liability' ? theme.colors.warningSubtle : theme.colors.actionSubtle;
  const iconColor =
    account.kind === 'liability'
      ? theme.colors.warningTextOnSubtle
      : theme.colors.actionTextOnSubtle;

  const canDragSort = dragEnabled && activeSiblingCount > 1 && !account.isArchived;
  const [shiftY] = useState(() => new Animated.Value(0));
  const [dragScale] = useState(() => new Animated.Value(1));
  const draggingLocalRef = useRef(false);
  const didGestureRef = useRef(false);
  const indexRef = useRef(index);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  useEffect(() => {
    if (isDraggingThis) return;
    if (reducedMotion) {
      dragScale.setValue(1);
      return;
    }
    Animated.spring(dragScale, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 320,
      damping: 26,
    }).start();
  }, [dragScale, isDraggingThis, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      shiftY.setValue(shiftOffsetY);
      return;
    }
    Animated.spring(shiftY, {
      toValue: shiftOffsetY,
      useNativeDriver: true,
      stiffness: 360,
      damping: 32,
      mass: 0.8,
    }).start();
  }, [reducedMotion, shiftOffsetY, shiftY]);

  const dragPan = usePanGesture({
    enabled: canDragSort,
    disableReanimated: true,
    runOnJS: true,
    activateAfterLongPress: ACCOUNT_DRAG_ACTIVATE_AFTER_MS,
    onActivate: (event) => {
      draggingLocalRef.current = true;
      didGestureRef.current = true;
      hapticMedium();
      if (reducedMotion) {
        dragScale.setValue(1);
      } else {
        Animated.spring(dragScale, {
          toValue: 1.02,
          useNativeDriver: true,
          stiffness: 320,
          damping: 26,
        }).start();
      }
      onDragStart?.(account.id, indexRef.current, event.absoluteY);
    },
    onUpdate: (event) => {
      if (!draggingLocalRef.current) {
        return;
      }
      onDragMove?.(event.translationY, event.absoluteY);
    },
    onDeactivate: () => {
      if (!draggingLocalRef.current) {
        return;
      }
      draggingLocalRef.current = false;
      onDragEnd?.();
      setTimeout(() => {
        didGestureRef.current = false;
      }, 100);
    },
    onFinalize: () => {
      if (draggingLocalRef.current) {
        draggingLocalRef.current = false;
        onDragEnd?.();
        setTimeout(() => {
          didGestureRef.current = false;
        }, 100);
      }
    },
  });

  const maskedAmountText = maskSensitiveAmount(balanceInfo.amountText, amountsHidden);

  const rowContent = (
    <View
      style={{ backgroundColor: theme.colors.surfaceRaised }}
      onLayout={(event) => onMeasureHeight?.(account.id, event.nativeEvent.layout.height)}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${account.name}，${balanceInfo.caption} ${maskedAmountText}`}
        accessibilityHint={canDragSort ? '长按可在本组内拖动调整顺序' : undefined}
        onPress={() => {
          if (draggingLocalRef.current || didGestureRef.current) {
            return;
          }
          onPress(account);
        }}
        style={({ pressed }) => [
          styles.row,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: theme.spacing.md,
            opacity: account.isArchived ? 0.72 : 1,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
      <View
        style={[
          styles.iconBadge,
          isFullColorBrand
            ? null
            : {
                backgroundColor: iconBg,
                borderRadius: theme.radius.md,
              },
        ]}
      >
        <AppIcon name={account.icon} size={isFullColorBrand ? 40 : 20} color={iconColor} />
      </View>

      <View style={styles.content}>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.base,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {account.name}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.xs,
          }}
        >
          {metaParts.join(' · ')}
        </Text>
      </View>

      <View style={styles.right}>
        <MoneyText
          text={balanceInfo.amountText}
          amountsHidden={amountsHidden}
          tone={balanceInfo.isDebt ? 'expense' : 'default'}
          fontSize={theme.fontSize.base}
          kind="balance"
          numberOfLines={1}
          style={styles.amount}
        />
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.xs,
            textAlign: 'right',
          }}
        >
          {balanceInfo.caption}
        </Text>
      </View>
      </Pressable>
      {showDivider ? <InsetDivider inset={theme.spacing.lg} /> : null}
    </View>
  );

  if (!dragEnabled) {
    return rowContent;
  }

  return (
    <GestureDetector gesture={dragPan}>
      <Animated.View
        style={[
          isDraggingThis && theme.elevation.floating,
          {
            backgroundColor: isDraggingThis ? theme.colors.surfaceRaised : 'transparent',
            borderRadius: isDraggingThis ? theme.radius.md : 0,
            zIndex: isDraggingThis ? 30 : 1,
            transform: [
              { translateY: isDraggingThis && activeDragTranslateY ? activeDragTranslateY : shiftY },
              { scale: dragScale },
            ],
          },
        ]}
      >
        {rowContent}
        {isDraggingThis ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderColor: theme.colors.action,
                borderWidth: 1,
                borderRadius: theme.radius.md,
              },
            ]}
          />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  row: {
    // 基准最小高度 72；大字号下行高自然延展，拖拽步距按实际测量高度计算
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  content: {
    flex: 1,
    marginRight: 12,
  },
  right: {
    alignItems: 'flex-end',
  },
  amount: {
    fontVariant: ['tabular-nums'],
  },
});