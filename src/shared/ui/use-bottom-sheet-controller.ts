import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Platform,
  StatusBar as RNStatusBar,
  useWindowDimensions,
} from 'react-native';
import {
  useNativeGesture,
  usePanGesture,
  useSimultaneousGestures,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hapticLight, hapticSelection } from '../haptics/haptics';
import { MOTION_DURATION } from '../motion/presets';
import { useReducedMotion } from '../motion/use-reduced-motion';
import {
  clampBottomSheetDragOffset,
  resolveBodyPanActivationMode,
  resolveBodyPanUpdateDecision,
  resolveBottomSheetSnapTarget,
  type BodyPanDragMode,
} from './bottom-sheet-rules';

export const BOTTOM_SHEET_MAX_OVERDRAG_UP = 16;

interface UseBottomSheetControllerParams {
  visible: boolean;
  onClose: () => void;
  expandable: boolean;
  collapsedRatio: number;
  scrollable: boolean;
  customScrollBody: boolean;
  dragHandleOnly: boolean;
  avoidKeyboard: boolean;
}

export function useBottomSheetController({
  visible,
  onClose,
  expandable,
  collapsedRatio,
  scrollable,
  customScrollBody,
  dragHandleOnly,
  avoidKeyboard,
}: UseBottomSheetControllerParams) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  // 两段模式几何参数：布局高度固定为 expandedHeight，半屏态靠 translateY = collapsedOffset 达成纯 GPU 动画
  const expandedHeight = Math.max(440, Math.round(windowHeight - topInset - 18));
  const collapsedHeight = Math.min(
    expandedHeight - 80,
    Math.max(360, Math.round(windowHeight * collapsedRatio)),
  );
  const collapsedOffset = expandable ? Math.max(0, expandedHeight - collapsedHeight) : 0;

  const [mounted, setMounted] = useState(visible);
  const [expanded, setExpanded] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  if (visible && !mounted) {
    setMounted(true);
    if (expanded) {
      setExpanded(false);
    }
  }

  const defaultSingleHeight = Math.round(windowHeight * 0.5);
  const initialDismissOffset = expandable ? expandedHeight : Math.round(windowHeight * 0.65);
  const [translateY] = useState(() => new Animated.Value(initialDismissOffset));
  const [backdropAnim] = useState(() => new Animated.Value(0));

  const visibleRef = useRef(visible);
  const closingRef = useRef(false);
  const expandedRef = useRef(false);
  const keyboardVisibleRef = useRef(false);
  const sheetHeightRef = useRef(expandable ? expandedHeight : defaultSingleHeight);
  const expandedHeightRef = useRef(expandedHeight);
  const collapsedOffsetRef = useRef(collapsedOffset);
  const dragStartOffsetRef = useRef(collapsedOffset);
  const headerDraggingRef = useRef(false);
  const bodyDragModeRef = useRef<BodyPanDragMode>('none');
  const scrollOffsetYRef = useRef(0);
  const onCloseRef = useRef(onClose);

  // Android 15+ 强制边到边，直接以「窗口高度 - 键盘高度」夹紧面板防顶出屏
  const keyboardSafeHeight =
    avoidKeyboard && keyboardVisible && keyboardHeight > 0
      ? Math.max(200, Math.round(windowHeight - keyboardHeight - topInset - 18))
      : expandedHeight;
  const renderedSheetHeight = Math.min(expandedHeight, keyboardSafeHeight);

  useEffect(() => {
    visibleRef.current = visible;
    onCloseRef.current = onClose;
    expandedHeightRef.current = renderedSheetHeight;
    collapsedOffsetRef.current = collapsedOffset;
    if (expandable) {
      sheetHeightRef.current = renderedSheetHeight;
    }
  }, [visible, onClose, collapsedOffset, expandable, renderedSheetHeight]);

  // 每次由关闭转为显示时重置到默认态并播放进场动画
  useEffect(() => {
    if (!mounted) {
      return;
    }

    if (visible) {
      closingRef.current = false;
      expandedRef.current = false;
      headerDraggingRef.current = false;
      bodyDragModeRef.current = 'none';
      scrollOffsetYRef.current = 0;

      const startFrom = expandable
        ? expandedHeightRef.current
        : Math.max(320, sheetHeightRef.current);
      const restY = expandable ? collapsedOffsetRef.current : 0;

      backdropAnim.setValue(0);

      if (reducedMotion) {
        translateY.setValue(restY);
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start();
      } else {
        translateY.setValue(startFrom);
        Animated.parallel([
          Animated.timing(backdropAnim, {
            toValue: 1,
            duration: 210,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: restY,
            duration: 260,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start();
      }
    } else if (!closingRef.current) {
      closingRef.current = true;
      const dismissTo = expandable
        ? expandedHeightRef.current
        : Math.max(320, sheetHeightRef.current);
      const finishClose = () => {
        closingRef.current = false;
        if (!visibleRef.current) {
          keyboardVisibleRef.current = false;
          setKeyboardVisible(false);
          setKeyboardHeight(0);
          setMounted(false);
        }
      };

      if (reducedMotion) {
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start(finishClose);
      } else {
        Animated.parallel([
          Animated.timing(backdropAnim, {
            toValue: 0,
            duration: 160,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: dismissTo,
            duration: 190,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start(finishClose);
      }
    }
  }, [mounted, visible, expandable, translateY, backdropAnim, reducedMotion]);

  const animateToSnap = useCallback(
    (targetExpanded: boolean, withHaptic = false) => {
      const targetY = targetExpanded ? 0 : collapsedOffsetRef.current;
      const changed = expandedRef.current !== targetExpanded;
      expandedRef.current = targetExpanded;
      setExpanded(targetExpanded);
      if (withHaptic && changed) {
        hapticSelection();
      }
      if (reducedMotion) {
        translateY.setValue(targetY);
        backdropAnim.setValue(1);
        return;
      }
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: targetY,
          useNativeDriver: true,
          stiffness: 320,
          damping: 32,
          mass: 0.9,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 160,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [backdropAnim, reducedMotion, translateY],
  );

  useEffect(() => {
    if (!mounted || !avoidKeyboard) {
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      keyboardVisibleRef.current = true;
      setKeyboardVisible(true);
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
      if (expandable && !expandedRef.current && !closingRef.current) {
        animateToSnap(true, false);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardVisibleRef.current = false;
      setKeyboardVisible(false);
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [animateToSnap, avoidKeyboard, expandable, mounted]);

  const dismiss = useCallback(
    (afterClose?: () => void) => {
      if (closingRef.current) {
        return;
      }
      Keyboard.dismiss();
      closingRef.current = true;
      const dismissTo = expandable
        ? expandedHeight
        : Math.max(320, sheetHeightRef.current);
      const finishDismiss = () => {
        closingRef.current = false;
        expandedRef.current = false;
        keyboardVisibleRef.current = false;
        headerDraggingRef.current = false;
        bodyDragModeRef.current = 'none';
        setKeyboardVisible(false);
        setKeyboardHeight(0);
        setExpanded(false);
        setMounted(false);
        onCloseRef.current();
        afterClose?.();
      };

      if (reducedMotion) {
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: MOTION_DURATION.reduced,
          useNativeDriver: true,
        }).start(finishDismiss);
      } else {
        Animated.parallel([
          Animated.timing(backdropAnim, {
            toValue: 0,
            duration: 160,
            useNativeDriver: true,
          }),
          Animated.timing(translateY, {
            toValue: dismissTo,
            duration: 190,
            easing: Easing.in(Easing.cubic),
            useNativeDriver: true,
          }),
        ]).start(finishDismiss);
      }
    },
    [backdropAnim, expandable, expandedHeight, reducedMotion, translateY],
  );

  const toggleExpanded = useCallback(() => {
    if (!expandable) {
      return;
    }
    animateToSnap(!expandedRef.current, true);
  }, [animateToSnap, expandable]);

  const reportScrollOffset = useCallback((offsetY: number) => {
    scrollOffsetYRef.current = Math.max(0, offsetY);
  }, []);

  const reportSheetLayoutHeight = useCallback(
    (height: number) => {
      if (!expandable && height > 0 && Math.abs(height - sheetHeightRef.current) > 2) {
        sheetHeightRef.current = height;
      }
    },
    [expandable],
  );

  const applyDragUpdate = useCallback(
    (translationY: number) => {
      const dismissLimit = expandable
        ? expandedHeight
        : Math.max(300, sheetHeightRef.current);
      const nextY = clampBottomSheetDragOffset({
        startOffset: dragStartOffsetRef.current,
        translationY,
        maxDismissOffset: dismissLimit,
        maxOverdragUp: expandable ? BOTTOM_SHEET_MAX_OVERDRAG_UP : 0,
      });
      translateY.setValue(nextY);

      const restY = expandable ? collapsedOffsetRef.current : 0;
      const fadeSpan = Math.max(120, dismissLimit - restY);
      const dismissProgress = Math.max(0, Math.min(1, (nextY - restY) / fadeSpan));
      backdropAnim.setValue(1 - dismissProgress);
    },
    [backdropAnim, expandable, expandedHeight, translateY],
  );

  const finishDrag = useCallback(
    (translationY: number, velocityY: number) => {
      const target = resolveBottomSheetSnapTarget({
        expandable,
        startedExpanded: expandedRef.current,
        sheetHeight: expandable ? expandedHeight : sheetHeightRef.current,
        collapsedOffset: collapsedOffsetRef.current,
        translationY,
        velocityY,
      });

      if (target === 'dismiss') {
        hapticLight();
        dismiss();
      } else if (target === 'expanded') {
        animateToSnap(true, true);
      } else {
        animateToSnap(false, expandable && expandedRef.current);
      }
    },
    [animateToSnap, dismiss, expandable, expandedHeight],
  );

  const headerPanGesture = usePanGesture({
    enabled: visible,
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: expandable ? [-10, 10] : 10,
    failOffsetY: expandable ? undefined : -10,
    failOffsetX: dragHandleOnly ? [-14, 14] : scrollable ? [-24, 24] : [-14, 14],
    onActivate: () => {
      if (closingRef.current) {
        return;
      }
      Keyboard.dismiss();
      headerDraggingRef.current = true;
      dragStartOffsetRef.current =
        expandable && !expandedRef.current ? collapsedOffsetRef.current : 0;
    },
    onUpdate: (event) => {
      if (!headerDraggingRef.current || closingRef.current) {
        return;
      }
      applyDragUpdate(event.translationY);
    },
    onDeactivate: (event) => {
      if (!headerDraggingRef.current || closingRef.current) {
        return;
      }
      headerDraggingRef.current = false;
      finishDrag(event.translationY, event.velocityY);
    },
    onFinalize: () => {
      if (headerDraggingRef.current && !closingRef.current) {
        headerDraggingRef.current = false;
        animateToSnap(expandable && expandedRef.current, false);
      }
    },
  });

  const bodyAllowSwipeUp = expandable && !expanded;
  const nativeScrollGesture = useNativeGesture({
    disableReanimated: true,
  });

  const bodyPanGesture = usePanGesture({
    enabled: visible && (scrollable || customScrollBody),
    disableReanimated: true,
    runOnJS: true,
    activeOffsetY: bodyAllowSwipeUp
      ? customScrollBody
        ? [-16, 16]
        : [-12, 12]
      : customScrollBody
        ? 16
        : 12,
    failOffsetY: bodyAllowSwipeUp ? undefined : -12,
    failOffsetX: customScrollBody ? [-10, 10] : [-16, 16],
    onActivate: () => {
      if (closingRef.current) {
        bodyDragModeRef.current = 'none';
        return;
      }
      const mode = resolveBodyPanActivationMode({
        expandable,
        expanded: expandedRef.current,
        keyboardVisible: keyboardVisibleRef.current,
        scrollOffsetY: scrollOffsetYRef.current,
      });
      bodyDragModeRef.current = mode;
      if (mode === 'none') {
        return;
      }
      dragStartOffsetRef.current =
        expandable && !expandedRef.current ? collapsedOffsetRef.current : 0;
      if (mode === 'dragging') {
        Keyboard.dismiss();
      }
    },
    onUpdate: (event) => {
      if (closingRef.current) {
        return;
      }
      const decision = resolveBodyPanUpdateDecision(
        bodyDragModeRef.current,
        event.translationY,
        scrollOffsetYRef.current,
      );
      bodyDragModeRef.current = decision.nextMode;
      if (decision.justConfirmedDrag) {
        Keyboard.dismiss();
      }
      if (!decision.shouldApplyDrag) {
        return;
      }
      applyDragUpdate(event.translationY);
    },
    onDeactivate: (event) => {
      const prevMode = bodyDragModeRef.current;
      bodyDragModeRef.current = 'none';
      if (closingRef.current) {
        return;
      }
      if (prevMode === 'dragging') {
        finishDrag(event.translationY, event.velocityY);
        return;
      }
      if (
        prevMode === 'pending-down' &&
        scrollOffsetYRef.current <= 2 &&
        (event.translationY > 0 || event.velocityY > 400)
      ) {
        finishDrag(event.translationY, event.velocityY);
      }
    },
    onFinalize: () => {
      const prevMode = bodyDragModeRef.current;
      bodyDragModeRef.current = 'none';
      if (prevMode === 'dragging' && !closingRef.current) {
        animateToSnap(expandable && expandedRef.current, false);
      }
    },
  });

  const bodyScrollGesture = useSimultaneousGestures(bodyPanGesture, nativeScrollGesture);

  return {
    insets,
    mounted,
    expanded,
    keyboardVisible,
    keyboardHeight,
    expandedHeight,
    collapsedOffset,
    keyboardSafeHeight,
    renderedSheetHeight,
    translateY,
    backdropAnim,
    reducedMotion,
    headerPanGesture,
    bodyScrollGesture,
    dismiss,
    toggleExpanded,
    reportScrollOffset,
    reportSheetLayoutHeight,
  };
}
