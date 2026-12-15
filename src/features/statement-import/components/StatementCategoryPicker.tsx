import React, { useMemo } from 'react';
import { Text, View } from 'react-native';
import { BottomSheet } from '../../../shared/ui/BottomSheet';
import { OptionChip } from '../../../shared/ui/OptionChip';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../../categories/types';

interface StatementCategoryPickerProps {
  visible: boolean;
  type: 'expense' | 'income';
  categories: readonly Category[];
  selectedCategoryId: string | null;
  onClose: () => void;
  onSelect: (categoryId: string) => void;
}

/** 按一级分类分组选择支出/收入分类（支持二级），用于账单预览行分类修正。 */
export function StatementCategoryPicker({
  visible,
  type,
  categories,
  selectedCategoryId,
  onClose,
  onSelect,
}: StatementCategoryPickerProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const roots = useMemo(
    () =>
      categories
        .filter((cat) => !cat.isArchived && cat.type === type && cat.parentId === null)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories, type]
  );
  const childrenByRoot = useMemo(() => {
    const map: Record<string, Category[]> = {};
    for (const cat of categories) {
      if (cat.isArchived || cat.type !== type || !cat.parentId) continue;
      const list = map[cat.parentId] ?? (map[cat.parentId] = []);
      list.push(cat);
    }
    for (const list of Object.values(map)) {
      list.sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return map;
  }, [categories, type]);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={type === 'expense' ? '选择支出分类' : '选择收入分类'}
      subtitle="仅用于本次导入，不影响原账单记录"
      expandable
      collapsedRatio={0.62}
      scrollable
    >
      <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 14 }}>
        {roots.map((root) => {
          const children = childrenByRoot[root.id] ?? [];
          return (
            <View key={root.id} style={{ gap: 8 }}>
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {root.name}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <OptionChip
                  label={root.name}
                  selected={selectedCategoryId === root.id}
                  onPress={() => onSelect(root.id)}
                />
                {children.map((child) => (
                  <OptionChip
                    key={child.id}
                    label={child.name}
                    selected={selectedCategoryId === child.id}
                    onPress={() => onSelect(child.id)}
                  />
                ))}
              </View>
            </View>
          );
        })}
      </View>
    </BottomSheet>
  );
}
