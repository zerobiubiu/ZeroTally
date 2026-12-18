/**
 * 约束简报（Workflow B / C）：
 * - 自适应最小 60dp 两行 2×2：上行分类标题 16/600 + 右端金额 16/600；下行左端时间/退款/备注槽 12 + 右端动账账户 12
 * - 支持 iOS 风格左滑手势与长按 300ms 竖向操作菜单（minDistance 恒 99999 防微抖抢单击）
 * - 行内分割改用 InsetDivider 缩进细线，行高随系统大字号自然延展
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture } from 'react-native-gesture-handler';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { useTheme } from '../../../theme/theme-context';
import { useSecurity } from '../../security/security-context';
import { buildRowActions, rowActionColors, type RowAction } from '../row-actions-rules';
import type { TransactionListItem } from '../types';
import { buildTransactionRowPresentation } from './transaction-row-presentation';
import type { TransactionPressMenuControls } from './useTransactionListInteractions';

const ACTION_BUTTON_WIDTH = 72;
const MAX_OVERSCROLL = 44;

interface SwipeActionItem extends RowAction {
  bg: string;
  fg: string;
}

interface TransactionRowProps {
  item: TransactionListItem;
  onPress: (item: TransactionListItem) => void;
  showDivider?: boolean;
  /** 若在单账户详情页展示，可标明相对该账户的转入/转出语义 */
  perspectiveAccountId?: string;
  /** 左滑二级菜单回调（提供任意一项即启用左滑展开） */
  onEdit?: (item: TransactionListItem) => void;
  onCopy?: (item: TransactionListItem) => void;
  onDelete?: (item: TransactionListItem) => void;
  onRefund?: (item: TransactionListItem) => void;
  /** 受控展开状态，保证同列表最多展开一行 */
  isSwipeOpen?: boolean;
  onSwipeOpen?: (id: string) => void;
  onSwipeClose?: (id: string) => void;
  /** 长按滑选菜单控制通道（由交互 Hook 提供；缺省时行仅保留点按与左滑） */
  pressMenuControls?: TransactionPressMenuControls;
  /** 是否在下行左槽展示备注摘要（默认开启，可被设置偏好关闭） */
  showNote?: boolean;
  /** 信用账期逐笔对账时展示真实扣款与退款到账额。 */
  showOriginalAmount?: boolean;
}

export const TransactionRow = React.memo(function TransactionRow({
  item,
  onPress,
  showDivider = false,
  perspectiveAccountId,
  onEdit,
  onCopy,
  onDelete,
  onRefund,
  isSwipeOpen = false,
  onSwipeOpen,
  onSwipeClose,
  pressMenuControls,
  showNote = true,
  showOriginalAmount = false,
}: TransactionRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  const rowActions = useMemo(
    () => buildRowActions(item, { onEdit, onCopy, onDelete, onRefund }),
    [item, onEdit, onCopy, onDelete, onRefund],
  );
  const actions = useMemo<SwipeActionItem[]>(
    () =>
      rowActions.map((action) => ({
        ...action,
        ...rowActionColors(action.key, theme.colors),
      })),
    [rowActions, theme.colors],
  );

  const swipeEnabled = actions.length > 0;
  const totalActionsWidth = actions.length * ACTION_BUTTON_WIDTH;
  const safeActionsWidth = Math.max(1, totalActionsWidth);

  const [translateX] = useState(() => new Animated.Value(0));
  const offsetRef = useRef(0);
  const didSwipeRef = useRef(false);
  const actionsWidthRef = useRef(totalActionsWidth);
  const didLongPressRef = useRef(false);
  const pressActiveRef = useRef(false);

  useEffect(() => {
    actionsWidthRef.current = totalActionsWidth;
  }, [totalActionsWidth]);

  const snapTo = useCallback(
    (target: number, notify = true, velocityPxPerSec = 0) => {
      offsetRef.current = target;
      const clampedVelocity = Math.max(-2.5, Math.min(2.5, velocityPxPerSec / 1000));
      Animated.spring(translateX, {
        toValue: target,
        useNativeDriver: true,
        stiffness: 280,
        damping: 30,
        mass: 0.9,
        velocity: clampedVelocity,
        overshootClamping: false,
      }).start();
      if (!notify) {
        return;
      }
      if (target < 0) {
        onSwipeOpen?.(item.id);
      } else {
        onSwipeClose?.(item.id);
      }
    },
    [item.id, onSwipeClose, onSwipeOpen, translateX],
  );

  useEffect(() => {
    if (!isSwipeOpen && offsetRef.current !== 0) {
      snapTo(0, false);
    }
  }, [isSwipeOpen, snapTo]);

  const panGesture = usePanGesture({
    enabled: swipeEnabled,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: isSwipeOpen ? [-10, 10] : [-10, 9999],
    failOffsetY: [-20, 20],
    onActivate: () => {
      didSwipeRef.current = true;
    },
    onUpdate: (event) => {
      const width = actionsWidthRef.current;
      const raw = offsetRef.current + event.translationX;
      let next: number;
      if (raw >= 0) {
        next = 0;
      } else if (raw < -width) {
        const extra = -width - raw;
        next = -width - Math.min(MAX_OVERSCROLL, extra * 0.28);
      } else {
        next = raw;
      }
      translateX.setValue(next);
    },
    onDeactivate: (event) => {
      const width = actionsWidthRef.current;
      const projected = offsetRef.current + event.translationX + event.velocityX * 0.14;
      const shouldOpen = width > 0 && projected < -width * 0.38;
      snapTo(shouldOpen ? -width : 0, true, event.velocityX);
      setTimeout(() => {
        didSwipeRef.current = false;
      }, 60);
    },
    onFinalize: (event) => {
      if (event.canceled && didSwipeRef.current) {
        snapTo(offsetRef.current, true);
        didSwipeRef.current = false;
      }
    },
  });

  const longPressPanGesture = usePanGesture({
    enabled: swipeEnabled && Boolean(pressMenuControls),
    disableReanimated: true,
    runOnJS: true,
    activateAfterLongPress: 300,
    minDistance: 99999,
    onActivate: (event) => {
      didLongPressRef.current = true;
      pressActiveRef.current = true;
      if (offsetRef.current !== 0) {
        snapTo(0, false);
      }
      pressMenuControls?.open(rowActions, event.absoluteX, event.absoluteY);
    },
    onUpdate: (event) => {
      if (!pressActiveRef.current) {
        return;
      }
      pressMenuControls?.update(event.absoluteX, event.absoluteY);
    },
    onDeactivate: () => {
      if (!pressActiveRef.current) {
        return;
      }
      pressActiveRef.current = false;
      pressMenuControls?.finish(true);
      setTimeout(() => {
        didLongPressRef.current = false;
      }, 80);
    },
    onFinalize: () => {
      if (!pressActiveRef.current) {
        return;
      }
      pressActiveRef.current = false;
      pressMenuControls?.finish(false);
      setTimeout(() => {
        didLongPressRef.current = false;
      }, 80);
    },
  });

  const rowGestures = useCompetingGestures(longPressPanGesture, panGesture);
  const view = buildTransactionRowPresentation(item, theme, amountsHidden, perspectiveAccountId, {
    showNote,
    showOriginalAmount,
  });

  const handleRowPress = () => {
    if (didSwipeRef.current || didLongPressRef.current) {
      return;
    }
    if (isSwipeOpen || offsetRef.current < -4) {
      snapTo(0, true);
      return;
    }
    onPress(item);
  };

  const rowBody = (
    <View style={{ backgroundColor: theme.colors.surfaceRaised }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={view.accessibilityLabel}
        accessibilityHint="点按查看详情，左滑或长按可修改、复制、删除"
        onPress={handleRowPress}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: theme.colors.surfaceRaised,
            paddingHorizontal: 14,
          },
          pressed && !isSwipeOpen && { opacity: theme.opacity.pressed },
        ]}
      >
      <View
        style={[
          styles.iconBadge,
          { backgroundColor: view.badgeBg, borderRadius: theme.radius.full },
        ]}
      >
        <AppIcon name={view.iconName} size={19} color={view.badgeIconColor} />
      </View>

      <View style={styles.txBody}>
        <View style={styles.lineTop}>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[
              styles.titleText,
              {
                color: view.isFullyRefunded ? theme.colors.textSecondary : theme.colors.text,
                fontSize: theme.fontSize.base,
                lineHeight: 22,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {view.title}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.amountText,
              {
                color: view.isFullyRefunded ? theme.colors.textMuted : view.amountColor,
                fontSize: theme.fontSize.base,
                lineHeight: 22,
                fontWeight: view.isFullyRefunded
                  ? theme.fontWeight.regular
                  : theme.fontWeight.semibold,
                textDecorationLine:
                  view.isFullyRefunded && (!item.offsetRefunds || showOriginalAmount) ? 'line-through' : 'none',
              },
            ]}
          >
            {view.displayAmountText}
          </Text>
        </View>

        <View style={styles.lineBottom}>
          <Text
            numberOfLines={1}
            style={[
              styles.leftSlot,
              {
                color: view.leftSlotColor,
                fontSize: theme.fontSize.xs,
                lineHeight: 16,
                fontWeight: view.leftSlotWeight,
                flexShrink: view.leftSlotTone === 'time' ? 1 : 0,
              },
            ]}
          >
            {view.leftSlot}
          </Text>
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            style={[
              styles.accountText,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                lineHeight: 16,
                fontWeight: theme.fontWeight.regular,
              },
            ]}
          >
            {view.accountLine}
          </Text>
        </View>
      </View>
      </Pressable>
      {showDivider ? <InsetDivider inset={14} /> : null}
    </View>
  );

  if (!swipeEnabled) {
    return rowBody;
  }

  const labelOpacity = translateX.interpolate({
    inputRange: [-safeActionsWidth * 0.55, -safeActionsWidth * 0.12, 0],
    outputRange: [1, 0.55, 0],
    extrapolate: 'clamp',
  });

  return (
    <GestureDetector gesture={rowGestures}>
      <View style={styles.swipeContainer}>
        <Animated.View style={{ transform: [{ translateX }] }}>{rowBody}</Animated.View>

        <View
          pointerEvents="box-none"
          style={[styles.actionsViewport, { width: totalActionsWidth + MAX_OVERSCROLL }]}
        >
          {actions.map((action, index) => {
            const travelRatio = (actions.length - index) / actions.length;
            const buttonTranslateX = translateX.interpolate({
              inputRange: [-safeActionsWidth - MAX_OVERSCROLL, -safeActionsWidth, 0],
              outputRange: [-travelRatio * MAX_OVERSCROLL, 0, travelRatio * safeActionsWidth],
              extrapolateRight: 'clamp',
            });

            return (
              <Animated.View
                key={action.key}
                pointerEvents={isSwipeOpen ? 'auto' : 'none'}
                style={[
                  styles.actionSlot,
                  {
                    left: MAX_OVERSCROLL + index * ACTION_BUTTON_WIDTH,
                    zIndex: index + 1,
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
                      width: ACTION_BUTTON_WIDTH + MAX_OVERSCROLL,
                    },
                  ]}
                />

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${action.label} ${view.title}`}
                  onPress={() => {
                    snapTo(0, true);
                    action.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Animated.View style={[styles.actionInner, { opacity: labelOpacity }]}>
                    <AppIcon name={action.icon} size={18} color={action.fg} />
                    <Text
                      style={{
                        color: action.fg,
                        fontSize: theme.fontSize.xs,
                        fontWeight: theme.fontWeight.semibold,
                        marginTop: 3,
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
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  swipeContainer: { position: 'relative', overflow: 'hidden' },
  actionsViewport: { position: 'absolute', right: 0, top: 0, bottom: 0, overflow: 'hidden' },
  actionSlot: { position: 'absolute', top: 0, bottom: 0, width: ACTION_BUTTON_WIDTH },
  actionFillExtend: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  actionBtn: {
    width: ACTION_BUTTON_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionInner: { alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10 },
  iconBadge: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  txBody: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 3 },
  lineTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  lineBottom: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleText: { flexShrink: 1 },
  amountText: { flexShrink: 0, textAlign: 'right', fontVariant: ['tabular-nums'] },
  leftSlot: { fontVariant: ['tabular-nums'] },
  accountText: { flexShrink: 1, minWidth: 48, textAlign: 'right' },
});
