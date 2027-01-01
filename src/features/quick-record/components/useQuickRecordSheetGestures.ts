/**
 * 快捷记账面板手势与动效 Hook：
 * - 管理半屏浮窗进场/退场进度、二次上拉展开完整记一笔、横向 2×3 网格分页与 Android 硬件返回键
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Keyboard } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { hapticLight, hapticSelection } from '../../../shared/haptics/haptics';
import { MOTION_DURATION } from '../../../shared/motion/presets';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';

const MAX_PULL_UP_LIFT = 112;
const EXPAND_HINT_THRESHOLD = 52;
const EDGE_RESISTANCE = 0.22;

export interface UseQuickRecordSheetGesturesParams {
  open: boolean;
  pullingOpen: boolean;
  pullProgress?: Animated.Value;
  gridSheetHeight: number;
  windowWidth: number;
  pageCount: number;
  hasMultiplePages: boolean;
  editing: boolean;
  isScrubbing: boolean;
  onClose: () => void;
  onExpandFullRecord: () => void;
  onDismissEditor: () => void;
  onCloseAnimationFinished: () => void;
}

export function useQuickRecordSheetGestures({
  open,
  pullingOpen,
  pullProgress,
  gridSheetHeight,
  windowWidth,
  pageCount,
  hasMultiplePages,
  editing,
  isScrubbing,
  onClose,
  onExpandFullRecord,
  onDismissEditor,
  onCloseAnimationFinished,
}: UseQuickRecordSheetGesturesParams) {
  const reducedMotion = useReducedMotion();
  const shouldShow = open || pullingOpen;

  const [mounted, setMounted] = useState(shouldShow);
  if (shouldShow && !mounted) {
    setMounted(true);
  }

  const [internalProgress] = useState(() => new Animated.Value(open ? 1 : 0));
  const progress = pullProgress ?? internalProgress;
  const [expandLiftY] = useState(() => new Animated.Value(0));
  const [pagerTranslateX] = useState(() => new Animated.Value(0));

  const [readyToExpandFull, setReadyToExpandFull] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const clampedPageIndex = Math.min(pageIndex, pageCount - 1);

  const openRef = useRef(open);
  const pullingOpenRef = useRef(pullingOpen);
  const sheetHeightRef = useRef(gridSheetHeight);
  const windowWidthRef = useRef(windowWidth);
  const pageIndexRef = useRef(clampedPageIndex);
  const pageCountRef = useRef(pageCount);
  const editingRef = useRef(editing);
  const draggingVerticalRef = useRef(false);
  const draggingHorizontalRef = useRef(false);
  const expandHintFiredRef = useRef(false);
  const springTargetPageRef = useRef<number | null>(null);
  const lastSyncedWidthRef = useRef(windowWidth);
  const onCloseAnimationFinishedRef = useRef(onCloseAnimationFinished);
  const onDismissEditorRef = useRef(onDismissEditor);

  useEffect(() => {
    openRef.current = open;
    pullingOpenRef.current = pullingOpen;
    sheetHeightRef.current = gridSheetHeight;
    windowWidthRef.current = windowWidth;
    pageIndexRef.current = clampedPageIndex;
    pageCountRef.current = pageCount;
    editingRef.current = editing;
    onCloseAnimationFinishedRef.current = onCloseAnimationFinished;
    onDismissEditorRef.current = onDismissEditor;
  }, [
    clampedPageIndex,
    editing,
    gridSheetHeight,
    onCloseAnimationFinished,
    onDismissEditor,
    open,
    pageCount,
    pullingOpen,
    windowWidth,
  ]);

  useEffect(() => {
    if (draggingHorizontalRef.current) {
      return;
    }
    const widthChanged = windowWidth !== lastSyncedWidthRef.current;
    // springToPage 触发的页码变更由其自身弹簧/定时动画驱动，避免 setValue 打断成硬切跳页
    if (!widthChanged && springTargetPageRef.current === clampedPageIndex) {
      return;
    }
    lastSyncedWidthRef.current = windowWidth;
    springTargetPageRef.current = null;
    pagerTranslateX.setValue(-clampedPageIndex * windowWidth);
  }, [clampedPageIndex, pagerTranslateX, windowWidth]);

  // 控制半屏进场与收起动画
  useEffect(() => {
    if (!mounted || pullingOpen) {
      return;
    }

    if (open) {
      expandLiftY.setValue(0);
      if (reducedMotion) {
        Animated.timing(progress, {
          toValue: 1,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start();
      } else {
        Animated.spring(progress, {
          toValue: 1,
          useNativeDriver: true,
          stiffness: 300,
          damping: 30,
          mass: 0.9,
        }).start();
      }
    } else {
      Keyboard.dismiss();
      const closeDuration = reducedMotion ? MOTION_DURATION.reduced : 190;
      Animated.parallel([
        Animated.timing(progress, {
          toValue: 0,
          duration: closeDuration,
          easing: reducedMotion ? Easing.linear : Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(expandLiftY, {
          toValue: 0,
          duration: reducedMotion ? MOTION_DURATION.reduced : 160,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && !openRef.current && !pullingOpenRef.current) {
          onCloseAnimationFinishedRef.current();
          setMounted(false);
          setReadyToExpandFull(false);
          springTargetPageRef.current = null;
          setPageIndex(0);
        }
      });
    }
  }, [expandLiftY, mounted, open, progress, pullingOpen, reducedMotion]);

  // Android 硬件返回键：编辑态先退回网格态，网格态则关闭半屏窗
  useEffect(() => {
    if (!open) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      hapticLight();
      if (editingRef.current) {
        Keyboard.dismiss();
        onDismissEditorRef.current();
      } else {
        onClose();
      }
      return true;
    });
    return () => {
      sub.remove();
    };
  }, [onClose, open]);

  const triggerExpandFull = useCallback(() => {
    Keyboard.dismiss();
    hapticLight();
    expandHintFiredRef.current = false;
    setReadyToExpandFull(false);
    onDismissEditorRef.current();
    expandLiftY.setValue(0);
    onExpandFullRecord();
  }, [expandLiftY, onExpandFullRecord]);

  const springToPage = useCallback(
    (targetPage: number, velocityPxPerSec = 0) => {
      const clamped = Math.max(0, Math.min(pageCountRef.current - 1, targetPage));
      const changed = clamped !== pageIndexRef.current;
      pageIndexRef.current = clamped;
      springTargetPageRef.current = clamped;
      setPageIndex(clamped);
      if (changed) {
        hapticSelection();
      }
      const clampedVel = Math.max(-3, Math.min(3, velocityPxPerSec / 1000));
      if (reducedMotion) {
        Animated.timing(pagerTranslateX, {
          toValue: -clamped * windowWidthRef.current,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start();
        return;
      }
      Animated.spring(pagerTranslateX, {
        toValue: -clamped * windowWidthRef.current,
        useNativeDriver: true,
        stiffness: 300,
        damping: 30,
        mass: 0.85,
        velocity: clampedVel,
      }).start();
    },
    [pagerTranslateX, reducedMotion]
  );

  // 网格态全区竖向手势：面板任意位置向下滑关，向上滑二次展开完整记一笔
  const gridVerticalPanGesture = usePanGesture({
    enabled: open && !editing && !isScrubbing,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: [-10, 10],
    failOffsetX: [-14, 14],
    onActivate: () => {
      draggingVerticalRef.current = true;
      expandHintFiredRef.current = false;
    },
    onUpdate: (event) => {
      if (!draggingVerticalRef.current) {
        return;
      }
      const h = Math.max(1, sheetHeightRef.current);
      if (event.translationY >= 0) {
        expandLiftY.setValue(0);
        if (expandHintFiredRef.current) {
          expandHintFiredRef.current = false;
          setReadyToExpandFull(false);
        }
        const nextProgress = Math.max(0, 1 - event.translationY / h);
        progress.setValue(nextProgress);
      } else {
        progress.setValue(1);
        const lift = Math.min(MAX_PULL_UP_LIFT, Math.abs(event.translationY) * 0.72);
        expandLiftY.setValue(-lift);
        const reached = lift >= EXPAND_HINT_THRESHOLD;
        if (reached && !expandHintFiredRef.current) {
          expandHintFiredRef.current = true;
          hapticSelection();
          setReadyToExpandFull(true);
        } else if (!reached && expandHintFiredRef.current) {
          expandHintFiredRef.current = false;
          setReadyToExpandFull(false);
        }
      }
    },
    onDeactivate: (event) => {
      if (!draggingVerticalRef.current) {
        return;
      }
      draggingVerticalRef.current = false;
      const h = Math.max(1, sheetHeightRef.current);

      if (event.translationY > 0) {
        const projectedDown = event.translationY + event.velocityY * 0.14;
        if (projectedDown > h * 0.22 || (event.velocityY > 620 && event.translationY > 24)) {
          hapticLight();
          onClose();
          return;
        }
        if (reducedMotion) {
          Animated.timing(progress, {
            toValue: 1,
            duration: MOTION_DURATION.reduced,
            useNativeDriver: true,
          }).start();
        } else {
          Animated.spring(progress, {
            toValue: 1,
            useNativeDriver: true,
            stiffness: 300,
            damping: 30,
            mass: 0.9,
          }).start();
        }
        return;
      }

      const upDistance = -event.translationY;
      const projectedUp = upDistance - event.velocityY * 0.12;
      if (projectedUp > 74 || (event.velocityY < -620 && upDistance > 22)) {
        triggerExpandFull();
        return;
      }

      expandHintFiredRef.current = false;
      setReadyToExpandFull(false);
      if (reducedMotion) {
        Animated.timing(expandLiftY, {
          toValue: 0,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start();
      } else {
        Animated.spring(expandLiftY, {
          toValue: 0,
          useNativeDriver: true,
          stiffness: 320,
          damping: 30,
          mass: 0.9,
        }).start();
      }
    },
    onFinalize: () => {
      if (draggingVerticalRef.current) {
        draggingVerticalRef.current = false;
        expandHintFiredRef.current = false;
        setReadyToExpandFull(false);
        const target = openRef.current ? 1 : 0;
        if (reducedMotion) {
          Animated.parallel([
            Animated.timing(progress, {
              toValue: target,
              duration: MOTION_DURATION.reduced,
              useNativeDriver: true,
            }),
            Animated.timing(expandLiftY, {
              toValue: 0,
              duration: MOTION_DURATION.reduced,
              useNativeDriver: true,
            }),
          ]).start();
        } else {
          Animated.parallel([
            Animated.spring(progress, {
              toValue: target,
              useNativeDriver: true,
              stiffness: 300,
              damping: 30,
              mass: 0.9,
            }),
            Animated.spring(expandLiftY, {
              toValue: 0,
              useNativeDriver: true,
              stiffness: 320,
              damping: 30,
              mass: 0.9,
            }),
          ]).start();
        }
      }
    },
  });

  // 快捷选项横向分页手势：与整窗竖向手势正交隔离，单卡微调时暂停
  const horizontalPagerGesture = usePanGesture({
    enabled: open && !editing && !isScrubbing && hasMultiplePages,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-10, 10],
    failOffsetY: [-14, 14],
    onActivate: () => {
      draggingHorizontalRef.current = true;
    },
    onUpdate: (event) => {
      if (!draggingHorizontalRef.current) {
        return;
      }
      const w = Math.max(1, windowWidthRef.current);
      const base = -pageIndexRef.current * w;
      const minX = -(pageCountRef.current - 1) * w;
      const raw = base + event.translationX;
      let next: number;
      if (raw > 0) {
        next = raw * EDGE_RESISTANCE;
      } else if (raw < minX) {
        next = minX + (raw - minX) * EDGE_RESISTANCE;
      } else {
        next = raw;
      }
      pagerTranslateX.setValue(next);
    },
    onDeactivate: (event) => {
      if (!draggingHorizontalRef.current) {
        return;
      }
      draggingHorizontalRef.current = false;
      const w = Math.max(1, windowWidthRef.current);
      const current = pageIndexRef.current;
      const maxIdx = Math.max(0, pageCountRef.current - 1);
      const projected = event.translationX + event.velocityX * 0.14;

      let target = current;
      if (projected < -w * 0.22 && current < maxIdx) {
        target = current + 1;
      } else if (projected > w * 0.22 && current > 0) {
        target = current - 1;
      }
      springToPage(target, event.velocityX);
    },
    onFinalize: () => {
      if (draggingHorizontalRef.current) {
        draggingHorizontalRef.current = false;
        springToPage(pageIndexRef.current);
      }
    },
  });

  return {
    mounted,
    progress,
    expandLiftY,
    pagerTranslateX,
    readyToExpandFull,
    clampedPageIndex,
    triggerExpandFull,
    springToPage,
    gridVerticalPanGesture,
    horizontalPagerGesture,
  };
}
