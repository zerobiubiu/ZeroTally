/**
 * 约束简报（Workflow B / C）：
 * - 单一合并列表卡片：全部一级分类合并收纳在统一圆角卡片内，停用项沉底灰显
 * - 支持一级 ↔ 二级互转编辑、长按拖拽边缘追随滚动排序、停用/删除迁移与独立分类 JSON 导入导出
 */
import { Stack } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { CategoryDeleteDialog } from '../src/features/categories/components/CategoryDeleteDialog';
import { CategoryEditorDialog } from '../src/features/categories/components/CategoryEditorDialog';
import {
  CHILD_ROW_HEIGHT,
  CategoryChildRow,
  CategoryRootRow,
  ROOT_DRAG_STRIDE,
} from '../src/features/categories/components/CategoryManageRows';
import {
  CategoryPortabilityOverlays,
  type CategoryNoticeDialogState,
} from '../src/features/categories/components/CategoryPortabilityOverlays';
import { useCategoryDragSort } from '../src/features/categories/components/use-category-drag-sort';
import { computeRowShiftOffset } from '../src/features/categories/drag-sort-rules';
import {
  getRecentCategoryIcons,
  rememberRecentCategoryIcon,
} from '../src/features/categories/recent-icons';
import { buildCategoryTree } from '../src/features/categories/rules';
import {
  archiveCategory,
  createCategory,
  deleteCategoryWithMigration,
  getCategoryTreeTransactionCount,
  listCategories,
  restoreCategory,
  updateCategory,
} from '../src/features/categories/service';
import type { Category, CategoryTreeNode, CategoryType } from '../src/features/categories/types';
import { hapticLight, hapticSuccess, hapticWarning } from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SlidingSegmentedControl } from '../src/shared/ui/SlidingSegmentedControl';
import { useToast } from '../src/shared/ui/ToastProvider';
import { useTheme } from '../src/theme/theme-context';

const CATEGORY_TYPE_OPTIONS: readonly { value: CategoryType; label: string }[] = [
  { value: 'expense', label: '支出分类' },
  { value: 'income', label: '收入分类' },
];

export default function CategoriesScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { db, revision, notifyChange } = useDatabase();
  const { showToast } = useToast();

  const [type, setType] = useState<CategoryType>('expense');
  const [categories, setCategories] = useState<Category[]>([]);
  const [expandedRootIds, setExpandedRootIds] = useState<Record<string, boolean>>({});
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null);

  const [editorTarget, setEditorTarget] = useState<{
    editing: Category | null;
    parent: Category | null;
    usageCount?: number | null;
  } | null>(null);
  const [editorSaving, setEditorSaving] = useState(false);
  const [recentCategoryIcons, setRecentCategoryIcons] = useState<string[]>([]);
  const [editorError, setEditorError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    category: Category;
    childCount: number;
    transactionCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [portabilityMenuOpen, setPortabilityMenuOpen] = useState(false);
  const [noticeDialog, setNoticeDialog] = useState<CategoryNoticeDialogState | null>(null);

  useEffect(() => {
    let active = true;
    void getRecentCategoryIcons(db)
      .then((list) => {
        if (active) setRecentCategoryIcons(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [db]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const list = await listCategories(db, { type, includeArchived: true });
      if (active) setCategories(list);
    })();
    return () => {
      active = false;
    };
  }, [db, type, revision]);

  const orderedTree = useMemo<CategoryTreeNode[]>(() => {
    const rawTree = buildCategoryTree(categories);
    return rawTree
      .map((node) => ({
        category: node.category,
        children: [...node.children].sort((a, b) => {
          if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
          return a.sortOrder - b.sortOrder;
        }),
      }))
      .sort((a, b) => {
        if (a.category.isArchived !== b.category.isArchived) {
          return a.category.isArchived ? 1 : -1;
        }
        return a.category.sortOrder - b.category.sortOrder;
      });
  }, [categories]);

  const orderedTreeRef = useRef(orderedTree);
  useEffect(() => {
    orderedTreeRef.current = orderedTree;
  }, [orderedTree]);

  const activeRootNodes = useMemo(
    () => orderedTree.filter((n) => !n.category.isArchived),
    [orderedTree],
  );
  const availableRoots = useMemo(
    () => activeRootNodes.map((n) => n.category),
    [activeRootNodes],
  );

  const editingChildCount = useMemo(() => {
    const editing = editorTarget?.editing;
    if (!editing || editing.parentId !== null) return 0;
    return orderedTree.find((n) => n.category.id === editing.id)?.children.length ?? 0;
  }, [editorTarget?.editing, orderedTree]);

  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const viewportBoxRef = useRef<ComponentRef<typeof View>>(null);

  const {
    dragState,
    activeDragY,
    measureViewport,
    setContentHeight,
    setScrollOffsetY,
    handleRootDragStart,
    handleChildDragStart,
    handleDragMove,
    handleDragEnd,
  } = useCategoryDragSort({
    db,
    type,
    orderedTree,
    expandedRootIds,
    setExpandedRootIds,
    setCategories,
    setOpenSwipeId,
    notifyChange,
    scrollViewRef,
    viewportBoxRef,
  });

  const closeAllSwipes = useCallback(() => {
    setOpenSwipeId(null);
  }, []);

  const handleToggleExpand = useCallback((rootId: string) => {
    setOpenSwipeId(null);
    setExpandedRootIds((prev) => ({ ...prev, [rootId]: !prev[rootId] }));
  }, []);

  const openCreateRoot = useCallback(() => {
    hapticLight();
    setOpenSwipeId(null);
    setEditorError(null);
    setEditorTarget({ editing: null, parent: null });
  }, []);

  const openCreateChild = useCallback((parent: Category) => {
    setOpenSwipeId(null);
    setEditorError(null);
    setEditorTarget({ editing: null, parent });
  }, []);

  const openEdit = useCallback(
    (cat: Category) => {
      setOpenSwipeId(null);
      setEditorError(null);
      const parent = cat.parentId
        ? (categories.find((c) => c.id === cat.parentId) ?? null)
        : null;
      setEditorTarget({ editing: cat, parent, usageCount: null });
      void getCategoryTreeTransactionCount(db, cat.id)
        .then((count) => {
          setEditorTarget((prev) =>
            prev?.editing?.id === cat.id ? { ...prev, usageCount: count } : prev,
          );
        })
        .catch(() => {});
    },
    [categories, db],
  );

  const handleSaveEditor = async (values: {
    name: string;
    icon: string;
    color: string;
    parentId: string | null;
  }) => {
    if (!editorTarget || editorSaving) return;
    setEditorSaving(true);
    setEditorError(null);
    try {
      if (editorTarget.editing) {
        await updateCategory(db, editorTarget.editing.id, {
          name: values.name,
          icon: values.icon,
          color: values.color,
          parentId: values.parentId,
        });
      } else {
        await createCategory(db, {
          name: values.name,
          type,
          icon: values.icon,
          color: values.color,
          parentId: values.parentId,
        });
      }
      if (values.parentId) {
        const nextParentId = values.parentId;
        setExpandedRootIds((prev) => ({ ...prev, [nextParentId]: true }));
      }
      void rememberRecentCategoryIcon(db, values.icon)
        .then(setRecentCategoryIcons)
        .catch(() => {});
      setEditorTarget(null);
      notifyChange();
      hapticSuccess();
    } catch (err) {
      hapticWarning();
      setEditorError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setEditorSaving(false);
    }
  };

  const handleToggleArchive = useCallback(
    async (cat: Category) => {
      setOpenSwipeId(null);
      try {
        if (cat.isArchived) {
          await restoreCategory(db, cat.id);
          notifyChange();
          hapticSuccess();
          showToast({ message: '已启用该分类', durationMs: 2200 });
        } else {
          await archiveCategory(db, cat.id);
          if (cat.parentId === null) {
            setExpandedRootIds((prev) => ({ ...prev, [cat.id]: false }));
          }
          notifyChange();
          hapticSuccess();
          showToast({
            message: '已归档该分类',
            actionLabel: '撤销',
            durationMs: 4500,
            onAction: async () => {
              try {
                await restoreCategory(db, cat.id);
                notifyChange();
                showToast({ message: '已恢复该分类', durationMs: 2200 });
              } catch (err) {
                hapticWarning();
                showToast({
                  message: err instanceof Error ? err.message : '恢复分类失败',
                  tone: 'warning',
                  durationMs: 4000,
                });
              }
            },
          });
        }
      } catch (err) {
        hapticWarning();
        setNoticeDialog({
          title: cat.isArchived ? '启用失败' : '无法停用',
          message: err instanceof Error ? err.message : '操作失败',
          tone: 'destructive',
          icon: 'alert-circle-outline',
        });
      }
    },
    [db, notifyChange, showToast],
  );

  const handleRequestDelete = useCallback(
    async (cat: Category) => {
      setOpenSwipeId(null);
      const childCount =
        cat.parentId === null
          ? (orderedTreeRef.current.find((n) => n.category.id === cat.id)?.children.length ?? 0)
          : 0;
      const transactionCount = await getCategoryTreeTransactionCount(db, cat.id);
      setDeleteError(null);
      setDeleteTarget({ category: cat, childCount, transactionCount });
    },
    [db],
  );

  const handleConfirmDelete = async (migrateToCategoryId: string | null) => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCategoryWithMigration(db, deleteTarget.category.id, migrateToCategoryId);
      setDeleteTarget(null);
      notifyChange();
      hapticSuccess();
    } catch (err) {
      hapticWarning();
      setDeleteError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <SafeScreen edges={['left', 'right']}>
      <Stack.Screen
        options={{
          title: '分类管理',
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="分类导入与导出"
                onPress={() => {
                  hapticLight();
                  closeAllSwipes();
                  setPortabilityMenuOpen(true);
                }}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.headerIconBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="feather:database" size={19} color={theme.colors.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="新增一级分类"
                onPress={openCreateRoot}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.headerIconBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="add" size={24} color={theme.colors.action} />
              </Pressable>
            </View>
          ),
        }}
      />

      <View
        style={{
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.md,
          paddingBottom: theme.spacing.sm,
          backgroundColor: theme.colors.surface,
        }}
      >
        <SlidingSegmentedControl
          options={CATEGORY_TYPE_OPTIONS}
          value={type}
          onChange={(nextType) => {
            if (nextType === type) return;
            closeAllSwipes();
            setExpandedRootIds({});
            setType(nextType);
          }}
          fullWidth
          height={42}
          shape="pill"
          trackTone="surfaceRaised"
          textSize="sm"
        />
      </View>

      <View
        ref={viewportBoxRef}
        style={styles.flex}
        onLayout={() => {
          measureViewport();
        }}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.flex}
          scrollEnabled={dragState === null}
          scrollEventThrottle={16}
          onScrollBeginDrag={closeAllSwipes}
          onContentSizeChange={(_, h) => setContentHeight(h)}
          onScroll={(e) => setScrollOffsetY(e.nativeEvent.contentOffset.y)}
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.xs,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
          }}
        >
          <View
            style={[
              theme.elevation.card,
              {
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.lg,
                overflow: dragState ? 'visible' : 'hidden',
              },
            ]}
          >
            {orderedTree.map((node, rootIdx) => {
              const root = node.category;
              const isExpanded =
                Boolean(expandedRootIds[root.id]) && dragState?.scope !== 'root';
              const isDraggingThisRoot =
                dragState?.scope === 'root' && dragState.itemId === root.id;
              const rootShift =
                dragState?.scope === 'root' && !root.isArchived
                  ? computeRowShiftOffset(
                      rootIdx,
                      ROOT_DRAG_STRIDE,
                      dragState.fromIndex,
                      dragState.toIndex,
                    )
                  : 0;
              const activeChildrenCount = node.children.filter((c) => !c.isArchived).length;

              return (
                <CategoryRootRow
                  key={root.id}
                  category={root}
                  childCount={node.children.length}
                  expanded={isExpanded}
                  isFirst={rootIdx === 0}
                  isLast={rootIdx === orderedTree.length - 1}
                  showDivider={rootIdx < orderedTree.length - 1}
                  index={rootIdx}
                  activeSiblingCount={activeRootNodes.length}
                  isDraggingThis={isDraggingThisRoot}
                  activeDragTranslateY={isDraggingThisRoot ? activeDragY : undefined}
                  shiftOffsetY={rootShift}
                  anyDragging={dragState !== null}
                  isSwipeOpen={openSwipeId === root.id}
                  onSwipeOpen={(id) => setOpenSwipeId(id)}
                  onSwipeClose={(id) => setOpenSwipeId((prev) => (prev === id ? null : prev))}
                  onToggleExpand={handleToggleExpand}
                  onAddChild={openCreateChild}
                  onEdit={openEdit}
                  onToggleArchive={(cat) => void handleToggleArchive(cat)}
                  onDelete={(cat) => void handleRequestDelete(cat)}
                  onDragStart={handleRootDragStart}
                  onDragMove={handleDragMove}
                  onDragEnd={handleDragEnd}
                >
                  {isExpanded && node.children.length > 0
                    ? node.children.map((child, childIdx) => {
                        const isDraggingThisChild =
                          dragState?.scope === 'child' &&
                          dragState.parentId === root.id &&
                          dragState.itemId === child.id;
                        const childShift =
                          dragState?.scope === 'child' &&
                          dragState.parentId === root.id &&
                          !child.isArchived
                            ? computeRowShiftOffset(
                                childIdx,
                                CHILD_ROW_HEIGHT,
                                dragState.fromIndex,
                                dragState.toIndex,
                              )
                            : 0;

                        return (
                          <CategoryChildRow
                            key={child.id}
                            category={child}
                            parentArchived={root.isArchived}
                            showDivider={childIdx < node.children.length - 1}
                            index={childIdx}
                            activeSiblingCount={activeChildrenCount}
                            isDraggingThis={isDraggingThisChild}
                            activeDragTranslateY={isDraggingThisChild ? activeDragY : undefined}
                            shiftOffsetY={childShift}
                            onEdit={openEdit}
                            onToggleArchive={(cat) => void handleToggleArchive(cat)}
                            onDelete={(cat) => void handleRequestDelete(cat)}
                            onDragStart={handleChildDragStart}
                            onDragMove={handleDragMove}
                            onDragEnd={handleDragEnd}
                          />
                        );
                      })
                    : null}
                </CategoryRootRow>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <CategoryEditorDialog
        visible={editorTarget !== null}
        type={type}
        editingCategory={editorTarget?.editing ?? null}
        parentCategory={editorTarget?.parent ?? null}
        availableRoots={availableRoots}
        editingChildCount={editingChildCount}
        usageCount={editorTarget?.usageCount ?? null}
        recentIcons={recentCategoryIcons}
        saving={editorSaving}
        error={editorError}
        onCancel={() => {
          if (!editorSaving) {
            setEditorTarget(null);
            setEditorError(null);
          }
        }}
        onSave={(vals) => void handleSaveEditor(vals)}
      />

      <CategoryDeleteDialog
        target={deleteTarget}
        allSameTypeCategories={categories}
        loading={deleting}
        error={deleteError}
        onCancel={() => {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        onConfirm={(migrateId) => void handleConfirmDelete(migrateId)}
      />

      <CategoryPortabilityOverlays
        db={db}
        menuOpen={portabilityMenuOpen}
        onCloseMenu={() => setPortabilityMenuOpen(false)}
        onChanged={notifyChange}
        onShowNotice={setNoticeDialog}
      />

      <ConfirmDialog
        visible={noticeDialog !== null}
        title={noticeDialog?.title ?? ''}
        message={noticeDialog?.message ?? ''}
        icon={noticeDialog?.icon ?? 'checkmark-circle-outline'}
        tone={noticeDialog?.tone ?? 'primary'}
        confirmLabel="知道了"
        hideCancel
        onCancel={() => setNoticeDialog(null)}
        onConfirm={() => setNoticeDialog(null)}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerIconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
