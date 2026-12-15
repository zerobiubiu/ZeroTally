import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import { CategoryHierarchyPicker } from '../../categories/components/CategoryHierarchyPicker';
import { buildCategoryTree } from '../../categories/rules';
import type { Category } from '../../categories/types';

const TYPE_OPTIONS: readonly SlidingSegmentOption<'expense' | 'income'>[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

/**
 * 行级「收支 + 分类」融合选择浮窗：与记一笔同款层级网格（一级→二级钻取、图标+名称）。
 * 选中二级分类立即确认收起；选中一级可继续钻取，点「确定」确认。
 */
export function BatchCategoryPickerSheet({
  visible,
  categories,
  initialCategoryId,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  categories: readonly Category[];
  initialCategoryId: string;
  onConfirm: (type: 'expense' | 'income', categoryId: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const initialCategory = categories.find((c) => c.id === initialCategoryId);
  const [pendingType, setPendingType] = useState<'expense' | 'income'>(
    initialCategory?.type ?? 'expense'
  );
  const [pendingCategoryId, setPendingCategoryId] = useState(initialCategoryId);
  const [expandedRootId, setExpandedRootId] = useState<string | null>(
    initialCategory?.parentId ?? null
  );
  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      const cat = categories.find((c) => c.id === initialCategoryId);
      setPendingType(cat?.type ?? 'expense');
      setPendingCategoryId(initialCategoryId);
      setExpandedRootId(cat?.parentId ?? null);
    }
  }

  const tree = useMemo(
    () => buildCategoryTree(categories.filter((c) => c.type === pendingType)),
    [categories, pendingType]
  );

  const effectiveCategoryId =
    pendingCategoryId &&
    tree.some(
      (n) =>
        n.category.id === pendingCategoryId ||
        n.children.some((c) => c.id === pendingCategoryId)
    )
      ? pendingCategoryId
      : (tree[0]?.category.id ?? null);

  const handleSwitchType = (nextType: 'expense' | 'income') => {
    if (nextType === pendingType) {
      return;
    }
    setPendingType(nextType);
    const nextTree = buildCategoryTree(categories.filter((c) => c.type === nextType));
    setPendingCategoryId(nextTree[0]?.category.id ?? '');
    setExpandedRootId(null);
  };

  const handleSelectCategory = (categoryId: string) => {
    setPendingCategoryId(categoryId);
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      return;
    }
    // 二级分类或无二级子类的顶层分类即钻取终点：一步确认并收起，最少点击
    const rootNode = !cat.parentId ? tree.find((n) => n.category.id === cat.id) : null;
    if (cat.parentId || (rootNode && rootNode.children.length === 0)) {
      onConfirm(cat.type, categoryId);
      sheetRef.current?.dismiss();
    }
  };

  const handleConfirm = () => {
    if (!effectiveCategoryId) {
      return;
    }
    onConfirm(pendingType, effectiveCategoryId);
    sheetRef.current?.dismiss();
  };

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      title="选择收支分类"
      subtitle="选分类即定收支，二级点选直接确认"
      backdropLabel="关闭分类选择"
      scrollable
      scrollMaxHeight={420}
      maxHeight="80%"
      contentContainerStyle={{ padding: theme.spacing.md }}
      footer={
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
          <Button label="确定" onPress={handleConfirm} style={{ borderRadius: theme.radius.md }} />
        </View>
      }
    >
      <SlidingSegmentedControl
        options={TYPE_OPTIONS}
        value={pendingType}
        onChange={handleSwitchType}
        fullWidth
        trackTone="surface"
        style={{ marginBottom: theme.spacing.md }}
      />
      <CategoryHierarchyPicker
        nodes={tree}
        selectedCategoryId={effectiveCategoryId}
        expandedRootId={expandedRootId}
        onSelectCategory={handleSelectCategory}
        onToggleExpand={setExpandedRootId}
      />
    </BottomSheet>
  );
}
