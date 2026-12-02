/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（分类名/转账方向 + 右对齐带符号金额 16px/600）、次（账户、备注与已退/实付状态 12px）、弱（左滑带出的类型感知操作按钮：修改 / 复制 / 删除 / 退款，固定全序按类型过滤）
 * - 语义双重编码：颜色 + 正负号前缀（-¥ / +¥ / 转账）+ 退款显式文字标签
 * - iOS 原生左滑手势复现：静息态操作区完全收在右侧屏外；左滑时所有操作按钮与记录行联动自右向左平推展开，按 iOS 抽屉比例匀速分摊可视宽度，越界带阻尼橡皮筋拉伸并按松手速度弹性回弹；纵向滑动交还 ScrollView
 * - 长按竖向菜单：按住 300ms 在手指按点绽放竖向操作菜单（按 左上>右上>左下>右下 定位），支持不松手滑选及松手停留点选；minDistance 恒 99999 防微抖抢单击（0027 教训）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture } from 'react-native-gesture-handler';
import { formatCentsToYuan, formatTransactionAmount } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { buildRowActions, rowActionColors, type RowAction } from '../row-actions-rules';
import { formatAdjustmentKindLabel } from '../rules';
import type { TransactionListItem } from '../types';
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
}

export function TransactionRow({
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
}: TransactionRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  const isTransfer = item.type === 'transfer';
  const isRefund = item.type === 'refund';
  const isRepayment = item.type === 'repayment';
  const isAdjustment = item.type === 'adjustment';
  const hasRefund = item.type === 'expense' && item.refundedCents > 0;
  const isFullyRefunded = hasRefund && item.refundedCents >= item.amountCents;
  const isExactFullRefund = hasRefund && item.refundedCents === item.amountCents;
  const rowActions = useMemo(
    () => buildRowActions(item, { onEdit, onCopy, onDelete, onRefund }),
    [item, onEdit, onCopy, onDelete, onRefund]
  );
  const actions = useMemo<SwipeActionItem[]>(
    () =>
      rowActions.map((action) => ({
        ...action,
        ...rowActionColors(action.key, theme.colors),
      })),
    [rowActions, theme.colors]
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
    [item.id, onSwipeClose, onSwipeOpen, translateX]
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
    // 未展开时仅允许左滑激活（10px 先于外层切页的 14px），展开时允许右滑收起；纵向容差 20px 与外层翻页协调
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
        // 超过按钮总宽时施加 iOS 阻尼橡皮筋拉伸，松手后弹性回位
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
  });

  // 长按滑选：照 fabRadialPanGesture 配方（0027）：minDistance 必须 99999，禁止设 0，
  // 防长按未满时微抖提前激活拦截单击；不设 activeOffsetX/Y 与 failOffsetY，
  // 300ms 内快速横划/纵划由原生 touchSlop 让位左滑与列表滚动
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
      // RNGH v3 激活瞬间 translation 归零（0033），absoluteX/Y 即手指屏幕坐标（锚点与静置门槛原点）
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

  const categoryTitle = item.categoryParentName
    ? `${item.categoryParentName} · ${item.categoryName ?? ''}`
    : (item.categoryName ?? '未分类');

  const title = isTransfer
    ? `${item.accountName} → ${item.toAccountName ?? '未知账户'}`
    : isRepayment
      ? `还款 · ${item.accountName}`
      : isRefund
        ? `退款 · ${item.categoryName ?? '支出'}`
        : isAdjustment
          ? formatAdjustmentKindLabel(item.adjustmentKind)
          : categoryTitle;

  const subtitleParts: string[] = [];
  if (isTransfer) {
    if (perspectiveAccountId) {
      subtitleParts.push(item.accountId === perspectiveAccountId ? '转出' : '转入');
    } else {
      subtitleParts.push('账户转账');
    }
    if (item.counterparty) {
      subtitleParts.push(`对方 ${item.counterparty}`);
    }
  } else if (isRepayment) {
    if (item.toAccountName) {
      if (perspectiveAccountId && item.toAccountId === perspectiveAccountId) {
        subtitleParts.push('转出还款');
      } else {
        subtitleParts.push(`${item.toAccountName} 转入`);
      }
    } else {
      subtitleParts.push('无账户支出还款');
    }
  } else if (isAdjustment) {
    subtitleParts.push(item.accountName);
    if (item.balanceBeforeCents !== null && item.balanceAfterCents !== null) {
      const beforeText = maskSensitiveAmount(
        formatCentsToYuan(item.balanceBeforeCents),
        amountsHidden
      );
      const afterText = maskSensitiveAmount(
        formatCentsToYuan(item.balanceAfterCents),
        amountsHidden
      );
      subtitleParts.push(`${beforeText} → ${afterText}`);
    }
  } else {
    subtitleParts.push(item.accountName);
  }
  if (item.note) {
    subtitleParts.push(item.note);
  }

  let amountColor = theme.colors.expense;
  let amountText = formatTransactionAmount(item.type, item.amountCents, item.adjustmentDeltaCents);
  let badgeBg = theme.colors.expenseSubtle;
  let badgeIconColor = theme.colors.expenseTextOnSubtle;
  // 分类图标恒线框：存量全彩 brand: 仅在渲染时映射，不改数据
  let iconName = toCategoryLineIcon(item.categoryIcon ?? 'pricetag-outline');

  if (item.type === 'income') {
    amountColor = theme.colors.income;
    badgeBg = theme.colors.incomeSubtle;
    badgeIconColor = theme.colors.incomeTextOnSubtle;
  } else if (isRefund) {
    amountColor = theme.colors.income;
    badgeBg = theme.colors.warningSubtle;
    badgeIconColor = theme.colors.warningTextOnSubtle;
    iconName = 'return-down-back-outline';
  } else if (isRepayment) {
    amountColor = theme.colors.transfer;
    badgeBg = theme.colors.actionSubtle;
    badgeIconColor = theme.colors.actionTextOnSubtle;
    iconName = 'cash-outline';
    if (perspectiveAccountId) {
      const isOutgoingFromAsset = item.toAccountId === perspectiveAccountId;
      amountText = formatTransactionAmount(
        isOutgoingFromAsset ? 'expense' : 'income',
        item.amountCents
      );
      amountColor = isOutgoingFromAsset ? theme.colors.transfer : theme.colors.income;
    }
  } else if (isAdjustment) {
    amountColor =
      (item.adjustmentDeltaCents ?? 0) > 0 ? theme.colors.income : theme.colors.expense;
    badgeBg = theme.colors.transferSubtle;
    badgeIconColor = theme.colors.transferTextOnSubtle;
    iconName =
      item.adjustmentKind === 'interest'
        ? 'trending-up-outline'
        : item.adjustmentKind === 'opening'
          ? 'flag-outline'
          : 'options-outline';
  } else if (isTransfer) {
    amountColor = theme.colors.transfer;
    badgeBg = theme.colors.transferSubtle;
    badgeIconColor = theme.colors.transferTextOnSubtle;
    iconName = 'swap-horizontal-outline';
    if (perspectiveAccountId) {
      const isOutgoing = item.accountId === perspectiveAccountId;
      amountText = formatTransactionAmount(isOutgoing ? 'expense' : 'income', item.amountCents);
    }
  }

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

  const displayAmountText = maskSensitiveAmount(amountText, amountsHidden);
  const displayRefundText = isExactFullRefund
    ? '已全额退款'
    : `已退 ${maskSensitiveAmount(formatCentsToYuan(item.refundedCents), amountsHidden)}`;

  const rowBody = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}，${displayAmountText}${hasRefund ? `，${displayRefundText}` : ''}${item.note ? `，备注 ${item.note}` : ''}`}
      onPress={handleRowPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.colors.surfaceRaised,
          paddingHorizontal: theme.spacing.lg,
          paddingVertical: theme.spacing.md,
          borderBottomColor: theme.colors.border,
          borderBottomWidth: showDivider ? theme.borderWidth.hairline : 0,
        },
        pressed && !isSwipeOpen && { opacity: theme.opacity.pressed },
      ]}
    >
      <View
        style={[
          styles.iconBadge,
          {
            backgroundColor: badgeBg,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <AppIcon name={iconName} size={20} color={badgeIconColor} />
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
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.xs,
          }}
        >
          {subtitleParts.join(' · ')}
        </Text>
      </View>

      <View style={styles.amountCol}>
        <Text
          style={[
            styles.amount,
            {
              color: isFullyRefunded ? theme.colors.textMuted : amountColor,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
              textDecorationLine: isFullyRefunded ? 'line-through' : 'none',
            },
          ]}
        >
          {displayAmountText}
        </Text>
        {hasRefund ? (
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.warningTextOnSubtle,
                fontSize: theme.fontSize.xs,
                marginTop: 2,
              },
            ]}
          >
            {displayRefundText}
          </Text>
        ) : null}
      </View>
    </Pressable>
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
        {/* 记录行本体随手势横向平推 */}
        <Animated.View style={{ transform: [{ translateX }] }}>{rowBody}</Animated.View>

        {/* iOS 风格联动滑出操作区：各按钮初始收在右边缘外，左滑时自右向左等比跟手拉出，超拉时等比延展无裁切缝隙 */}
        <View
          pointerEvents="box-none"
          style={[styles.actionsViewport, { width: totalActionsWidth + MAX_OVERSCROLL }]}
        >
          {actions.map((action, index) => {
            // 按按钮序号计算 iOS 手风琴比例：越靠左按钮行程越长，紧贴记录行右缘滑出
            const travelRatio = (actions.length - index) / actions.length;
            const buttonTranslateX = translateX.interpolate({
              inputRange: [-safeActionsWidth - MAX_OVERSCROLL, -safeActionsWidth, 0],
              outputRange: [
                -travelRatio * MAX_OVERSCROLL,
                0,
                travelRatio * safeActionsWidth,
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
                    left: MAX_OVERSCROLL + index * ACTION_BUTTON_WIDTH,
                    zIndex: index + 1,
                    transform: [{ translateX: buttonTranslateX }],
                  },
                ]}
              >
                {/* 右侧延伸色块在橡皮筋超拉时无缝补齐背景，避免按钮间或右缘出现缝隙 */}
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
                  accessibilityLabel={`${action.label} ${title}`}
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
}

const styles = StyleSheet.create({
  swipeContainer: {
    position: 'relative',
    overflow: 'hidden',
  },
  actionsViewport: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  actionSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: ACTION_BUTTON_WIDTH,
  },
  actionFillExtend: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  actionBtn: {
    width: ACTION_BUTTON_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    minHeight: 62,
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
  amountCol: {
    alignItems: 'flex-end',
  },
  amount: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
