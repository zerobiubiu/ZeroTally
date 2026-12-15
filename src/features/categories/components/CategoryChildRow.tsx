/**
 * 分类管理二级分类行：内嵌于所属一级子面板，支持长按拖拽排序与内联微胶囊操作
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { hapticLight, hapticMedium } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../types';
import { categoryManageRowStyles as styles } from './CategoryManageRowStyles';

export interface CategoryChildRowProps {
  category: Category;
  parentArchived: boolean;
  showDivider: boolean;
  index: number;
  activeSiblingCount: number;
  isDraggingThis: boolean;
  activeDragTranslateY?: Animated.Value;
  shiftOffsetY: number;
  onEdit: (cat: Category) => void;
  onToggleArchive: (cat: Category) => void;
  onDelete: (cat: Category) => void;
  onDragStart: (parentId: string, childId: string, index: number, absoluteY: number) => void;
  onDragMove: (translationY: number, absoluteY: number) => void;
  onDragEnd: () => void;
}

export function CategoryChildRow({
  category,
  parentArchived,
  showDivider,
  index,
  activeSiblingCount,
  isDraggingThis,
  activeDragTranslateY,
  shiftOffsetY,
  onEdit,
  onToggleArchive,
  onDelete,
  onDragStart,
  onDragMove,
  onDragEnd,
}: CategoryChildRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const isArchived = parentArchived || category.isArchived;
  const canDragSort = !isArchived && activeSiblingCount > 1 && Boolean(category.parentId);

  const [localDragY] = useState(() => new Animated.Value(0));
  const [shiftY] = useState(() => new Animated.Value(0));
  const [dragScale] = useState(() => new Animated.Value(1));
  const draggingLocalRef = useRef(false);
  const indexRef = useRef(index);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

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

  const dragPan = usePanGesture({
    enabled: canDragSort,
    disableReanimated: true,
    runOnJS: true,
    activateAfterLongPress: 260,
    onActivate: (event) => {
      if (!category.parentId) {
        return;
      }
      draggingLocalRef.current = true;
      hapticMedium();
      Animated.spring(dragScale, {
        toValue: 1.02,
        useNativeDriver: true,
        stiffness: 320,
        damping: 26,
      }).start();
      onDragStart(category.parentId, category.id, indexRef.current, event.absoluteY);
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
    },
    onFinalize: () => {
      if (draggingLocalRef.current) {
        draggingLocalRef.current = false;
        localDragY.setValue(0);
        onDragEnd();
      }
    },
  });

  const effectiveDragAnim = activeDragTranslateY ?? localDragY;

  return (
    <GestureDetector gesture={dragPan}>
      <Animated.View
        style={[
          styles.childRowWrap,
          isDraggingThis && theme.elevation.card,
          {
            backgroundColor: isDraggingThis ? theme.colors.surfaceRaised : 'transparent',
            borderRadius: isDraggingThis ? theme.radius.md : 0,
            borderColor: isDraggingThis ? theme.colors.action : 'transparent',
            borderWidth: isDraggingThis ? 1 : 0,
            zIndex: isDraggingThis ? 30 : 1,
            transform: [
              { translateY: isDraggingThis ? effectiveDragAnim : shiftY },
              { scale: dragScale },
            ],
          },
        ]}
      >
        <View style={[styles.childRow, { paddingHorizontal: theme.spacing.sm + 4 }]}>
          <View style={[styles.rowLeft, isArchived && { opacity: 0.45 }]}>
            <View
              style={[
                styles.childIconWrap,
                {
                  backgroundColor: isArchived ? theme.colors.surfaceRaised : `${category.color}1A`,
                  borderRadius: theme.radius.full,
                },
              ]}
            >
              <AppIcon
                name={toCategoryLineIcon(category.icon)}
                size={15}
                color={isArchived ? theme.colors.textMuted : category.color}
              />
            </View>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: isArchived ? theme.colors.textMuted : theme.colors.text,
                fontSize: theme.fontSize.sm,
                fontWeight: theme.fontWeight.regular,
              }}
            >
              {category.name}
            </Text>
            {category.isArchived ? (
              <View
                style={[
                  styles.statusTag,
                  {
                    backgroundColor: theme.colors.surfaceRaised,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <Text style={{ color: theme.colors.textMuted, fontSize: 10 }}>已停用</Text>
              </View>
            ) : null}
          </View>

          {/* 二级分类直接展示柔和圆角微胶囊：编辑 / 停用(启用) / 删除 */}
          <View style={styles.childActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`编辑 ${category.name}`}
              onPress={() => {
                hapticLight();
                onEdit(category);
              }}
              hitSlop={4}
              style={({ pressed }) => [
                styles.childPillBtn,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: theme.radius.full,
                },
                pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.96 }] },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: 11,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                编辑
              </Text>
            </Pressable>

            {!parentArchived ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${category.isArchived ? '启用' : '停用'} ${category.name}`}
                onPress={() => {
                  hapticLight();
                  onToggleArchive(category);
                }}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.childPillBtn,
                  {
                    backgroundColor: category.isArchived
                      ? theme.colors.incomeSubtle
                      : theme.colors.warningSubtle,
                    borderRadius: theme.radius.full,
                  },
                  pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.96 }] },
                ]}
              >
                <Text
                  style={{
                    color: category.isArchived
                      ? theme.colors.incomeTextOnSubtle
                      : theme.colors.warningTextOnSubtle,
                    fontSize: 11,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {category.isArchived ? '启用' : '停用'}
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`删除 ${category.name}`}
              onPress={() => {
                hapticLight();
                onDelete(category);
              }}
              hitSlop={4}
              style={({ pressed }) => [
                styles.childPillBtn,
                {
                  backgroundColor: theme.colors.expenseSubtle,
                  borderRadius: theme.radius.full,
                },
                pressed && { opacity: theme.opacity.pressed, transform: [{ scale: 0.96 }] },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.expenseTextOnSubtle,
                  fontSize: 11,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                删除
              </Text>
            </Pressable>
          </View>
        </View>

        {/* 柔和左缩进分割线（对齐文字左缘，避免顶通边缘生硬切割） */}
        {showDivider && !isDraggingThis ? (
          <View
            style={[
              styles.childDivider,
              {
                backgroundColor: theme.colors.border,
                height: theme.borderWidth.hairline,
              },
            ]}
          />
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
}
