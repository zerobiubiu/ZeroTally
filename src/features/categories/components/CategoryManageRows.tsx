/**
 * 约束简报（Workflow B / C）：
 * - 统一合并列表卡片：全部一级分类紧贴合并在同一张圆角卡片内（与明细条目 sectionCard 保持完全一致的列表形态），
 *   行间仅以细分割线隔开、消除独立卡片间隙；首尾行与卡片圆角自然衔接，展开的二级子面板内嵌于所属一级下方
 * - 视觉样式零破坏：保留 40×40 柔色圆形图标、标题与子分类计数胶囊、右侧柔和浅玉青圆形「+」、iOS 风格左滑操作栏与二级内嵌浅底圆角子面板
 * - 拖拽排序升级：长按 260ms 激活拖拽浮起态（独立圆角 + 品牌描边 + 悬浮投影），上抛 finger translationY 与 absoluteY 驱动外层边缘追随滚动
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
} from 'react-native-gesture-handler';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
} from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../types';
import {
  categoryManageRowStyles as styles,
  SWIPE_BTN_WIDTH,
  SWIPE_MAX_OVERDRAG,
} from './CategoryManageRowStyles';
import {
  CategoryRootSwipeActions,
  type SwipeActionDef,
} from './CategoryRootSwipeActions';

export {
  CHILD_PANEL_EXTRA_HEIGHT,
  CHILD_ROW_HEIGHT,
  ROOT_CARD_GAP,
  ROOT_DRAG_STRIDE,
  ROOT_ROW_HEIGHT,
} from './CategoryManageRowStyles';
export { CategoryChildRow, type CategoryChildRowProps } from './CategoryChildRow';

export interface CategoryRootCardProps {
  category: Category;
  childCount: number;
  expanded: boolean;
  isFirst: boolean;
  isLast: boolean;
  showDivider: boolean;
  /** 同级启用一级分类索引与总数 */
  index: number;
  activeSiblingCount: number;
  /** 当前拖拽态信息 */
  isDraggingThis: boolean;
  activeDragTranslateY?: Animated.Value;
  shiftOffsetY: number;
  anyDragging: boolean;
  isSwipeOpen: boolean;
  onSwipeOpen: (id: string) => void;
  onSwipeClose: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onAddChild: (parent: Category) => void;
  onEdit: (cat: Category) => void;
  onToggleArchive: (cat: Category) => void;
  onDelete: (cat: Category) => void;
  onDragStart: (id: string, index: number, absoluteY: number) => void;
  onDragMove: (translationY: number, absoluteY: number) => void;
  onDragEnd: () => void;
  /** 展开时嵌入同一张合并卡片内所属一级底部的二级分类子面板 */
  children?: React.ReactNode;
}

export function CategoryRootRow({
  category,
  childCount,
  expanded,
  isFirst,
  isLast,
  showDivider,
  index,
  activeSiblingCount,
  isDraggingThis,
  activeDragTranslateY,
  shiftOffsetY,
  anyDragging,
  isSwipeOpen,
  onSwipeOpen,
  onSwipeClose,
  onToggleExpand,
  onAddChild,
  onEdit,
  onToggleArchive,
  onDelete,
  onDragStart,
  onDragMove,
  onDragEnd,
  children,
}: CategoryRootCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const isArchived = category.isArchived;
  const canDragSort = !isArchived && activeSiblingCount > 1;

  const actions = useMemo<SwipeActionDef[]>(
    () => [
      {
        key: 'edit',
        label: '编辑',
        icon: 'create-outline',
        bg: theme.colors.actionSubtle,
        fg: theme.colors.actionTextOnSubtle,
        onPress: () => onEdit(category),
      },
      {
        key: 'toggleArchive',
        label: isArchived ? '启用' : '停用',
        icon: isArchived ? 'refresh-outline' : 'pause-circle-outline',
        bg: theme.colors.warningSubtle,
        fg: theme.colors.warningTextOnSubtle,
        onPress: () => onToggleArchive(category),
      },
      {
        key: 'delete',
        label: '删除',
        icon: 'trash-outline',
        bg: theme.colors.expense,
        fg: theme.colors.onAction,
        onPress: () => onDelete(category),
      },
    ],
    [category, isArchived, onDelete, onEdit, onToggleArchive, theme.colors]
  );

  const totalActionsWidth = actions.length * SWIPE_BTN_WIDTH;
  const [swipeX] = useState(() => new Animated.Value(0));
  const [localDragY] = useState(() => new Animated.Value(0));
  const [shiftY] = useState(() => new Animated.Value(0));
  const [dragScale] = useState(() => new Animated.Value(1));

  const swipeOffsetRef = useRef(0);
  const didGestureRef = useRef(false);
  const draggingLocalRef = useRef(false);
  const indexRef = useRef(index);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  const snapSwipeTo = useCallback(
    (target: number, notify = true, velocityPxPerSec = 0) => {
      swipeOffsetRef.current = target;
      const clampedVel = Math.max(-2.5, Math.min(2.5, velocityPxPerSec / 1000));
      Animated.spring(swipeX, {
        toValue: target,
        useNativeDriver: true,
        stiffness: 280,
        damping: 30,
        mass: 0.9,
        velocity: clampedVel,
      }).start();
      if (!notify) {
        return;
      }
      if (target < 0) {
        onSwipeOpen(category.id);
      } else {
        onSwipeClose(category.id);
      }
    },
    [category.id, onSwipeClose, onSwipeOpen, swipeX]
  );

  useEffect(() => {
    if (!isSwipeOpen && swipeOffsetRef.current !== 0) {
      snapSwipeTo(0, false);
    }
  }, [isSwipeOpen, snapSwipeTo]);

  useEffect(() => {
    if (!isDraggingThis) {
      localDragY.setValue(0);
      Animated.spring(dragScale, {
        toValue: 1,
        useNativeDriver: true,
        stiffness: 320,
        damping: 26,
      }).start();
    }
  }, [dragScale, isDraggingThis, localDragY]);

  useEffect(() => {
    Animated.spring(shiftY, {
      toValue: shiftOffsetY,
      useNativeDriver: true,
      stiffness: 360,
      damping: 32,
      mass: 0.8,
    }).start();
  }, [shiftOffsetY, shiftY]);

  // 手势 1：横向左滑带出「编辑 / 停用(启用) / 删除」操作栏
  const swipePan = usePanGesture({
    enabled: !anyDragging,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: isSwipeOpen ? [-10, 10] : [-10, 9999],
    failOffsetY: [-18, 18],
    onActivate: () => {
      didGestureRef.current = true;
    },
    onUpdate: (event) => {
      const raw = swipeOffsetRef.current + event.translationX;
      let next: number;
      if (raw >= 0) {
        next = 0;
      } else if (raw < -totalActionsWidth) {
        const extra = -totalActionsWidth - raw;
        next = -totalActionsWidth - Math.min(SWIPE_MAX_OVERDRAG, extra * 0.28);
      } else {
        next = raw;
      }
      swipeX.setValue(next);
    },
    onDeactivate: (event) => {
      const projected = swipeOffsetRef.current + event.translationX + event.velocityX * 0.14;
      const shouldOpen = projected < -totalActionsWidth * 0.36;
      if (shouldOpen) {
        hapticLight();
      }
      snapSwipeTo(shouldOpen ? -totalActionsWidth : 0, true, event.velocityX);
      setTimeout(() => {
        didGestureRef.current = false;
      }, 60);
    },
    onFinalize: (event) => {
      if (event.canceled && didGestureRef.current) {
        snapSwipeTo(swipeOffsetRef.current, true);
        didGestureRef.current = false;
      }
    },
  });

  // 手势 2：长按 260ms 激活一级分类拖动排序，并实时上报 absoluteY 驱动外层屏幕追随滚动
  const dragPan = usePanGesture({
    enabled: canDragSort && !isSwipeOpen,
    disableReanimated: true,
    runOnJS: true,
    activateAfterLongPress: 260,
    onActivate: (event) => {
      didGestureRef.current = true;
      draggingLocalRef.current = true;
      hapticMedium();
      Animated.spring(dragScale, {
        toValue: 1.02,
        useNativeDriver: true,
        stiffness: 320,
        damping: 26,
      }).start();
      onDragStart(category.id, indexRef.current, event.absoluteY);
    },
    onUpdate: (event) => {
      if (!draggingLocalRef.current) {
        return;
      }
      if (!activeDragTranslateY) {
        localDragY.setValue(event.translationY);
      }
      onDragMove(event.translationY, event.absoluteY);
    },
    onDeactivate: () => {
      if (!draggingLocalRef.current) {
        return;
      }
      draggingLocalRef.current = false;
      localDragY.setValue(0);
      onDragEnd();
      setTimeout(() => {
        didGestureRef.current = false;
      }, 80);
    },
    onFinalize: () => {
      if (draggingLocalRef.current) {
        draggingLocalRef.current = false;
        localDragY.setValue(0);
        onDragEnd();
        setTimeout(() => {
          didGestureRef.current = false;
        }, 80);
      }
    },
  });

  const combinedGesture = useCompetingGestures(dragPan, swipePan);

  const labelOpacity = swipeX.interpolate({
    inputRange: [-totalActionsWidth * 0.55, -totalActionsWidth * 0.12, 0],
    outputRange: [1, 0.55, 0],
    extrapolate: 'clamp',
  });

  const handlePressRow = () => {
    if (didGestureRef.current) {
      return;
    }
    if (isSwipeOpen || swipeOffsetRef.current < -4) {
      snapSwipeTo(0, true);
      return;
    }
    if (childCount > 0) {
      hapticSelection();
      onToggleExpand(category.id);
    }
  };

  const hasExpandedChildren = Boolean(expanded && children);
  const topCornerRadius = isDraggingThis ? theme.radius.md : isFirst ? theme.radius.lg : 0;
  const bottomCornerRadius = isDraggingThis ? theme.radius.md : isLast ? theme.radius.lg : 0;
  const swipeBottomRadius = hasExpandedChildren ? 0 : bottomCornerRadius;
  const effectiveDragAnim = activeDragTranslateY ?? localDragY;

  return (
    <Animated.View
      style={[
        styles.rootItemShell,
        isDraggingThis ? theme.elevation.floating : null,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderTopLeftRadius: topCornerRadius,
          borderTopRightRadius: topCornerRadius,
          borderBottomLeftRadius: bottomCornerRadius,
          borderBottomRightRadius: bottomCornerRadius,
          borderColor: isDraggingThis ? theme.colors.action : 'transparent',
          borderWidth: isDraggingThis ? 1.5 : 0,
          zIndex: isDraggingThis ? 30 : 1,
          transform: [
            { translateY: isDraggingThis ? effectiveDragAnim : shiftY },
            { scale: dragScale },
          ],
        },
      ]}
    >
      {/* 一级分类主行（圆角贴合首尾行，左滑按钮完整收纳于行内） */}
      <GestureDetector gesture={combinedGesture}>
        <View
          style={[
            styles.swipeViewport,
            {
              borderTopLeftRadius: isDraggingThis ? theme.radius.md - 1 : topCornerRadius,
              borderTopRightRadius: isDraggingThis ? theme.radius.md - 1 : topCornerRadius,
              borderBottomLeftRadius: isDraggingThis ? theme.radius.md - 1 : swipeBottomRadius,
              borderBottomRightRadius: isDraggingThis ? theme.radius.md - 1 : swipeBottomRadius,
            },
          ]}
        >
          <Animated.View style={{ transform: [{ translateX: swipeX }] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${category.name}${isArchived ? '，已停用' : ''}${childCount > 0 ? `，含 ${childCount} 个子分类` : ''}`}
              onPress={handlePressRow}
              style={({ pressed }) => [
                styles.rootRow,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  paddingHorizontal: theme.spacing.lg,
                  borderBottomColor: theme.colors.border,
                  borderBottomWidth:
                    showDivider && !hasExpandedChildren && !isDraggingThis
                      ? theme.borderWidth.hairline
                      : 0,
                },
                pressed && !isSwipeOpen && !isDraggingThis && { opacity: theme.opacity.pressed },
              ]}
            >
              <View style={[styles.rowLeft, isArchived && { opacity: 0.45 }]}>
                <View
                  style={[
                    styles.rootIconWrap,
                    {
                      backgroundColor: isArchived
                        ? theme.colors.surface
                        : `${category.color}1C`,
                      borderRadius: theme.radius.full,
                    },
                  ]}
                >
                  <AppIcon
                    name={toCategoryLineIcon(category.icon)}
                    size={20}
                    color={isArchived ? theme.colors.textMuted : category.color}
                  />
                </View>

                <View style={styles.rootTextWrap}>
                  <View style={styles.rootTitleLine}>
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        color: isArchived ? theme.colors.textMuted : theme.colors.text,
                        fontSize: theme.fontSize.base,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {category.name}
                    </Text>

                    {isArchived ? (
                      <View
                        style={[
                          styles.statusTag,
                          {
                            backgroundColor: theme.colors.surface,
                            borderRadius: theme.radius.full,
                          },
                        ]}
                      >
                        <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>已停用</Text>
                      </View>
                    ) : childCount > 0 ? (
                      <View
                        style={[
                          styles.childCountPill,
                          {
                            backgroundColor: expanded
                              ? theme.colors.actionSubtle
                              : theme.colors.surface,
                            borderRadius: theme.radius.full,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.tabular,
                            {
                              color: expanded
                                ? theme.colors.actionTextOnSubtle
                                : theme.colors.textMuted,
                              fontSize: 12,
                              fontWeight: theme.fontWeight.semibold,
                            },
                          ]}
                        >
                          {childCount}
                        </Text>
                        <AppIcon
                          name={expanded ? 'chevron-up' : 'chevron-down'}
                          size={12}
                          color={
                            expanded ? theme.colors.actionTextOnSubtle : theme.colors.textMuted
                          }
                        />
                      </View>
                    ) : null}
                  </View>
                </View>
              </View>

              {/* 一级分类默认右侧仅显示柔和圆形浅玉青「+」（直接添加二级分类）；已停用不显示 */}
              {!isArchived ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`为「${category.name}」添加二级分类`}
                  onPress={() => {
                    if (isSwipeOpen) {
                      snapSwipeTo(0, true);
                      return;
                    }
                    hapticLight();
                    onAddChild(category);
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.addSubBtn,
                    {
                      backgroundColor: theme.colors.actionSubtle,
                      borderRadius: theme.radius.full,
                    },
                    pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.94 }] },
                  ]}
                >
                  <AppIcon name="add" size={18} color={theme.colors.actionTextOnSubtle} />
                </Pressable>
              ) : null}
            </Pressable>
          </Animated.View>

          {/* 左滑菜单：编辑 / 停用(或启用) / 删除 */}
          <CategoryRootSwipeActions
            categoryName={category.name}
            actions={actions}
            totalActionsWidth={totalActionsWidth}
            swipeX={swipeX}
            labelOpacity={labelOpacity}
            isSwipeOpen={isSwipeOpen}
            onActionPress={(action) => {
              snapSwipeTo(0, true);
              action.onPress();
            }}
          />
        </View>
      </GestureDetector>

      {/* 展开的二级分类内嵌圆角子面板（嵌套圆角 radius.md，柔和浅底与一级形成优雅主次层次） */}
      {hasExpandedChildren ? (
        <View
          style={[
            showDivider && !isDraggingThis
              ? {
                  borderBottomColor: theme.colors.border,
                  borderBottomWidth: theme.borderWidth.hairline,
                }
              : null,
          ]}
        >
          <View
            style={[
              styles.nestedChildrenPanel,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
                marginHorizontal: theme.spacing.sm,
                marginBottom: theme.spacing.sm,
              },
            ]}
          >
            {children}
          </View>
        </View>
      ) : null}
    </Animated.View>
  );
}
