/**
 * 约束简报（Workflow B / C）：
 * - 固定 60dp 两行 2×2：上行分类标题 15/600 + 右端金额 15/600；下行左端时间槽 12 + 右端动账账户 12，跨行浏览零高度跳动
 * - 左下槽位：退款状态无条件接管（已退/实付、已全额退款、多退），退款流水回指「原支出 X月X日」，其余显示本地记录时间 HH:mm、跨日补记为「补记」
 * - 语义双重编码：颜色 + 正负号前缀（-¥ / +¥）+ 退款显式文字标签；备注不进入行内，仅保留在详情浮窗与无障碍标签
 * - iOS 原生左滑手势复现：静息态操作区完全收在右侧屏外；左滑时所有操作按钮与记录行联动自右向左平推展开，按 iOS 抽屉比例匀速分摊可视宽度，越界带阻尼橡皮筋拉伸并按松手速度弹性回弹；纵向滑动交还 ScrollView
 * - 长按竖向菜单：按住 300ms 在手指按点绽放竖向操作菜单（按 左上>右上>左下>右下 定位），支持不松手滑选及松手停留点选；minDistance 恒 99999 防微抖抢单击（0027 教训）
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture } from 'react-native-gesture-handler';
import { formatTransactionAmount } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import { buildRowActions, rowActionColors, type RowAction } from '../row-actions-rules';
import {
  formatAdjustmentKindLabel,
  formatCompactYuan,
  formatLocalTimeOrBackdate,
} from '../rules';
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
  const isOverRefunded = hasRefund && item.refundedCents > item.amountCents;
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
    ? '账户转账'
    : isRepayment
      ? `还款 · ${item.accountName}`
      : isRefund
        ? `退款 · ${item.categoryName ?? '支出'}`
        : isAdjustment
          ? formatAdjustmentKindLabel(item.adjustmentKind)
          : item.feeOfId
            ? '还款手续费'
            : categoryTitle;

  // 左下槽位：退款状态无条件接管；退款流水回指父支出日期；其余显示本地记录时间或「补记」
  let leftSlot = '';
  let leftSlotTone: 'time' | 'partial' | 'muted' | 'accent' = 'time';
  if (hasRefund) {
    const refunded = maskSensitiveAmount(formatCompactYuan(item.refundedCents), amountsHidden);
    const net = maskSensitiveAmount(
      formatCompactYuan(Math.max(0, item.amountCents - item.refundedCents)),
      amountsHidden
    );
    if (isFullyRefunded) {
      if (isOverRefunded) {
        leftSlot = `已退${refunded} · 多退${maskSensitiveAmount(
          formatCompactYuan(item.refundedCents - item.amountCents),
          amountsHidden
        )}`;
        leftSlotTone = 'accent';
      } else {
        leftSlot = '已全额退款';
        leftSlotTone = 'muted';
      }
    } else {
      leftSlot = `已退${refunded} · 实付${net}`;
      leftSlotTone = 'partial';
    }
  } else if (isRefund) {
    const parentIso = item.refundOfOccurredOn ?? '';
    const month = Number(parentIso.slice(5, 7));
    const day = parentIso.slice(8, 10);
    leftSlot = month > 0 && day ? `原支出 ${month}月${day}日` : '原支出';
    leftSlotTone = 'muted';
  } else {
    leftSlot = formatLocalTimeOrBackdate(item.occurredOn, item.createdAt);
    leftSlotTone = 'time';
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
    amountColor = theme.colors.text;
    badgeBg = theme.colors.actionSubtle;
    badgeIconColor = theme.colors.actionTextOnSubtle;
    iconName = 'cash-outline';
    if (perspectiveAccountId) {
      const isOutgoingFromAsset = item.toAccountId === perspectiveAccountId;
      amountText = formatTransactionAmount(
        isOutgoingFromAsset ? 'expense' : 'income',
        item.amountCents
      );
      amountColor = theme.colors.text;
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
    amountColor = theme.colors.text;
    badgeBg = theme.colors.transferSubtle;
    badgeIconColor = theme.colors.transferTextOnSubtle;
    iconName = 'swap-horizontal-outline';
    if (perspectiveAccountId) {
      const isOutgoing = item.accountId === perspectiveAccountId;
      amountText = formatTransactionAmount(isOutgoing ? 'expense' : 'income', item.amountCents);
    }
  }

  if (isFullyRefunded) {
    // 全额/超额退款：分类徽章降为中性灰底，整行读作「已结清」
    badgeBg = theme.colors.chipInactive;
    badgeIconColor = theme.colors.textMuted;
  }

  // 右栏账户行：转账两端完整账户名（超宽由 middle 省略保留尾号），还款显示资金来源，其余为账户本身
  let accountLine: string;
  if (isTransfer) {
    accountLine = `${item.accountName} → ${item.toAccountName ?? '未知账户'}`;
  } else if (isRepayment) {
    accountLine = item.toAccountName
      ? `${item.toAccountName} → ${item.accountName}`
      : item.accountName;
  } else {
    accountLine = item.accountName;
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
  const accessibilityLabel = [
    title,
    leftSlot,
    displayAmountText,
    accountLine,
    item.note ? `备注 ${item.note}` : null,
  ]
    .filter(Boolean)
    .join('，');

  const leftSlotColor =
    leftSlotTone === 'accent'
      ? theme.colors.action
      : leftSlotTone === 'partial'
        ? theme.colors.text
        : theme.colors.textSecondary;
  const leftSlotWeight =
    leftSlotTone === 'time' ? theme.fontWeight.regular : '500';

  const rowBody = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={handleRowPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: theme.colors.surfaceRaised,
          paddingHorizontal: 14,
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
        <AppIcon name={iconName} size={19} color={badgeIconColor} />
      </View>

      <View style={styles.txBody}>
        <View style={styles.lineTop}>
          <Text
            numberOfLines={1}
            ellipsizeMode="tail"
            style={[
              styles.titleText,
              {
                color: isFullyRefunded ? theme.colors.textSecondary : theme.colors.text,
                fontSize: 15,
                lineHeight: 20,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {title}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.amountText,
              {
                color: isFullyRefunded ? theme.colors.textMuted : amountColor,
                fontSize: 15,
                lineHeight: 20,
                fontWeight: isFullyRefunded ? '500' : theme.fontWeight.semibold,
                textDecorationLine: isFullyRefunded ? 'line-through' : 'none',
              },
            ]}
          >
            {displayAmountText}
          </Text>
        </View>

        <View style={styles.lineBottom}>
          <Text
            numberOfLines={1}
            style={[
              styles.leftSlot,
              {
                color: leftSlotColor,
                fontSize: theme.fontSize.xs,
                lineHeight: 16,
                fontWeight: leftSlotWeight,
                flexShrink: leftSlotTone === 'time' ? 1 : 0,
              },
            ]}
          >
            {leftSlot}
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
            {accountLine}
          </Text>
        </View>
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
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  iconBadge: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  txBody: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 3,
  },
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
  titleText: {
    flexShrink: 1,
  },
  amountText: {
    flexShrink: 0,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  leftSlot: {
    fontVariant: ['tabular-nums'],
  },
  accountText: {
    flexShrink: 1,
    minWidth: 48,
    textAlign: 'right',
  },
});
