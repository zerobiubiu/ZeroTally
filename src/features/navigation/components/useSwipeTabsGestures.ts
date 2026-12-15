import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated } from 'react-native';
import { useCompetingGestures, usePanGesture } from 'react-native-gesture-handler';
import { hapticLight, hapticMedium, hapticSelection } from '../../../shared/haptics/haptics';

const EDGE_RESISTANCE = 0.2;

export interface DrawerGestureBridgeValue {
  drawerProgress: Animated.Value;
  startDrawerPull: () => void;
  endDrawerPull: () => void;
  isQuickSheetOpen: boolean;
  quickProgress: Animated.Value;
  startQuickPull: () => void;
  endQuickPull: () => void;
  openQuickSheet: () => void;
  isRadialOpen: boolean;
  isAccountDragging: boolean;
  radialItemsCount: number;
  startRadialMenu: () => void;
  updateRadialSelection: (dx: number, dy: number) => void;
  finishRadialMenu: (commit: boolean) => void;
}

export function useSwipeTabsGestures({
  activeIndex,
  maxIndex,
  windowWidth,
  drawerWidth,
  quickSheetHeight,
  routes,
  isDrawerOpen,
  openDrawer,
  drawerBridge,
  onNavigateRouteName,
}: {
  activeIndex: number;
  maxIndex: number;
  windowWidth: number;
  drawerWidth: number;
  quickSheetHeight: number;
  routes: readonly { key: string; name: string }[];
  isDrawerOpen: boolean;
  openDrawer: () => void;
  drawerBridge: DrawerGestureBridgeValue | null;
  onNavigateRouteName: (routeName: string) => void;
}) {
  const isQuickSheetOpen = drawerBridge?.isQuickSheetOpen ?? false;
  const isRadialOpen = drawerBridge?.isRadialOpen ?? false;
  const isAccountDragging = drawerBridge?.isAccountDragging ?? false;

  const [translateX] = useState(() => new Animated.Value(-activeIndex * windowWidth));
  const activeIndexRef = useRef(activeIndex);
  const animatedTargetIndexRef = useRef(activeIndex);
  const windowWidthRef = useRef(windowWidth);
  const drawerWidthRef = useRef(drawerWidth);
  const quickSheetHeightRef = useRef(quickSheetHeight);
  const maxIndexRef = useRef(maxIndex);
  const routesRef = useRef(routes);
  const isDraggingRef = useRef(false);
  const isPullingDrawerRef = useRef(false);
  const isPullingQuickRef = useRef(false);
  const isRadialDraggingRef = useRef(false);
  const suppressFabTapRef = useRef(false);

  useEffect(() => {
    activeIndexRef.current = activeIndex;
    maxIndexRef.current = maxIndex;
    routesRef.current = routes;
    drawerWidthRef.current = drawerWidth;
    quickSheetHeightRef.current = quickSheetHeight;
  }, [activeIndex, drawerWidth, maxIndex, quickSheetHeight, routes]);

  const springToIndex = useCallback(
    (targetIndex: number, velocityPxPerSec = 0) => {
      animatedTargetIndexRef.current = targetIndex;
      const clampedVelocity = Math.max(-3, Math.min(3, velocityPxPerSec / 1000));
      Animated.spring(translateX, {
        toValue: -targetIndex * windowWidthRef.current,
        useNativeDriver: true,
        stiffness: 260,
        damping: 28,
        mass: 0.9,
        velocity: clampedVelocity,
      }).start();
    },
    [translateX],
  );

  useEffect(() => {
    if (windowWidthRef.current !== windowWidth) {
      windowWidthRef.current = windowWidth;
      animatedTargetIndexRef.current = activeIndex;
      translateX.setValue(-activeIndex * windowWidth);
      return;
    }
    if (animatedTargetIndexRef.current !== activeIndex) {
      springToIndex(activeIndex);
    }
  }, [activeIndex, springToIndex, translateX, windowWidth]);

  const navigateToIndex = useCallback(
    (targetIndex: number, velocityPxPerSec = 0) => {
      const targetRoute = routesRef.current[targetIndex];
      if (!targetRoute) return;
      springToIndex(targetIndex, velocityPxPerSec);
      if (targetIndex !== activeIndexRef.current) {
        hapticSelection();
        onNavigateRouteName(targetRoute.name);
      }
    },
    [onNavigateRouteName, springToIndex],
  );

  const pagerPanGesture = usePanGesture({
    enabled: !isDrawerOpen && !isQuickSheetOpen && !isRadialOpen && !isAccountDragging,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-14, 14],
    failOffsetY: [-22, 22],
    onActivate: () => {
      isDraggingRef.current = true;
      isPullingDrawerRef.current = false;
    },
    onUpdate: (event) => {
      const width = windowWidthRef.current;
      const base = -activeIndexRef.current * width;
      const minX = -maxIndexRef.current * width;
      const raw = base + event.translationX;

      if (activeIndexRef.current === 0 && raw > 0 && drawerBridge) {
        if (!isPullingDrawerRef.current) {
          isPullingDrawerRef.current = true;
          drawerBridge.startDrawerPull();
        }
        translateX.setValue(0);
        const progress = Math.min(1, raw / Math.max(1, drawerWidthRef.current));
        drawerBridge.drawerProgress.setValue(progress);
        return;
      }

      if (isPullingDrawerRef.current && drawerBridge) {
        drawerBridge.drawerProgress.setValue(0);
      }

      const next =
        raw > 0
          ? raw * EDGE_RESISTANCE
          : raw < minX
            ? minX + (raw - minX) * EDGE_RESISTANCE
            : raw;
      translateX.setValue(next);
    },
    onDeactivate: (event) => {
      isDraggingRef.current = false;

      if (isPullingDrawerRef.current && drawerBridge) {
        isPullingDrawerRef.current = false;
        const dWidth = Math.max(1, drawerWidthRef.current);
        const projected = event.translationX + event.velocityX * 0.14;
        const shouldOpen =
          event.translationX > 0 &&
          (projected > dWidth * 0.24 || (event.velocityX > 650 && event.translationX > 24));

        if (shouldOpen) {
          hapticLight();
          openDrawer();
        }
        drawerBridge.endDrawerPull();
        if (event.translationX >= 0) {
          springToIndex(0);
          return;
        }
      }

      const width = windowWidthRef.current;
      const current = activeIndexRef.current;
      const maxIdx = maxIndexRef.current;
      const projectedDelta = event.translationX + event.velocityX * 0.16;

      let target = current;
      if (projectedDelta < -width * 0.22 && current < maxIdx) {
        target = current + 1;
      } else if (projectedDelta > width * 0.22 && current > 0) {
        target = current - 1;
      }
      navigateToIndex(target, event.velocityX);
    },
    onFinalize: () => {
      if (isPullingDrawerRef.current && drawerBridge) {
        isPullingDrawerRef.current = false;
        drawerBridge.endDrawerPull();
      }
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        springToIndex(activeIndexRef.current);
      }
    },
  });

  const bottomBarPullUpGesture = usePanGesture({
    enabled:
      !isDrawerOpen &&
      !isQuickSheetOpen &&
      !isRadialOpen &&
      !isAccountDragging &&
      Boolean(drawerBridge),
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: [-14, 9999],
    failOffsetX: [-12, 12],
    onActivate: () => {
      if (!drawerBridge) return;
      isPullingQuickRef.current = true;
      drawerBridge.quickProgress.setValue(0);
      drawerBridge.startQuickPull();
    },
    onUpdate: (event) => {
      if (!isPullingQuickRef.current || !drawerBridge) return;
      const h = Math.max(1, quickSheetHeightRef.current);
      const upDistance = Math.max(0, -event.translationY);
      drawerBridge.quickProgress.setValue(Math.min(1, upDistance / h));
    },
    onDeactivate: (event) => {
      if (!isPullingQuickRef.current || !drawerBridge) return;
      isPullingQuickRef.current = false;
      const h = Math.max(1, quickSheetHeightRef.current);
      const upDistance = -event.translationY;
      const projectedUp = upDistance - event.velocityY * 0.14;
      const shouldOpen =
        upDistance > 0 &&
        (projectedUp > h * 0.16 || (event.velocityY < -420 && upDistance > 14));

      if (shouldOpen) {
        hapticLight();
        drawerBridge.openQuickSheet();
      }
      drawerBridge.endQuickPull();
    },
    onFinalize: () => {
      if (isPullingQuickRef.current && drawerBridge) {
        isPullingQuickRef.current = false;
        drawerBridge.endQuickPull();
      }
    },
  });

  const bottomBarHorizontalGesture = usePanGesture({
    enabled: !isDrawerOpen && !isQuickSheetOpen && !isRadialOpen && !isAccountDragging,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetX: [-12, 12],
    failOffsetY: [-14, 14],
    onActivate: () => {
      isDraggingRef.current = true;
      isPullingDrawerRef.current = false;
    },
    onUpdate: (event) => {
      const width = windowWidthRef.current;
      const base = -activeIndexRef.current * width;
      const minX = -maxIndexRef.current * width;
      const raw = base + event.translationX;
      const next =
        raw > 0
          ? raw * EDGE_RESISTANCE
          : raw < minX
            ? minX + (raw - minX) * EDGE_RESISTANCE
            : raw;
      translateX.setValue(next);
    },
    onDeactivate: (event) => {
      isDraggingRef.current = false;
      const width = windowWidthRef.current;
      const current = activeIndexRef.current;
      const maxIdx = maxIndexRef.current;
      const projectedDelta = event.translationX + event.velocityX * 0.16;

      let target = current;
      if (projectedDelta < -width * 0.2 && current < maxIdx) {
        target = current + 1;
      } else if (projectedDelta > width * 0.2 && current > 0) {
        target = current - 1;
      }
      navigateToIndex(target, event.velocityX);
    },
    onFinalize: () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        springToIndex(activeIndexRef.current);
      }
    },
  });

  const bottomBarGesture = useCompetingGestures(bottomBarPullUpGesture, bottomBarHorizontalGesture);

  const fabRadialPanGesture = usePanGesture({
    enabled: !isDrawerOpen && !isQuickSheetOpen && Boolean(drawerBridge),
    disableReanimated: true,
    runOnJS: true,
    activateAfterLongPress: 300,
    minDistance: 99999,
    onActivate: () => {
      if (!drawerBridge) return;
      isRadialDraggingRef.current = true;
      suppressFabTapRef.current = true;
      hapticMedium();
      drawerBridge.startRadialMenu();
    },
    onUpdate: (event) => {
      if (!isRadialDraggingRef.current || !drawerBridge) return;
      drawerBridge.updateRadialSelection(event.translationX, event.translationY);
    },
    onDeactivate: () => {
      if (!isRadialDraggingRef.current || !drawerBridge) return;
      isRadialDraggingRef.current = false;
      drawerBridge.finishRadialMenu(true);
      setTimeout(() => {
        suppressFabTapRef.current = false;
      }, 80);
    },
    onFinalize: () => {
      if (isRadialDraggingRef.current && drawerBridge) {
        isRadialDraggingRef.current = false;
        drawerBridge.finishRadialMenu(false);
        setTimeout(() => {
          suppressFabTapRef.current = false;
        }, 80);
      }
    },
  });

  const shouldSuppressFabTap = useCallback(
    () => suppressFabTapRef.current || isRadialDraggingRef.current,
    [],
  );

  return {
    translateX,
    navigateToIndex,
    pagerPanGesture,
    bottomBarGesture,
    fabRadialPanGesture,
    shouldSuppressFabTap,
  };
}
