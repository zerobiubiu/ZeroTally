/**
 * 分类编辑弹窗归属与层级配置卡：编辑态一二级切换、所属一级挑选与降级提示
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../types';
import { categoryEditorStyles as styles } from './CategoryEditorStyles';

export interface CategoryEditorPlacementCardProps {
  isEditing: boolean;
  isChild: boolean;
  parentCategory: Category | null;
  resolvedParent: Category | null;
  selectableParents: readonly Category[];
  selectedParentId: string | null;
  parentPickerOpen: boolean;
  isDemotingRootWithChildren: boolean;
  editingChildCount: number;
  onSelectRootLevel: () => void;
  onSelectChildLevel: () => void;
  onToggleParentPicker: () => void;
  onSelectParentId: (parentId: string) => void;
}

export function CategoryEditorPlacementCard({
  isEditing,
  isChild,
  parentCategory,
  resolvedParent,
  selectableParents,
  selectedParentId,
  parentPickerOpen,
  isDemotingRootWithChildren,
  editingChildCount,
  onSelectRootLevel,
  onSelectChildLevel,
  onToggleParentPicker,
  onSelectParentId,
}: CategoryEditorPlacementCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.placementCard,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
        },
      ]}
    >
      <View style={styles.placementLine}>
        <AppIcon name="swap-vertical-outline" size={16} color={theme.colors.textMuted} />
        <Text style={{ flex: 1, color: theme.colors.textSecondary, fontSize: 12 }}>归属</Text>
        {isEditing ? (
          <View
            style={[
              styles.segmented,
              { backgroundColor: theme.colors.surfaceGrouped, borderRadius: theme.radius.sm },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="一级分类"
              onPress={onSelectRootLevel}
              style={[
                styles.segment,
                !isChild && {
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.sm - 2,
                },
              ]}
            >
              <Text
                style={{
                  color: !isChild ? theme.colors.text : theme.colors.textMuted,
                  fontSize: 11,
                  fontWeight: !isChild ? theme.fontWeight.semibold : theme.fontWeight.regular,
                }}
              >
                一级
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="二级分类"
              onPress={onSelectChildLevel}
              style={[
                styles.segment,
                isChild && {
                  backgroundColor: theme.colors.surface,
                  borderRadius: theme.radius.sm - 2,
                },
              ]}
            >
              <Text
                style={{
                  color: isChild ? theme.colors.text : theme.colors.textMuted,
                  fontSize: 11,
                  fontWeight: isChild ? theme.fontWeight.semibold : theme.fontWeight.regular,
                }}
              >
                二级
              </Text>
            </Pressable>
          </View>
        ) : (
          <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
            {parentCategory ? `${parentCategory.name} 下` : '一级分类'}
          </Text>
        )}
      </View>

      {isEditing && isChild ? (
        <>
          <View style={[styles.placementDivider, { backgroundColor: theme.colors.divider }]} />
          <View style={styles.placementLine}>
            <Text style={{ flex: 1, color: theme.colors.textMuted, fontSize: 11 }}>
              所属一级
            </Text>
            <Text style={{ color: theme.colors.text, fontSize: 12, fontWeight: theme.fontWeight.semibold }}>
              {resolvedParent?.name ?? '未选择'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="更换所属一级分类"
              onPress={() => {
                hapticSelection();
                onToggleParentPicker();
              }}
              hitSlop={6}
            >
              <Text style={{ color: theme.colors.action, fontSize: 11, fontWeight: theme.fontWeight.semibold }}>
                更换 ›
              </Text>
            </Pressable>
          </View>
          {parentPickerOpen ? (
            <View style={styles.parentGrid}>
              {selectableParents.map((root) => {
                const selected = root.id === selectedParentId;
                return (
                  <Pressable
                    key={root.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      hapticSelection();
                      onSelectParentId(root.id);
                    }}
                    style={[
                      styles.parentChip,
                      {
                        backgroundColor: selected ? `${root.color}1F` : theme.colors.surface,
                        borderColor: selected ? root.color : theme.colors.border,
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  >
                    <AppIcon
                      name={toCategoryLineIcon(root.icon)}
                      size={14}
                      color={selected ? root.color : theme.colors.textMuted}
                    />
                    <Text
                      numberOfLines={1}
                      style={{
                        color: selected ? theme.colors.text : theme.colors.textSecondary,
                        fontSize: theme.fontSize.xs,
                        fontWeight: selected
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                      }}
                    >
                      {root.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {isDemotingRootWithChildren && resolvedParent ? (
            <View
              style={[
                styles.infoTip,
                {
                  backgroundColor: theme.colors.warningSubtle,
                  borderRadius: theme.radius.sm,
                },
              ]}
            >
              <AppIcon
                name="information-circle-outline"
                size={14}
                color={theme.colors.warningTextOnSubtle}
              />
              <Text
                style={{
                  flex: 1,
                  color: theme.colors.warningTextOnSubtle,
                  fontSize: 11,
                  lineHeight: 16,
                }}
              >
                转为二级后，其下 {editingChildCount} 个子分类将一并归入「{resolvedParent.name}」下
              </Text>
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
