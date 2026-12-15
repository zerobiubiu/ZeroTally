import { useCallback, useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Animated, type View } from 'react-native';
import type { ScrollView } from 'react-native-gesture-handler';
import type { SqlExecutor } from '../../../db/types';
import { logDebug } from '../../../shared/diagnostics/logger';
import { hapticSelection } from '../../../shared/haptics/haptics';
import {
  computeAutoScrollStep,
  computeCollapsedHeightAbove,
  computeDragTargetIndex,
  computeEffectiveDragOffset,
  moveItemInArray,
} from '../drag-sort-rules';
import { reorderCategories } from '../service';
import type { Category, CategoryTreeNode, CategoryType } from '../types';
import {
  CHILD_PANEL_EXTRA_HEIGHT,
  CHILD_ROW_HEIGHT,
  ROOT_DRAG_STRIDE,
} from './CategoryManageRows';

export interface CategoryDragSortState {
  scope: 'root' | 'child';
  parentId: string | null;
  itemId: string;
  fromIndex: number;
  toIndex: number;
  activeCount: number;
}

export function useCategoryDragSort({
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
}: {
  db: SqlExecutor;
  type: CategoryType;
  orderedTree: readonly CategoryTreeNode[];
  expandedRootIds: Readonly<Record<string, boolean>>;
  setExpandedRootIds: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setCategories: React.Dispatch<React.SetStateAction<Category[]>>;
  setOpenSwipeId: React.Dispatch<React.SetStateAction<string | null>>;
  notifyChange: () => void;
  scrollViewRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  viewportBoxRef: RefObject<ComponentRef<typeof View> | null>;
}) {
  const [dragState, setDragState] = useState<CategoryDragSortState | null>(null);
  const dragStateRef = useRef<CategoryDragSortState | null>(null);

  const viewportTopRef = useRef(0);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const scrollOffsetYRef = useRef(0);
  const dragStartScrollYRef = useRef(0);
  const latestFingerTranslationYRef = useRef(0);
  const latestPointerAbsoluteYRef = useRef(0);
  const autoScrollRafRef = useRef<number | null>(null);
  const lastAutoScrollTsRef = useRef<number | null>(null);
  const [activeDragY] = useState(() => new Animated.Value(0));

  const orderedTreeRef = useRef(orderedTree);
  const expandedRootIdsRef = useRef(expandedRootIds);
  useEffect(() => {
    orderedTreeRef.current = orderedTree;
  }, [orderedTree]);
  useEffect(() => {
    expandedRootIdsRef.current = expandedRootIds;
  }, [expandedRootIds]);

  const measureViewport = useCallback(() => {
    viewportBoxRef.current?.measureInWindow((_x, y, _w, h) => {
      if (h > 0) {
        viewportTopRef.current = y;
        viewportHeightRef.current = h;
      }
    });
  }, [viewportBoxRef]);

  const stopAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
    lastAutoScrollTsRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopAutoScrollLoop();
    };
  }, [stopAutoScrollLoop]);

  const syncDragOffsetAndTarget = useCallback(() => {
    const current = dragStateRef.current;
    if (!current) return;
    const rowStride = current.scope === 'root' ? ROOT_DRAG_STRIDE : CHILD_ROW_HEIGHT;
    const effectiveOffsetY = computeEffectiveDragOffset({
      fingerTranslationY: latestFingerTranslationYRef.current,
      startScrollY: dragStartScrollYRef.current,
      currentScrollY: scrollOffsetYRef.current,
      fromIndex: current.fromIndex,
      activeCount: current.activeCount,
      rowStride,
    });
    activeDragY.setValue(effectiveOffsetY);

    const nextTo = computeDragTargetIndex({
      effectiveOffsetY,
      fromIndex: current.fromIndex,
      activeCount: current.activeCount,
      rowStride,
    });
    if (nextTo !== current.toIndex) {
      hapticSelection();
      const updated = { ...current, toIndex: nextTo };
      dragStateRef.current = updated;
      setDragState(updated);
    }
  }, [activeDragY]);

  const startAutoScrollLoop = useCallback(() => {
    stopAutoScrollLoop();

    const tick = (ts: number) => {
      const current = dragStateRef.current;
      if (!current) {
        stopAutoScrollLoop();
        return;
      }

      const dt = lastAutoScrollTsRef.current !== null ? ts - lastAutoScrollTsRef.current : 16.67;
      lastAutoScrollTsRef.current = ts;

      const maxScrollY = Math.max(0, contentHeightRef.current - viewportHeightRef.current);
      const canScrollUp = current.scope === 'root' ? true : current.toIndex > 0;
      const canScrollDown =
        current.scope === 'root' ? true : current.toIndex < current.activeCount - 1;

      const deltaY = computeAutoScrollStep({
        pointerAbsoluteY: latestPointerAbsoluteYRef.current,
        viewportTop: viewportTopRef.current,
        viewportHeight: viewportHeightRef.current,
        currentScrollY: scrollOffsetYRef.current,
        maxScrollY,
        canScrollUp,
        canScrollDown,
        frameScale: dt / 16.67,
      });

      if (Math.abs(deltaY) > 0.1) {
        const nextScrollY = Math.max(0, Math.min(maxScrollY, scrollOffsetYRef.current + deltaY));
        scrollOffsetYRef.current = nextScrollY;
        scrollViewRef.current?.scrollTo({ y: nextScrollY, animated: false });
        syncDragOffsetAndTarget();
      }

      autoScrollRafRef.current = requestAnimationFrame(tick);
    };

    autoScrollRafRef.current = requestAnimationFrame(tick);
  }, [scrollViewRef, stopAutoScrollLoop, syncDragOffsetAndTarget]);

  const handleRootDragStart = useCallback(
    (rootId: string, fromIndex: number, absoluteY: number) => {
      setOpenSwipeId(null);
      measureViewport();

      const collapsedAbove = computeCollapsedHeightAbove({
        roots: orderedTreeRef.current.map((n) => ({
          id: n.category.id,
          childCount: n.children.length,
        })),
        expandedRootIds: expandedRootIdsRef.current,
        targetIndex: fromIndex,
        childRowHeight: CHILD_ROW_HEIGHT,
        panelVerticalExtra: CHILD_PANEL_EXTRA_HEIGHT,
      });

      setExpandedRootIds({});
      if (collapsedAbove > 0 && scrollOffsetYRef.current > 0) {
        const compensatedScrollY = Math.max(0, scrollOffsetYRef.current - collapsedAbove);
        scrollOffsetYRef.current = compensatedScrollY;
        scrollViewRef.current?.scrollTo({ y: compensatedScrollY, animated: false });
      }

      const activeCount = orderedTreeRef.current.filter((n) => !n.category.isArchived).length;
      const next: CategoryDragSortState = {
        scope: 'root',
        parentId: null,
        itemId: rootId,
        fromIndex,
        toIndex: fromIndex,
        activeCount,
      };
      dragStateRef.current = next;
      dragStartScrollYRef.current = scrollOffsetYRef.current;
      latestFingerTranslationYRef.current = 0;
      latestPointerAbsoluteYRef.current = absoluteY;
      activeDragY.setValue(0);
      setDragState(next);
      startAutoScrollLoop();

      logDebug('categories', 'category_drag_start', '开始拖拽一级分类排序', {
        rootId,
        fromIndex,
        activeCount,
        collapsedAbove,
      });
    },
    [
      activeDragY,
      measureViewport,
      scrollViewRef,
      setExpandedRootIds,
      setOpenSwipeId,
      startAutoScrollLoop,
    ],
  );

  const handleChildDragStart = useCallback(
    (parentId: string, childId: string, fromIndex: number, absoluteY: number) => {
      setOpenSwipeId(null);
      measureViewport();
      const parentNode = orderedTreeRef.current.find((n) => n.category.id === parentId);
      const activeCount = parentNode
        ? parentNode.children.filter((c) => !c.isArchived).length
        : 0;
      const next: CategoryDragSortState = {
        scope: 'child',
        parentId,
        itemId: childId,
        fromIndex,
        toIndex: fromIndex,
        activeCount,
      };
      dragStateRef.current = next;
      dragStartScrollYRef.current = scrollOffsetYRef.current;
      latestFingerTranslationYRef.current = 0;
      latestPointerAbsoluteYRef.current = absoluteY;
      activeDragY.setValue(0);
      setDragState(next);
      startAutoScrollLoop();
    },
    [activeDragY, measureViewport, setOpenSwipeId, startAutoScrollLoop],
  );

  const handleDragMove = useCallback(
    (translationY: number, absoluteY: number) => {
      if (!dragStateRef.current) return;
      latestFingerTranslationYRef.current = translationY;
      latestPointerAbsoluteYRef.current = absoluteY;
      syncDragOffsetAndTarget();
    },
    [syncDragOffsetAndTarget],
  );

  const handleDragEnd = useCallback(() => {
    stopAutoScrollLoop();
    const current = dragStateRef.current;
    dragStateRef.current = null;
    activeDragY.setValue(0);
    setDragState(null);

    if (!current || current.fromIndex === current.toIndex) return;

    if (current.scope === 'root') {
      const activeRoots = orderedTreeRef.current
        .filter((n) => !n.category.isArchived)
        .map((n) => n.category);
      const reordered = moveItemInArray(activeRoots, current.fromIndex, current.toIndex);
      const orderedIds = reordered.map((c) => c.id);
      setCategories((prev) => {
        const orderMap = new Map(orderedIds.map((id, i) => [id, (i + 1) * 10]));
        return prev.map((c) => (orderMap.has(c.id) ? { ...c, sortOrder: orderMap.get(c.id)! } : c));
      });
      void reorderCategories(db, type, null, orderedIds).then(() => {
        notifyChange();
      });
    } else if (current.parentId) {
      const parentNode = orderedTreeRef.current.find((n) => n.category.id === current.parentId);
      if (!parentNode) return;
      const activeChildren = parentNode.children.filter((c) => !c.isArchived);
      const reordered = moveItemInArray(activeChildren, current.fromIndex, current.toIndex);
      const orderedIds = reordered.map((c) => c.id);
      setCategories((prev) => {
        const orderMap = new Map(orderedIds.map((id, i) => [id, (i + 1) * 10]));
        return prev.map((c) => (orderMap.has(c.id) ? { ...c, sortOrder: orderMap.get(c.id)! } : c));
      });
      void reorderCategories(db, type, current.parentId, orderedIds).then(() => {
        notifyChange();
      });
    }
  }, [activeDragY, db, notifyChange, setCategories, stopAutoScrollLoop, type]);

  return {
    dragState,
    activeDragY,
    measureViewport,
    setContentHeight: (h: number) => {
      contentHeightRef.current = h;
    },
    setScrollOffsetY: (y: number) => {
      scrollOffsetYRef.current = y;
    },
    handleRootDragStart,
    handleChildDragStart,
    handleDragMove,
    handleDragEnd,
  };
}
