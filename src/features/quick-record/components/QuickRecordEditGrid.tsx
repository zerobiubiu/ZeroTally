/**
 * 快捷记账原地编辑网格（参照 iOS 桌面编辑模式与 Apple HIG 直接操纵原则）：
 * - 尺寸、间距与分页边界与 QuickRecordGridPager 完全一致，原地切换零跳动
 * - 所有卡片按索引错落进行轻柔旋转 + 细微 XY 呼吸微颤（减弱动态效果下改为静态描边）
 * - 按下卡片主体立即停止抖动、弹性浮起放大、阴影抬升并触发清脆抓起触感；无需先拖动
 * - 拖动时其余卡片平滑让位，停靠左右边缘 480ms 自动翻页（浮层卡独立于轨道始终跟手）
 * - 松手平滑吸附落座并原子落库；拖动时隐藏红杠角标，落座后恢复
 * - 每张卡片右上角挂红色圆形白色横线减号按钮，点按经确认弹窗删除
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, Pressable as GesturePressable } from 'react-native-gesture-handler';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import {
  DELETE_BADGE_OFFSET,
  DELETE_BADGE_SIZE,
  ITEMS_PER_PAGE,
  QUICK_TILE_HEIGHT,
  previewQuickGridIndex,
  quickGridLayout,
  quickGridPosition,
} from '../grid-rules';
import type { QuickRecordButtonItem } from '../types';
import { QuickRecordTileFace } from './QuickRecordTile';
import { useQuickGridDrag } from './useQuickGridDrag';

export interface QuickRecordEditGridProps {
  items: readonly QuickRecordButtonItem[];
  windowWidth: number;
  pageIndex: number;
  pagerTranslateX: Animated.Value;
  busy: boolean;
  onSpringToPage: (targetPage: number, velocityPxPerSec?: number) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onRequestDelete: (item: QuickRecordButtonItem) => void;
}

interface JiggleTileProps {
  item: QuickRecordButtonItem;
  index: number;
  cardWidth: number;
  targetX: number;
  targetY: number;
  isLiftedThis: boolean;
  reducedMotion: boolean;
  busy: boolean;
  totalCount: number;
  signedAmount: string;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onRequestDelete: (item: QuickRecordButtonItem) => void;
}

/** 确定的错落微颤参数（旋转幅度、微幅平移、周期与延迟），营造类似 iOS 桌面的呼吸错落感 */
function jiggleProfile(index: number) {
  const seed = (index * 37 + 13) % 11;
  return {
    sign: index % 2 === 0 ? 1 : -1,
    angleDeg: 1.2 + (seed % 4) * 0.14,
    driftX: ((seed % 3) - 1) * 0.45,
    driftY: 0.45 + (seed % 2) * 0.25,
    halfDuration: 112 + (seed % 5) * 8,
    delayMs: (index * 47) % 160,
  };
}

/** 单张抖动卡片（外层负责槽位让位位移，中层负责旋转，内层负责细微平移，避免 Fabric 混排错位） */
function EditGridSlotTile({
  item,
  index,
  cardWidth,
  targetX,
  targetY,
  isLiftedThis,
  reducedMotion,
  busy,
  totalCount,
  signedAmount,
  onMoveItem,
  onRequestDelete,
}: JiggleTileProps): React.JSX.Element {
  const { theme } = useTheme();
  const [translateX] = useState(() => new Animated.Value(targetX));
  const [translateY] = useState(() => new Animated.Value(targetY));
  const [jiggle] = useState(() => new Animated.Value(0));
  const mountedRef = useRef(false);
  const wasLiftedRef = useRef(false);

  const profile = useMemo(() => jiggleProfile(index), [index]);

  useEffect(() => {
    const justSettled = wasLiftedRef.current && !isLiftedThis;
    wasLiftedRef.current = isLiftedThis;
    // 刚从浮层落座交回的卡片直接贴合目标槽位，避免从原位置二次飞入闪烁
    if (!mountedRef.current || reducedMotion || justSettled) {
      mountedRef.current = true;
      translateX.setValue(targetX);
      translateY.setValue(targetY);
      return;
    }
    Animated.parallel([
      Animated.spring(translateX, {
        toValue: targetX,
        useNativeDriver: true,
        stiffness: 360,
        damping: 30,
        mass: 0.8,
      }),
      Animated.spring(translateY, {
        toValue: targetY,
        useNativeDriver: true,
        stiffness: 360,
        damping: 30,
        mass: 0.8,
      }),
    ]).start();
  }, [isLiftedThis, reducedMotion, targetX, targetY, translateX, translateY]);

  useEffect(() => {
    if (reducedMotion || isLiftedThis) {
      jiggle.setValue(0);
      return;
    }
    jiggle.setValue(0);
    const cycle = Animated.loop(
      Animated.sequence([
        Animated.timing(jiggle, {
          toValue: profile.sign,
          duration: profile.halfDuration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(jiggle, {
          toValue: -profile.sign,
          duration: profile.halfDuration * 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(jiggle, {
          toValue: 0,
          duration: profile.halfDuration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    const timer = setTimeout(() => {
      cycle.start();
    }, profile.delayMs);
    return () => {
      clearTimeout(timer);
      cycle.stop();
      jiggle.setValue(0);
    };
  }, [isLiftedThis, jiggle, profile, reducedMotion]);

  const rotate = jiggle.interpolate({
    inputRange: [-1, 1],
    outputRange: [`-${profile.angleDeg}deg`, `${profile.angleDeg}deg`],
  });
  const microX = jiggle.interpolate({
    inputRange: [-1, 1],
    outputRange: [-profile.driftX, profile.driftX],
  });
  const microY = jiggle.interpolate({
    inputRange: [-1, 1],
    outputRange: [-profile.driftY, profile.driftY],
  });

  const a11yActions = useMemo(() => {
    const actions: { name: string; label: string }[] = [];
    if (index > 0) {
      actions.push({ name: 'movePrev', label: '向前移动一位' });
    }
    if (index < totalCount - 1) {
      actions.push({ name: 'moveNext', label: '向后移动一位' });
    }
    actions.push({ name: 'delete', label: `删除 ${item.name}` });
    return actions;
  }, [index, item.name, totalCount]);

  return (
    <Animated.View
      pointerEvents={isLiftedThis ? 'none' : 'box-none'}
      style={[
        styles.slotAbs,
        {
          width: cardWidth,
          height: QUICK_TILE_HEIGHT,
          opacity: isLiftedThis ? 0 : 1,
          transform: [{ translateX }, { translateY }],
        },
      ]}
    >
      <Animated.View style={[styles.flex, { transform: [{ rotate }] }]}>
        <Animated.View
          style={[styles.flex, { transform: [{ translateX: microX }, { translateY: microY }] }]}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={`编辑快捷卡片 ${item.name} ${signedAmount}，第 ${index + 1} 位`}
            accessibilityHint="按住拖动可调整位置，或点右上角红色减号删除"
            accessibilityActions={a11yActions}
            onAccessibilityAction={(event) => {
              if (busy) {
                return;
              }
              const { actionName } = event.nativeEvent;
              if (actionName === 'movePrev' && index > 0) {
                onMoveItem(index, index - 1);
              } else if (actionName === 'moveNext' && index < totalCount - 1) {
                onMoveItem(index, index + 1);
              } else if (actionName === 'delete') {
                onRequestDelete(item);
              }
            }}
            style={[
              styles.flex,
              reducedMotion && {
                borderColor: theme.colors.borderStrong,
                borderWidth: theme.borderWidth.hairline,
                borderRadius: theme.radius.lg,
              },
            ]}
          >
            <QuickRecordTileFace item={item} signedAmount={signedAmount} />
          </View>

          <GesturePressable
            accessibilityRole="button"
            accessibilityLabel={`删除快捷卡片 ${item.name}`}
            disabled={busy}
            hitSlop={10}
            onPress={() => onRequestDelete(item)}
            style={({ pressed }) => [
              styles.deleteBadge,
              {
                backgroundColor: theme.colors.expense,
                borderColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.full,
                opacity: busy ? theme.opacity.disabled : pressed ? theme.opacity.pressed : 1,
              },
            ]}
          >
            <View
              style={[
                styles.deleteDash,
                { backgroundColor: theme.colors.onAction, borderRadius: theme.radius.full },
              ]}
            />
          </GesturePressable>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

export function QuickRecordEditGrid({
  items,
  windowWidth,
  pageIndex,
  pagerTranslateX,
  busy,
  onSpringToPage,
  onMoveItem,
  onRequestDelete,
}: QuickRecordEditGridProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const reducedMotion = useReducedMotion();

  const pageCount = Math.max(1, Math.ceil(items.length / ITEMS_PER_PAGE));
  const clampedPage = Math.min(pageIndex, pageCount - 1);

  const layout = useMemo(
    () => quickGridLayout(windowWidth, theme.spacing.lg, theme.spacing.md),
    [theme.spacing.lg, theme.spacing.md, windowWidth]
  );

  const drag = useQuickGridDrag({
    layout,
    count: items.length,
    page: clampedPage,
    pageCount,
    enabled: !busy && items.length > 0,
    reducedMotion,
    trackTranslateX: pagerTranslateX,
    onPage: onSpringToPage,
    onMove: onMoveItem,
  });

  const formatAmount = (item: QuickRecordButtonItem) => {
    const currency = normalizeCurrencyCode(item.currency);
    return maskSensitiveAmount(
      `${item.type === 'expense' ? '-' : '+'}${formatCentsToYuan(item.amountCents, currency)}`,
      amountsHidden
    );
  };

  const liftedItem = drag.dragView ? items[drag.dragView.from] ?? null : null;
  const liftedScale = drag.lift.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.06],
  });
  const liftedRingOpacity = drag.lift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  return (
    <View style={styles.pagerSection}>
      <GestureDetector gesture={drag.pan}>
        <View style={styles.pagerViewport}>
          <Animated.View
            style={[
              styles.pagerTrack,
              {
                width: windowWidth * pageCount,
                transform: [{ translateX: pagerTranslateX }],
              },
            ]}
          >
            {items.map((item, idx) => {
              const isLiftedThis = drag.dragView?.from === idx;
              const displayIdx =
                drag.dragView && drag.dragView.phase === 'dragging'
                  ? previewQuickGridIndex(idx, drag.dragView.from, drag.dragView.to)
                  : idx;
              const pos = quickGridPosition(layout, displayIdx);
              return (
                <EditGridSlotTile
                  key={item.id}
                  item={item}
                  index={idx}
                  cardWidth={layout.cardWidth}
                  targetX={pos.x}
                  targetY={pos.y}
                  isLiftedThis={isLiftedThis}
                  reducedMotion={reducedMotion}
                  busy={busy}
                  totalCount={items.length}
                  signedAmount={formatAmount(item)}
                  onMoveItem={onMoveItem}
                  onRequestDelete={onRequestDelete}
                />
              );
            })}
          </Animated.View>

          {/* 按下即挂载浮层卡片：独立于翻页轨道，平滑弹性放大、阴影抬升，松手阻尼落座 */}
          {liftedItem ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.floatingSlot,
                {
                  width: layout.cardWidth,
                  height: QUICK_TILE_HEIGHT,
                  transform: [
                    { translateX: drag.floating.x },
                    { translateY: drag.floating.y },
                  ],
                },
              ]}
            >
              <Animated.View style={[styles.flex, { transform: [{ scale: liftedScale }] }]}>
                <Animated.View
                  style={[
                    styles.floatingShadow,
                    {
                      borderRadius: theme.radius.lg,
                      backgroundColor: theme.colors.surfaceRaised,
                      opacity: liftedRingOpacity,
                    },
                  ]}
                />
                <QuickRecordTileFace
                  item={liftedItem}
                  signedAmount={formatAmount(liftedItem)}
                  active
                />
              </Animated.View>
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>

      <View style={styles.bottomBar}>
        {pageCount > 1 ? (
          <View style={styles.dotsRow}>
            {Array.from({ length: pageCount }, (_, idx) => {
              const active = idx === clampedPage;
              return (
                <Pressable
                  key={`edit_dot_${idx}`}
                  accessibilityRole="button"
                  accessibilityLabel={`第 ${idx + 1} 页快捷选项`}
                  hitSlop={8}
                  onPress={() => onSpringToPage(idx)}
                  style={[
                    styles.dot,
                    {
                      width: active ? 18 : 6,
                      backgroundColor: active ? theme.colors.action : theme.colors.borderStrong,
                      borderRadius: theme.radius.full,
                    },
                  ]}
                />
              );
            })}
          </View>
        ) : (
          <Text
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              textAlign: 'center',
            }}
          >
            {items.length > 1 ? '按住拖动调整顺序，点右上角 − 删除' : '点右上角 − 删除卡片'}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  pagerSection: {
    flex: 1,
    justifyContent: 'space-between',
  },
  pagerViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    position: 'relative',
  },
  slotAbs: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  floatingSlot: {
    position: 'absolute',
    left: 0,
    top: 0,
    zIndex: 40,
    elevation: 22,
  },
  floatingShadow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 20,
    elevation: 14,
  },
  deleteBadge: {
    position: 'absolute',
    top: -DELETE_BADGE_OFFSET,
    right: -DELETE_BADGE_OFFSET,
    width: DELETE_BADGE_SIZE,
    height: DELETE_BADGE_SIZE,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  deleteDash: {
    width: 11,
    height: 2.5,
  },
  bottomBar: {
    minHeight: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
    paddingBottom: 6,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    height: 6,
  },
});
