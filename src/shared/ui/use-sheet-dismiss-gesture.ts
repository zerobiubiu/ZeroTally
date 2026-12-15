import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, useWindowDimensions } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { hapticLight } from '../haptics/haptics';

export function useSheetDismissGesture(onDismissed: () => void, enabled = true) {
  const { height: windowHeight } = useWindowDimensions();
  const [sheetTranslateY] = useState(() => new Animated.Value(0));
  const windowHeightRef = useRef(windowHeight);
  const dismissingRef = useRef(false);
  const draggingRef = useRef(false);
  const dragOriginYRef = useRef<number | null>(null);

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

  const sheetDismissPan = usePanGesture({
    enabled,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 8,
    failOffsetY: -10,
    failOffsetX: [-36, 36],
    onActivate: () => {
      if (dismissingRef.current) return;
      Keyboard.dismiss();
      draggingRef.current = true;
      dragOriginYRef.current = null;
    },
    onUpdate: (event) => {
      if (!draggingRef.current || dismissingRef.current) return;
      if (dragOriginYRef.current === null) {
        dragOriginYRef.current = event.translationY;
      }
      const deltaY = Math.max(0, event.translationY - dragOriginYRef.current);
      sheetTranslateY.setValue(deltaY);
    },
    onDeactivate: (event) => {
      if (!draggingRef.current || dismissingRef.current) return;
      const deltaY = Math.max(0, event.translationY - (dragOriginYRef.current ?? 0));
      draggingRef.current = false;
      dragOriginYRef.current = null;
      const threshold = Math.min(windowHeightRef.current * 0.18, 130);
      const projected = deltaY + Math.max(0, event.velocityY) * 0.14;
      if (projected > threshold || (event.velocityY > 520 && deltaY > 24)) {
        finishSwipeDismiss(deltaY, event.velocityY);
      } else {
        springSheetBack();
      }
    },
    onFinalize: () => {
      if (draggingRef.current && !dismissingRef.current) {
        draggingRef.current = false;
        dragOriginYRef.current = null;
        springSheetBack();
      }
    },
  });

  const backdropOpacity = sheetTranslateY.interpolate({
    inputRange: [0, 1, Math.max(240, windowHeight * 0.65)],
    outputRange: [0, 0.34, 0],
    extrapolate: 'clamp',
  });

  return {
    sheetTranslateY,
    backdropOpacity,
    sheetDismissPan,
    finishSwipeDismiss,
  };
}
