import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, useWindowDimensions } from 'react-native';
import {
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { hapticLight } from '../../../shared/haptics/haptics';

export function useRecordDismissGestures(onDismissed: () => void) {
  const { height: windowHeight } = useWindowDimensions();
  const [sheetTranslateY] = useState(() => new Animated.Value(0));
  const windowHeightRef = useRef(windowHeight);
  const scrollOffsetYRef = useRef(0);
  const dismissingRef = useRef(false);
  const headerDraggingRef = useRef(false);
  const headerOriginYRef = useRef<number | null>(null);
  const transferDraggingRef = useRef(false);
  const transferOriginYRef = useRef<number | null>(null);
  const bodyDraggingRef = useRef(false);
  const bodyOriginYRef = useRef<number | null>(null);

  useEffect(() => {
    windowHeightRef.current = windowHeight;
  }, [windowHeight]);

  const finishSwipeDismiss = useCallback(
    (currentOffsetY = 0, velocityY = 0) => {
      if (dismissingRef.current) return;
      dismissingRef.current = true;
      Keyboard.dismiss();
      hapticLight();
      const targetY = Math.max(windowHeightRef.current, 600);
      const remaining = Math.max(80, targetY - currentOffsetY);
      const speed = Math.max(1200, Math.abs(velocityY));
      const duration = Math.max(115, Math.min(195, Math.round((remaining / speed) * 1000)));
      Animated.timing(sheetTranslateY, {
        toValue: targetY,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        onDismissed();
      });
    },
    [onDismissed, sheetTranslateY],
  );

  const springSheetBack = useCallback(() => {
    Animated.spring(sheetTranslateY, {
      toValue: 0,
      useNativeDriver: true,
      stiffness: 340,
      damping: 32,
      mass: 0.85,
    }).start();
  }, [sheetTranslateY]);

  const settleDrag = useCallback(
    (deltaY: number, velocityY: number) => {
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, velocityY) * 0.14;
      if (projected > threshold || (velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, velocityY);
      } else {
        springSheetBack();
      }
    },
    [finishSwipeDismiss, springSheetBack],
  );

  const headerDismissPan = usePanGesture({
    enabled: true,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 8,
    failOffsetY: -10,
    failOffsetX: [-36, 36],
    onActivate: () => {
      if (dismissingRef.current) return;
      Keyboard.dismiss();
      headerDraggingRef.current = true;
      headerOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!headerDraggingRef.current || dismissingRef.current) return;
      if (headerOriginYRef.current === null) headerOriginYRef.current = event.translationY;
      sheetTranslateY.setValue(Math.max(0, event.translationY - headerOriginYRef.current));
    },
    onDeactivate: (event) => {
      if (!headerDraggingRef.current || dismissingRef.current) return;
      const deltaY = Math.max(0, event.translationY - (headerOriginYRef.current ?? 0));
      headerDraggingRef.current = false;
      headerOriginYRef.current = null;
      settleDrag(deltaY, event.velocityY);
    },
    onFinalize: () => {
      if (headerDraggingRef.current && !dismissingRef.current) {
        headerDraggingRef.current = false;
        headerOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const transferDismissPan = usePanGesture({
    enabled: true,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 8,
    failOffsetY: -10,
    failOffsetX: [-36, 36],
    onActivate: () => {
      if (dismissingRef.current) return;
      Keyboard.dismiss();
      transferDraggingRef.current = true;
      transferOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!transferDraggingRef.current || dismissingRef.current) return;
      if (transferOriginYRef.current === null) transferOriginYRef.current = event.translationY;
      sheetTranslateY.setValue(Math.max(0, event.translationY - transferOriginYRef.current));
    },
    onDeactivate: (event) => {
      if (!transferDraggingRef.current || dismissingRef.current) return;
      const deltaY = Math.max(0, event.translationY - (transferOriginYRef.current ?? 0));
      transferDraggingRef.current = false;
      transferOriginYRef.current = null;
      settleDrag(deltaY, event.velocityY);
    },
    onFinalize: () => {
      if (transferDraggingRef.current && !dismissingRef.current) {
        transferDraggingRef.current = false;
        transferOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const nativeScrollGesture = useNativeGesture({ disableReanimated: true });

  const bodyDismissPan = usePanGesture({
    enabled: true,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 12,
    failOffsetY: -12,
    failOffsetX: [-32, 32],
    onActivate: () => {
      if (dismissingRef.current || scrollOffsetYRef.current > 2) {
        bodyDraggingRef.current = false;
        return;
      }
      Keyboard.dismiss();
      bodyDraggingRef.current = true;
      bodyOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!bodyDraggingRef.current || dismissingRef.current) return;
      if (bodyOriginYRef.current === null) bodyOriginYRef.current = event.translationY;
      sheetTranslateY.setValue(Math.max(0, event.translationY - bodyOriginYRef.current));
    },
    onDeactivate: (event) => {
      if (!bodyDraggingRef.current || dismissingRef.current) return;
      const deltaY = Math.max(0, event.translationY - (bodyOriginYRef.current ?? 0));
      bodyDraggingRef.current = false;
      bodyOriginYRef.current = null;
      settleDrag(deltaY, event.velocityY);
    },
    onFinalize: () => {
      if (bodyDraggingRef.current && !dismissingRef.current) {
        bodyDraggingRef.current = false;
        bodyOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const bodyScrollGesture = useSimultaneousGestures(bodyDismissPan, nativeScrollGesture);

  const backdropOpacity = sheetTranslateY.interpolate({
    inputRange: [0, 1, Math.max(240, windowHeight * 0.65)],
    outputRange: [0, 0.34, 0],
    extrapolate: 'clamp',
  });

  return {
    sheetTranslateY,
    backdropOpacity,
    headerDismissPan,
    transferDismissPan,
    bodyScrollGesture,
    setScrollOffsetY: (y: number) => {
      scrollOffsetYRef.current = y;
    },
  };
}
