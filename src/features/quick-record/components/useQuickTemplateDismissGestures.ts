/**
 * 快捷卡片全屏编辑浮层下滑收起手势 Hook：
 * - 顶栏随时跟手下滑收起，分类列表滚动至顶部（scrollOffsetY <= 2）时无缝接管下滑收起
 */
import { useCallback, useEffect, useRef } from 'react';
import { type Animated, Keyboard } from 'react-native';
import {
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { hapticLight } from '../../../shared/haptics/haptics';

export interface UseQuickTemplateDismissGesturesParams {
  windowHeight: number;
  sheetTranslateY: Animated.Value;
  onRequestDismiss: () => void;
  onSpringBack: () => void;
  /** 账户网格展开/收起过程中禁用外层浮层下拉关闭 */
  enabled?: boolean;
}

export function useQuickTemplateDismissGestures({
  windowHeight,
  sheetTranslateY,
  onRequestDismiss,
  onSpringBack,
  enabled = true,
}: UseQuickTemplateDismissGesturesParams) {
  const windowHeightRef = useRef(windowHeight);
  const scrollOffsetYRef = useRef(0);
  const headerDraggingRef = useRef(false);
  const bodyDraggingRef = useRef(false);
  const dismissedRef = useRef(false);

  useEffect(() => {
    windowHeightRef.current = windowHeight;
  }, [windowHeight]);

  const triggerSwipeDismiss = useCallback(() => {
    if (dismissedRef.current) {
      return;
    }
    dismissedRef.current = true;
    Keyboard.dismiss();
    hapticLight();
    onRequestDismiss();
  }, [onRequestDismiss]);

  // 顶部栏随时支持向下跟手滑出返回快捷记账面板（不支持上滑）
  const headerDismissPan = usePanGesture({
    enabled,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 10,
    failOffsetX: [-20, 20],
    onActivate: () => {
      if (dismissedRef.current) {
        return;
      }
      Keyboard.dismiss();
      headerDraggingRef.current = true;
    },
    onUpdate: (event) => {
      if (!headerDraggingRef.current || dismissedRef.current) {
        return;
      }
      sheetTranslateY.setValue(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      if (!headerDraggingRef.current || dismissedRef.current) {
        return;
      }
      headerDraggingRef.current = false;
      const threshold = Math.min(windowHeightRef.current * 0.24, 170);
      const projected = event.translationY + event.velocityY * 0.14;
      if (projected > threshold || (event.velocityY > 750 && event.translationY > 36)) {
        triggerSwipeDismiss();
      } else {
        onSpringBack();
      }
    },
    onFinalize: () => {
      if (headerDraggingRef.current && !dismissedRef.current) {
        headerDraggingRef.current = false;
        onSpringBack();
      }
    },
  });

  // 分类区处于顶部（scrollOffsetY <= 2）时向下拉跟手滑出返回，不干扰正常分类滚动
  const nativeScrollGesture = useNativeGesture({
    disableReanimated: true,
  });

  const bodyDismissPan = usePanGesture({
    enabled,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: 14,
    failOffsetX: [-20, 20],
    onActivate: (event) => {
      if (dismissedRef.current || scrollOffsetYRef.current > 2 || event.translationY < 0) {
        bodyDraggingRef.current = false;
        return;
      }
      Keyboard.dismiss();
      bodyDraggingRef.current = true;
    },
    onUpdate: (event) => {
      if (!bodyDraggingRef.current || dismissedRef.current) {
        return;
      }
      if (event.translationY < 0) {
        sheetTranslateY.setValue(0);
        return;
      }
      sheetTranslateY.setValue(event.translationY);
    },
    onDeactivate: (event) => {
      if (!bodyDraggingRef.current || dismissedRef.current) {
        return;
      }
      bodyDraggingRef.current = false;
      const threshold = Math.min(windowHeightRef.current * 0.24, 170);
      const projected = event.translationY + event.velocityY * 0.14;
      if (projected > threshold || (event.velocityY > 750 && event.translationY > 36)) {
        triggerSwipeDismiss();
      } else {
        onSpringBack();
      }
    },
    onFinalize: () => {
      if (bodyDraggingRef.current && !dismissedRef.current) {
        bodyDraggingRef.current = false;
        onSpringBack();
      }
    },
  });

  const bodyScrollGesture = useSimultaneousGestures(bodyDismissPan, nativeScrollGesture);

  return {
    scrollOffsetYRef,
    headerDismissPan,
    bodyScrollGesture,
  };
}
