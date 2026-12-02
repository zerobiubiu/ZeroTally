/**
 * 约束简报（Workflow B）：
 * - 复用记一笔同款 5 列一二级分类层级网格（CategoryHierarchyPicker），作为平账、周期账单等弹窗内的二级分类选择视图
 * - 交互：点击二级分类或无子分类的一级分类即一步确认返回；点击含子分类的一级分类展开其二级抽屉，可继续点选二级或点击底部按钮确认该一级本身
 * - 零横向滑动：纵向滚动 + 5 列均匀网格，彻底替代横向胶囊条
 */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { buildCategoryTree } from '../rules';
import type { Category, CategoryType } from '../types';
import { CategoryHierarchyPicker } from './CategoryHierarchyPicker';

export interface CategoryPickerViewProps {
  type: CategoryType;
  categories: readonly Category[];
  selectedCategoryId: string | null;
  onConfirm: (categoryId: string) => void;
  onBack: () => void;
  title?: string;
  backLabel?: string;
  subtitle?: string;
  maxBodyHeight?: number;
}

/** 格式化分类完整路径（如「餐饮美食 · 午餐」或「其他收入」） */
export function formatCategoryDisplayPath(
  categories: readonly Category[],
  categoryId: string | null | undefined
): string {
  if (!categoryId) {
    return '未选择分类';
  }
  const cat = categories.find((item) => item.id === categoryId);
  if (!cat) {
    return '未选择分类';
  }
  if (!cat.parentId) {
    return cat.name;
  }
  const parent = categories.find((item) => item.id === cat.parentId);
  return parent ? `${parent.name} · ${cat.name}` : cat.name;
}

export function CategoryPickerView({
  type,
  categories,
  selectedCategoryId,
  onConfirm,
  onBack,
  title,
  backLabel = '返回',
  subtitle,
  maxBodyHeight = 360,
}: CategoryPickerViewProps): React.JSX.Element {
  const { theme } = useTheme();
  const initialCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId]
  );

  const [pendingId, setPendingId] = useState<string | null>(selectedCategoryId);
  const [expandedRootId, setExpandedRootId] = useState<string | null>(
    initialCategory?.parentId ?? null
  );

  const tree = useMemo(
    () => buildCategoryTree(categories.filter((c) => !c.isArchived && c.type === type)),
    [categories, type]
  );

  const effectiveId = useMemo(() => {
    if (
      pendingId &&
      tree.some(
        (node) =>
          node.category.id === pendingId || node.children.some((child) => child.id === pendingId)
      )
    ) {
      return pendingId;
    }
    return tree[0]?.category.id ?? null;
  }, [pendingId, tree]);

  const effectiveCategory = useMemo(
    () => categories.find((c) => c.id === effectiveId) ?? null,
    [categories, effectiveId]
  );

  const resolvedTitle = title ?? (type === 'income' ? '选择收入分类' : '选择支出分类');

  const handleSelectCategory = (categoryId: string) => {
    setPendingId(categoryId);
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      return;
    }
    const rootNode = !cat.parentId ? tree.find((n) => n.category.id === cat.id) : null;
    // 二级分类或无二级子类的顶层分类一步确认返回，最少点击
    if (cat.parentId || (rootNode && rootNode.children.length === 0)) {
      onConfirm(categoryId);
    }
  };

  return (
    <View>
      <View
        style={[
          styles.headerRow,
          {
            borderBottomColor: theme.colors.border,
            borderBottomWidth: theme.borderWidth.hairline,
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.md,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          hitSlop={10}
          onPress={() => {
            hapticLight();
            onBack();
          }}
          style={({ pressed }) => [
            styles.backLink,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon name="chevron-back" size={18} color={theme.colors.action} />
          <Text
            style={{
              color: theme.colors.action,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {backLabel}
          </Text>
        </Pressable>

        <Text
          numberOfLines={1}
          style={[
            styles.headerTitle,
            {
              color: theme.colors.text,
              fontSize: theme.fontSize.base,
              fontWeight: theme.fontWeight.semibold,
            },
          ]}
        >
          {resolvedTitle}
        </Text>

        <View style={styles.headerSpacer} />
      </View>

      {subtitle ? (
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.sm,
          }}
        >
          {subtitle}
        </Text>
      ) : null}

      <GestureScrollView
        style={{ maxHeight: maxBodyHeight }}
        contentContainerStyle={{
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.md,
        }}
        showsVerticalScrollIndicator={false}
        bounces={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
      >
        <CategoryHierarchyPicker
          nodes={tree}
          selectedCategoryId={effectiveId}
          expandedRootId={expandedRootId}
          onSelectCategory={handleSelectCategory}
          onToggleExpand={setExpandedRootId}
        />
      </GestureScrollView>

      <View
        style={{
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.borderWidth.hairline,
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.md,
        }}
      >
        <Button
          label={effectiveCategory ? `确定（${effectiveCategory.name}）` : '确定'}
          disabled={!effectiveId}
          onPress={() => {
            if (effectiveId) {
              onConfirm(effectiveId);
            }
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minWidth: 64,
    paddingVertical: 4,
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    minWidth: 64,
  },
});
