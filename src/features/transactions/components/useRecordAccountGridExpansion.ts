/**
 * 记一笔账户「上滑抬升 · 双向原地撑满全输入区」状态机：
 * - 维护统一进度 p∈[0,1]、拖拽起点与弹簧吸附（可从当前 p 打断反向）
 * - 原型弹簧 stiffness 190 / damping 25 / mass 1 / overshootClamping
 * - 松手带入按速度换算的初始进度速度；向下滑动收起与向上滑动展开共用同一套判定
 * - 暴露 active（展开/拖动/收起过程中）与 settledOpen（p=1 稳态）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing } from 'react-native';
import {
  DOCK_BLOOM_REDUCED_MOTION_DURATION,
  DOCK_BLOOM_SPRING,
  dockExpandOnlySpringVelocity,
  dockExpandProgressFromAnyVerticalDrag,
  resolveDockExpandOnlySnap,
} from './record-account-expand-rules';

export interface UseRecordAccountGridExpansionOptions {
  dragDistance: number;
  reducedMotion: boolean;
  onExpansionVisibilityChange?: (visible: boolean) => void;
  externalCloseRef?: { current: (() => void) | null };
}

export function useRecordAccountGridExpansion({
  dragDistance,
  reducedMotion,
  onExpansionVisibilityChange,
  externalCloseRef,
}: UseRecordAccountGridExpansionOptions) {
  const [progress] = useState(() => new Animated.Value(0));
  const progressRef = useRef(0);
  const dragStartRef = useRef(0);
  const draggingRef = useRef(false);
  const animSeqRef = useRef(0);
  const pendingAfterCloseRef = useRef<(() => void) | null>(null);
  const [active, setActive] = useState(false);
  const [settledOpen, setSettledOpen] = useState(false);

  useEffect(() => {
    const listenerId = progress.addListener(({ value }) => {
      progressRef.current = value;
    });
    return () => {
      progress.removeListener(listenerId);
      animSeqRef.current += 1;
      progress.stopAnimation();
      progressRef.current = 0;
    };
  }, [progress]);

  const setActiveState = useCallback((next: boolean) => {
    setActive(next);
  }, []);

  const animateTo = useCallback(
    (target: 0 | 1, initialVelocityP = 0) => {
      animSeqRef.current += 1;
      const seq = animSeqRef.current;
      progress.stopAnimation();
      if (target === 1) {
        setActiveState(true);
      } else {
        setSettledOpen(false);
      }
      const finish = ({ finished }: { finished?: boolean }) => {
        if (seq !== animSeqRef.current || !finished) {
          return;
        }
        if (target === 1) {
          progressRef.current = 1;
          setSettledOpen(true);
          setActiveState(true);
          return;
        }
        progress.setValue(0);
        progressRef.current = 0;
        setSettledOpen(false);
        setActiveState(false);
        const afterClose = pendingAfterCloseRef.current;
        pendingAfterCloseRef.current = null;
        afterClose?.();
      };
      if (reducedMotion) {
        Animated.timing(progress, {
          toValue: target,
          duration: DOCK_BLOOM_REDUCED_MOTION_DURATION,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start(finish);
      } else {
        Animated.spring(progress, {
          toValue: target,
          velocity: initialVelocityP,
          useNativeDriver: false,
          ...DOCK_BLOOM_SPRING,
        }).start(finish);
      }
    },
    [progress, reducedMotion, setActiveState]
  );

  const beginDrag = useCallback(
    (keepSettledOpen = false) => {
      animSeqRef.current += 1;
      progress.stopAnimation();
      draggingRef.current = true;
      dragStartRef.current = progressRef.current;
      if (!keepSettledOpen) {
        setSettledOpen(false);
      }
      setActiveState(true);
    },
    [progress, setActiveState]
  );

  const updateDrag = useCallback(
    (translationY: number) => {
      if (!draggingRef.current) {
        return;
      }
      const next = dockExpandProgressFromAnyVerticalDrag(
        dragStartRef.current,
        translationY,
        dragDistance
      );
      progressRef.current = next;
      progress.setValue(next);
    },
    [dragDistance, progress]
  );

  const endDrag = useCallback(
    (velocityY: number) => {
      if (!draggingRef.current) {
        return;
      }
      draggingRef.current = false;
      const decision = resolveDockExpandOnlySnap(progressRef.current, velocityY);
      animateTo(
        decision.open ? 1 : 0,
        decision.open ? dockExpandOnlySpringVelocity(velocityY, dragDistance) : 0
      );
    },
    [animateTo, dragDistance]
  );

  const closeTray = useCallback(
    (afterClose?: () => void) => {
      draggingRef.current = false;
      pendingAfterCloseRef.current = afterClose ?? null;
      if (progressRef.current <= 0.0001) {
        progress.setValue(0);
        progressRef.current = 0;
        setSettledOpen(false);
        setActiveState(false);
        const pending = pendingAfterCloseRef.current;
        pendingAfterCloseRef.current = null;
        pending?.();
        return;
      }
      setSettledOpen(false);
      animateTo(0);
    },
    [animateTo, progress, setActiveState]
  );

  useEffect(() => {
    if (!active) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeTray();
      return true;
    });
    return () => sub.remove();
  }, [active, closeTray]);

  useEffect(() => {
    onExpansionVisibilityChange?.(active);
  }, [active, onExpansionVisibilityChange]);

  useEffect(() => {
    if (!externalCloseRef) {
      return;
    }
    const handler = () => closeTray();
    externalCloseRef.current = handler;
    return () => {
      if (externalCloseRef.current === handler) {
        externalCloseRef.current = null;
      }
    };
  }, [externalCloseRef, closeTray]);

  return {
    progress,
    active,
    settledOpen,
    beginDrag,
    updateDrag,
    endDrag,
    closeTray,
  };
}
