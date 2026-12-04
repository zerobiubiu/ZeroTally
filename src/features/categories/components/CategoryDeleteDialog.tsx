/**
 * 约束简报（Workflow B）：
 * - 分类删除与账务迁移确认浮窗：若待删分类（或其子分类）下有历史账务，要求用户从同类型可用分类中选择目标迁移分类，并在单一事务内完成迁移与物理删除
 */
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { hapticMedium, hapticSelection } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { buildCategoryTree } from '../rules';
import type { Category, CategoryTreeNode } from '../types';

export interface CategoryDeleteDialogProps {
  target: {
    category: Category;
    childCount: number;
    transactionCount: number;
  } | null;
  /** 全部同类型分类，用于筛选可选迁移目标 */
  allSameTypeCategories: readonly Category[];
  loading: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (migrateToCategoryId: string | null) => void;
}

interface MigrationOptionRowProps {
  category: Category;
  selected: boolean;
  /** 一级分类下属二级数量，用于在行内提示层级 */
  childCount?: number;
  /** 是否为二级分类（缩进、弱化字号与图标） */
  isChild?: boolean;
  showDivider: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}

function MigrationOptionRow({
  category,
  selected,
  childCount = 0,
  isChild = false,
  showDivider,
  accessibilityLabel,
  onPress,
}: MigrationOptionRowProps): React.JSX.Element {
  const { theme } = useTheme();
  const iconSize = isChild ? 22 : 28;

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [
        styles.candidateRow,
        {
          minHeight: isChild ? 38 : 46,
          paddingLeft: isChild ? theme.spacing.sm : theme.spacing.md,
          paddingRight: theme.spacing.md,
          paddingVertical: isChild ? theme.spacing.xs : 0,
          backgroundColor: selected ? theme.colors.actionSubtle : 'transparent',
          borderBottomColor: theme.colors.border,
          borderBottomWidth: showDivider ? theme.borderWidth.hairline : 0,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <View
        style={[
          styles.candIcon,
          {
            width: iconSize,
            height: iconSize,
            backgroundColor: selected ? theme.colors.surfaceRaised : `${category.color}1F`,
            borderRadius: theme.radius.full,
          },
        ]}
      >
        <AppIcon
          name={toCategoryLineIcon(category.icon)}
          size={isChild ? 13 : 16}
          color={category.color}
        />
      </View>

      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            color: selected ? theme.colors.actionTextOnSubtle : theme.colors.text,
            fontSize: isChild ? theme.fontSize.xs : theme.fontSize.sm,
            fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
          }}
        >
          {category.name}
        </Text>
        {childCount > 0 ? (
          <Text
            numberOfLines={1}
            style={{
              color: selected ? theme.colors.actionTextOnSubtle : theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 1,
            }}
          >
            {childCount} 个子分类
          </Text>
        ) : null}
      </View>

      {selected ? <AppIcon name="checkmark" size={18} color={theme.colors.action} /> : null}
    </Pressable>
  );
}

export function CategoryDeleteDialog({
  target,
  allSameTypeCategories,
  loading,
  error,
  onCancel,
  onConfirm,
}: CategoryDeleteDialogProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const targetId = target?.category.id ?? '';

  /** 迁移目标：剔除停用、待删分类及其直属子分类后，按 sortOrder 组装为「一级 + 二级」分组 */
  const migrationGroups = useMemo<CategoryTreeNode[]>(() => {
    if (!target) {
      return [];
    }
    const eligible = allSameTypeCategories
      .filter(
        (c) =>
          !c.isArchived &&
          c.id !== target.category.id &&
          c.parentId !== target.category.id
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
    return buildCategoryTree(eligible);
  }, [allSameTypeCategories, target]);

  /** 与界面一致的层级阅读顺序：一级在前，紧随其下二级 */
  const orderedCandidates = useMemo(
    () => migrationGroups.flatMap((node) => [node.category, ...node.children]),
    [migrationGroups]
  );

  const [lastTargetId, setLastTargetId] = useState(targetId);
  const [selectedMigrateId, setSelectedMigrateId] = useState<string>('');

  if (targetId !== lastTargetId) {
    setLastTargetId(targetId);
    setSelectedMigrateId(orderedCandidates[0]?.id ?? '');
  }

  if (!target) {
    return null;
  }

  const needsMigration = target.transactionCount > 0;
  const effectiveMigrateId = needsMigration
    ? selectedMigrateId || orderedCandidates[0]?.id || ''
    : null;
  const canConfirm = !loading && (!needsMigration || Boolean(effectiveMigrateId));

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!loading) {
          onCancel();
        }
      }}
    >
      <View style={[styles.backdrop, { backgroundColor: theme.colors.scrim }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="取消删除分类"
          onPress={() => {
            if (!loading) {
              onCancel();
            }
          }}
          style={StyleSheet.absoluteFill}
        />

        <View
          style={[
            styles.dialog,
            theme.elevation.floating,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderColor: theme.colors.border,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.lg,
              padding: theme.spacing.lg,
            },
          ]}
        >
          <View
            style={[
              styles.iconBadge,
              {
                backgroundColor: theme.colors.expenseSubtle,
                borderRadius: theme.radius.full,
              },
            ]}
          >
            <AppIcon name="trash-outline" size={24} color={theme.colors.expense} />
          </View>

          <Text
            style={[
              styles.title,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginTop: theme.spacing.md,
              },
            ]}
          >
            删除「{target.category.name}」？
          </Text>

          <Text
            style={[
              styles.message,
              {
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.sm,
                marginTop: theme.spacing.xs,
              },
            ]}
          >
            {needsMigration
              ? `该分类${target.childCount > 0 ? `（含 ${target.childCount} 个子分类）` : ''}关联了 ${target.transactionCount} 笔历史账目，请选择目标分类迁移账务后再删除。`
              : target.childCount > 0
                ? `将连同删除其下 ${target.childCount} 个子分类，且删除后不可撤销。`
                : '该分类下暂无关联账目，删除后不可撤销。'}
          </Text>

          {needsMigration ? (
            <View style={{ marginTop: theme.spacing.md }}>
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginBottom: theme.spacing.xs,
                }}
              >
                迁移账务至：
              </Text>

              {migrationGroups.length === 0 ? (
                <View
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: theme.colors.warningSubtle,
                      borderLeftColor: theme.colors.warning,
                      borderRadius: theme.radius.sm,
                      padding: theme.spacing.sm,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.warningTextOnSubtle,
                      fontSize: theme.fontSize.xs,
                    }}
                  >
                    暂无其他可用分类可承接账务，请先新建或启用一个同类型分类。
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={[
                    styles.candidateScroll,
                    {
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                      borderWidth: theme.borderWidth.hairline,
                      borderRadius: theme.radius.md,
                    },
                  ]}
                >
                  {migrationGroups.map((node, groupIndex) => {
                    const isLastGroup = groupIndex === migrationGroups.length - 1;
                    return (
                      <View key={node.category.id}>
                        <MigrationOptionRow
                          category={node.category}
                          selected={node.category.id === effectiveMigrateId}
                          childCount={node.children.length}
                          showDivider={!(isLastGroup && node.children.length === 0)}
                          accessibilityLabel={`${node.category.name}${
                            node.children.length > 0
                              ? `，含 ${node.children.length} 个子分类`
                              : ''
                          }`}
                          onPress={() => {
                            hapticSelection();
                            setSelectedMigrateId(node.category.id);
                          }}
                        />
                        {node.children.length > 0 ? (
                          <View
                            style={{
                              borderLeftColor: theme.colors.border,
                              borderLeftWidth: theme.borderWidth.hairline,
                              marginLeft: theme.spacing.md + 14,
                            }}
                          >
                            {node.children.map((child, childIndex) => (
                              <MigrationOptionRow
                                key={child.id}
                                category={child}
                                isChild
                                selected={child.id === effectiveMigrateId}
                                showDivider={
                                  !(isLastGroup && childIndex === node.children.length - 1)
                                }
                                accessibilityLabel={`${node.category.name} · ${child.name}`}
                                onPress={() => {
                                  hapticSelection();
                                  setSelectedMigrateId(child.id);
                                }}
                              />
                            ))}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              )}
            </View>
          ) : null}

          {error ? (
            <View
              style={[
                styles.errorBox,
                {
                  backgroundColor: theme.colors.expenseSubtle,
                  borderLeftColor: theme.colors.expense,
                  borderRadius: theme.radius.sm,
                  marginTop: theme.spacing.sm,
                  paddingHorizontal: theme.spacing.sm,
                  paddingVertical: theme.spacing.xs,
                },
              ]}
            >
              <AppIcon
                name="alert-circle-outline"
                size={15}
                color={theme.colors.expenseTextOnSubtle}
              />
              <Text
                style={{
                  color: theme.colors.expenseTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: theme.spacing.xs,
                  flex: 1,
                }}
              >
                {error}
              </Text>
            </View>
          ) : null}

          <View style={[styles.actionsRow, { marginTop: theme.spacing.lg, gap: theme.spacing.sm }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="取消"
              disabled={loading}
              onPress={onCancel}
              style={({ pressed }) => [
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                  borderWidth: theme.borderWidth.hairline,
                  borderRadius: theme.radius.md,
                  opacity: loading ? theme.opacity.disabled : 1,
                },
                pressed && !loading && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.base,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                取消
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={needsMigration ? '迁移并删除' : '确认删除'}
              disabled={!canConfirm}
              onPress={() => {
                hapticMedium();
                onConfirm(effectiveMigrateId);
              }}
              style={({ pressed }) => [
                styles.actionBtn,
                {
                  backgroundColor: theme.colors.expense,
                  borderRadius: theme.radius.md,
                  opacity: canConfirm ? 1 : theme.opacity.disabled,
                },
                pressed && canConfirm && { opacity: theme.opacity.pressed },
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color={theme.colors.onAction} />
              ) : (
                <Text
                  style={{
                    color: theme.colors.onAction,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {needsMigration ? '迁移并删除' : '确认删除'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '82%',
  },
  iconBadge: {
    width: 48,
    height: 48,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
  message: {
    textAlign: 'center',
    lineHeight: 20,
  },
  candidateScroll: {
    maxHeight: 216,
  },
  candidateRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  candIcon: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  actionsRow: {
    flexDirection: 'row',
  },
  actionBtn: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
});
