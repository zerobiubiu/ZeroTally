import { useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { hapticDrop, hapticPickup, hapticSelection } from '../../../shared/haptics/haptics';
import {
  ROW_STRIDE,
  isQuickDeleteBadgeHit,
  quickGridEdgePage,
  quickGridIndex,
  quickGridPosition,
  type QuickGridLayout,
} from '../grid-rules';

interface DragSession {
  mode: 'drag';
  from: number;
  to: number;
  page: number;
  startPage: number;
  draggable: boolean;
  activated: boolean;
  offsetX: number;
  offsetY: number;
  x: number;
  y: number;
  edgePage: number;
}

interface PageSession {
  mode: 'page';
  startPage: number;
}

type ActiveSession = DragSession | PageSession;

export interface QuickGridDragView {
  from: number;
  to: number;
  phase: 'pressed' | 'dragging' | 'settling';
}

interface Params {
  layout: QuickGridLayout;
  count: number;
  page: number;
  pageCount: number;
  enabled: boolean;
  reducedMotion: boolean;
  trackTranslateX: Animated.Value;
  onPage: (page: number, velocityX?: number) => void;
  onMove: (from: number, to: number) => void;
}

const EDGE_RESISTANCE = 0.22;

/**
 * 编辑态统一手势（对齐 Apple HIG 直接操纵与物理落座反馈）：
 * - 起手命中右上角红色减号热区：让位给子按钮点击删除，不浮起不震动；
 * - 起手命中卡片主体：立刻触发弹性浮起（lift 0→1）与清脆抓起触感，无需先拖一段距离；
 * - 拖动越过槽位：实时咔嗒刻度震动并驱动其他卡片让位，停靠左右边缘 480ms 自动翻页；
 * - 松手（或纯按下未拖动）：浮层卡片阻尼吸附落座并缩回 1.0，未拖动绝不提交排序；
 * - 起手在空白处：多页时支持左右跟手翻页。
 */
export function useQuickGridDrag({
  layout,
  count,
  page,
  pageCount,
  enabled,
  reducedMotion,
  trackTranslateX,
  onPage,
  onMove,
}: Params) {
  const [floating] = useState(() => new Animated.ValueXY());
  const [lift] = useState(() => new Animated.Value(0));
  const [dragView, setDragView] = useState<QuickGridDragView | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);
  const edgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTokenRef = useRef(0);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const layoutRef = useRef(layout);
  const countRef = useRef(count);
  const pageRef = useRef(page);
  const pageCountRef = useRef(pageCount);
  const reducedMotionRef = useRef(reducedMotion);
  const onPageRef = useRef(onPage);
  const onMoveRef = useRef(onMove);

  useEffect(() => {
    layoutRef.current = layout;
    countRef.current = count;
    pageRef.current = page;
    pageCountRef.current = pageCount;
    reducedMotionRef.current = reducedMotion;
    onPageRef.current = onPage;
    onMoveRef.current = onMove;
  }, [count, layout, onMove, onPage, page, pageCount, reducedMotion]);

  function stopPaging() {
    if (edgeTimerRef.current !== null) {
      clearTimeout(edgeTimerRef.current);
      edgeTimerRef.current = null;
    }
  }

  function stopAnimations() {
    settleTokenRef.current += 1;
    if (activeAnimRef.current) {
      activeAnimRef.current.stop();
      activeAnimRef.current = null;
    }
  }

  useEffect(
    () => () => {
      stopPaging();
      stopAnimations();
    },
    []
  );

  function localPos(index: number, refPage: number) {
    const curLayout = layoutRef.current;
    const abs = quickGridPosition(curLayout, index);
    return { x: abs.x - refPage * curLayout.width, y: abs.y };
  }

  function runLiftUp() {
    stopAnimations();
    if (reducedMotionRef.current) {
      lift.setValue(1);
      return;
    }
    const anim = Animated.spring(lift, {
      toValue: 1,
      useNativeDriver: true,
      stiffness: 440,
      damping: 26,
      mass: 0.65,
    });
    activeAnimRef.current = anim;
    anim.start(({ finished }) => {
      if (finished && activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
    });
  }

  function settleTo(targetLocalX: number, targetLocalY: number, slotIndex: number) {
    stopAnimations();
    const token = settleTokenRef.current;
    setDragView({ from: slotIndex, to: slotIndex, phase: 'settling' });

    if (reducedMotionRef.current) {
      floating.setValue({ x: targetLocalX, y: targetLocalY });
      lift.setValue(0);
      setDragView(null);
      return;
    }

    const anim = Animated.parallel([
      Animated.spring(floating.x, {
        toValue: targetLocalX,
        useNativeDriver: true,
        stiffness: 400,
        damping: 32,
        mass: 0.72,
      }),
      Animated.spring(floating.y, {
        toValue: targetLocalY,
        useNativeDriver: true,
        stiffness: 400,
        damping: 32,
        mass: 0.72,
      }),
      Animated.spring(lift, {
        toValue: 0,
        useNativeDriver: true,
        stiffness: 380,
        damping: 28,
        mass: 0.7,
      }),
    ]);
    activeAnimRef.current = anim;
    anim.start(() => {
      if (settleTokenRef.current === token) {
        activeAnimRef.current = null;
        setDragView(null);
      }
    });
  }

  function updateTarget(drag: DragSession) {
    const curLayout = layoutRef.current;
    const curCount = countRef.current;
    const curPageCount = pageCountRef.current;
    const to = quickGridIndex(curLayout, drag.page, curCount, drag.x, drag.y, 'drop');
    if (to !== null && drag.to !== to) {
      if (drag.activated) {
        hapticSelection();
      }
      drag.to = to;
      setDragView({ from: drag.from, to, phase: 'dragging' });
    }
    const edgePage = quickGridEdgePage(drag.x, curLayout.width, drag.page, curPageCount);
    if (edgePage === drag.edgePage) {
      return;
    }
    stopPaging();
    drag.edgePage = edgePage;
    if (edgePage === drag.page) {
      return;
    }
    edgeTimerRef.current = setTimeout(() => {
      edgeTimerRef.current = null;
      const active = sessionRef.current;
      if (!active || active.mode !== 'drag') {
        return;
      }
      active.page = edgePage;
      hapticSelection();
      onPageRef.current(edgePage);
      updateTarget(active);
    }, 480);
  }

  function followDrag(drag: DragSession, x: number, y: number) {
    const curLayout = layoutRef.current;
    drag.x = x;
    drag.y = y;
    const maxY = curLayout.top + 2 * ROW_STRIDE;
    floating.setValue({
      x: Math.max(-8, Math.min(curLayout.width - curLayout.cardWidth + 8, x - drag.offsetX)),
      y: Math.max(-4, Math.min(maxY + 8, y - drag.offsetY)),
    });
    updateTarget(drag);
  }

  function releaseDragSession(drag: DragSession, commit: boolean) {
    stopPaging();
    sessionRef.current = null;
    const moved = commit && drag.draggable && drag.activated && drag.to !== drag.from;
    if (moved) {
      const dest = localPos(drag.to, drag.page);
      hapticDrop();
      onMoveRef.current(drag.from, drag.to);
      settleTo(dest.x, dest.y, drag.to);
      return;
    }
    const origin = localPos(drag.from, drag.page);
    if (drag.activated && !commit) {
      hapticDrop();
    }
    settleTo(origin.x, origin.y, drag.from);
  }

  const pan = usePanGesture({
    enabled,
    disableReanimated: true,
    runOnJS: true,
    minDistance: 6,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    onBegin: ({ x, y }) => {
      stopPaging();
      stopAnimations();
      const curLayout = layoutRef.current;
      const curCount = countRef.current;
      const curPage = pageRef.current;
      // 点击红色减号热区时不进入浮起/拖拽，确保删除按钮 100% 干净响应
      if (isQuickDeleteBadgeHit(curLayout, curPage, curCount, x, y)) {
        sessionRef.current = null;
        setDragView(null);
        lift.setValue(0);
        return;
      }
      const from = quickGridIndex(curLayout, curPage, curCount, x, y, 'start');
      if (from !== null) {
        const originLocal = localPos(from, curPage);
        sessionRef.current = {
          mode: 'drag',
          from,
          to: from,
          page: curPage,
          startPage: curPage,
          edgePage: curPage,
          draggable: curCount > 1,
          activated: false,
          x,
          y,
          offsetX: x - originLocal.x,
          offsetY: y - originLocal.y,
        };
        // 按下即浮起 + 清脆抓起震动（无需等拖动超过 minDistance）
        floating.setValue(originLocal);
        lift.setValue(0);
        setDragView({ from, to: from, phase: 'pressed' });
        hapticPickup();
        runLiftUp();
        return;
      }
      setDragView(null);
      lift.setValue(0);
      if (pageCountRef.current > 1) {
        sessionRef.current = { mode: 'page', startPage: curPage };
        return;
      }
      sessionRef.current = null;
    },
    onActivate: (event) => {
      const active = sessionRef.current;
      if (!active || active.mode !== 'drag' || !active.draggable) {
        return;
      }
      active.activated = true;
      setDragView({ from: active.from, to: active.to, phase: 'dragging' });
      followDrag(active, event.x, event.y);
    },
    onUpdate: (event) => {
      const active = sessionRef.current;
      if (!active) {
        return;
      }
      if (active.mode === 'drag') {
        if (!active.draggable || !active.activated) {
          return;
        }
        followDrag(active, event.x, event.y);
        return;
      }
      const w = Math.max(1, layoutRef.current.width);
      const base = -active.startPage * w;
      const minX = -(pageCountRef.current - 1) * w;
      const raw = base + event.translationX;
      if (raw > 0) {
        trackTranslateX.setValue(raw * EDGE_RESISTANCE);
      } else if (raw < minX) {
        trackTranslateX.setValue(minX + (raw - minX) * EDGE_RESISTANCE);
      } else {
        trackTranslateX.setValue(raw);
      }
    },
    onDeactivate: (event) => {
      const active = sessionRef.current;
      if (!active) {
        return;
      }
      if (active.mode === 'drag') {
        if (!event.canceled && active.draggable && active.activated) {
          followDrag(active, event.x, event.y);
        }
        releaseDragSession(active, !event.canceled);
        return;
      }
      sessionRef.current = null;
      if (event.canceled) {
        onPageRef.current(active.startPage);
        return;
      }
      const w = Math.max(1, layoutRef.current.width);
      const maxIdx = Math.max(0, pageCountRef.current - 1);
      const projected = event.translationX + event.velocityX * 0.14;
      let target = active.startPage;
      if (projected < -w * 0.22 && target < maxIdx) {
        target += 1;
      } else if (projected > w * 0.22 && target > 0) {
        target -= 1;
      }
      onPageRef.current(target, event.velocityX);
    },
    onFinalize: () => {
      const active = sessionRef.current;
      if (!active) {
        return;
      }
      if (active.mode === 'drag') {
        // 按住卡片未拖动直接抬手时，onDeactivate 不会触发，必须在这里平滑回落复原
        releaseDragSession(active, false);
      } else {
        sessionRef.current = null;
        onPageRef.current(active.startPage);
      }
    },
  });

  return { pan, floating, lift, dragView };
}
