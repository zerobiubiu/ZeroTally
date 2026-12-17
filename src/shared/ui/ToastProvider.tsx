import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../motion/use-reduced-motion';
import { useTheme } from '../../theme/theme-context';
import {
  createToastQueueState,
  dismissActiveToast,
  enqueueToastItem,
  normalizeToastOwnerName,
  resolveToastDurationMs,
  type ToastQueueState,
} from './toast-queue';

export type ToastTone = 'success' | 'info' | 'warning';

export interface ToastOptions {
  /** 主提示文案 */
  message: string;
  /** 可选操作按钮文案（如「撤销」） */
  actionLabel?: string;
  /** 操作回调：点击后自动收起当前提示；可继续 showToast 追加后续反馈 */
  onAction?: () => void | Promise<void>;
  /** 语义图标色调 */
  tone?: ToastTone;
  /** 自动收起时长（毫秒）；读屏下带操作提示会自动延长至 8 秒 */
  durationMs?: number;
  /** 完整读屏文案（缺省使用 message） */
  accessibilityLabel?: string;
}

interface ToastItem extends ToastOptions {
  id: string;
  /** 弹出时所在的根栈页面名；只有该页面上的提示槽会显示它 */
  ownerName: string;
  expiresAt: number;
}

type ToastSlot = 'page' | 'drawer';

interface ToastContextValue {
  showToast: (options: ToastOptions, ownerName: string) => void;
  dismissToast: () => void;
  queue: ToastQueueState<ToastItem>;
  dismissActive: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);
/** 主界面当前应显示提示的槽位：页面底栏上方，或侧栏打开时改到侧栏底部 */
export const ToastSlotContext = createContext<ToastSlot>('page');

/** 提示条作为页面底部的独立一条，不盖在内容上 */
const TOAST_REST_OPACITY = 1;
/** 卡片卸载后仍由这里收起，避免提示永远留在队列里 */
const TOAST_DISMISS_GRACE_MS = 700;

let toastSeq = 0;

interface ToastCardProps {
  toast: ToastItem;
  onDismissed: (id: string) => void;
}

/**
 * 一条普通提示：一句说明，需要时右侧一个文字按钮。到时自己收起。
 */
function ToastCard({ toast, onDismissed }: ToastCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [effectiveDuration] = useState(() => Math.max(400, toast.expiresAt - Date.now()));
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(reducedMotion ? 0 : 8));
  const dismissingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    opacity.setValue(0);
    translateY.setValue(reducedMotion ? 0 : 8);
    Animated.parallel([
      Animated.timing(opacity, {
        toValue: TOAST_REST_OPACITY,
        duration: reducedMotion ? 120 : 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: reducedMotion ? 120 : 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [opacity, reducedMotion, translateY]);

  const beginDismiss = useCallback(
    (runAction?: () => void | Promise<void>) => {
      if (dismissingRef.current) {
        return;
      }
      dismissingRef.current = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (runAction) {
        Promise.resolve()
          .then(runAction)
          .catch(() => {});
      }
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: reducedMotion ? 120 : 200,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: reducedMotion ? 0 : 6,
          duration: reducedMotion ? 120 : 200,
          useNativeDriver: true,
        }),
      ]).start(() => {
        onDismissed(toast.id);
      });
    },
    [onDismissed, opacity, reducedMotion, toast.id, translateY]
  );

  useEffect(() => {
    timerRef.current = setTimeout(() => {
      beginDismiss();
    }, effectiveDuration);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [beginDismiss, effectiveDuration]);

  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      accessibilityLabel={toast.accessibilityLabel ?? toast.message}
      style={[
        styles.toastCard,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.toastBg,
          borderRadius: theme.radius.lg,
          opacity,
          transform: [{ translateY }],
          paddingHorizontal: theme.spacing.md,
          paddingVertical: theme.spacing.sm,
        },
      ]}
    >
      <Text
        pointerEvents="none"
        numberOfLines={2}
        style={[
          styles.message,
          {
            color: theme.colors.toastText,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.regular,
          },
        ]}
      >
        {toast.message}
      </Text>

      {toast.actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={toast.actionLabel}
          hitSlop={8}
          onPress={() => beginDismiss(toast.onAction)}
          style={({ pressed }) => [
            styles.actionBtn,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              color: theme.colors.toastAction,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {toast.actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

interface NavigationWithParent {
  getParent?: () => NavigationWithParent | undefined;
  getState?: () => { index?: number; routes: readonly { name?: string }[] } | undefined;
}

function readToastOwnerName(navigation: NavigationWithParent): string {
  try {
    let current = navigation;
    let parent = current.getParent?.();
    while (parent) {
      current = parent;
      parent = current.getParent?.();
    }
    const state = current.getState?.();
    const index = state?.index ?? 0;
    return normalizeToastOwnerName(state?.routes[index]?.name);
  } catch {
    return normalizeToastOwnerName(undefined);
  }
}

/**
 * 全局轻提示只保存队列。显示位置由各页面自己的 `ToastBanner` 占用布局高度，
 * 不使用盖住全屏的浮层；打开新页面时，新页面盖住上一页的提示条。
 */
export function ToastProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [queue, setQueue] = useState<ToastQueueState<ToastItem>>(() =>
    createToastQueueState<ToastItem>()
  );
  const screenReaderRef = useRef(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (active) screenReaderRef.current = Boolean(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      if (active) screenReaderRef.current = Boolean(enabled);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const showToast = useCallback((options: ToastOptions, ownerName: string) => {
    toastSeq += 1;
    const durationMs = resolveToastDurationMs(options, screenReaderRef.current);
    const item: ToastItem = {
      ...options,
      id: `toast_${toastSeq}`,
      ownerName,
      expiresAt: Date.now() + durationMs,
    };
    setQueue((prev) => enqueueToastItem(prev, item));
  }, []);

  const dismissToast = useCallback(() => {
    setQueue(createToastQueueState<ToastItem>());
  }, []);

  const dismissActive = useCallback((id: string) => {
    setQueue((prev) => dismissActiveToast(prev, id));
  }, []);

  const activeToast = queue.active[0];
  useEffect(() => {
    if (!activeToast) return;
    const delay = Math.max(0, activeToast.expiresAt - Date.now()) + TOAST_DISMISS_GRACE_MS;
    const timer = setTimeout(() => {
      setQueue((prev) => dismissActiveToast(prev, activeToast.id));
    }, delay);
    return () => clearTimeout(timer);
  }, [activeToast]);

  const contextValue = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast, queue, dismissActive }),
    [dismissActive, dismissToast, queue, showToast]
  );

  return <ToastContext.Provider value={contextValue}>{children}</ToastContext.Provider>;
}

export interface ToastBannerProps {
  /** 只显示属于这个根栈页面的提示。showActive 为真时忽略 */
  ownerName?: string;
  /** 主界面底栏上方：显示当前提示，不按页面名过滤 */
  showActive?: boolean;
  /** 主界面有底栏时用 page；侧栏打开时改到 drawer，避免两条同时占位 */
  slot?: ToastSlot;
  /** 贴在屏幕底边时补上系统安全区；底栏上方不需要 */
  includeBottomInset?: boolean;
  /**
   * 条底边距屏幕底边的高度。底栏是绝对定位贴底的，提示必须抬到它上方，
   * 否则会被底栏整条盖住。
   */
  bottomOffset?: number;
}

/** 和当前页面同一层的提示条。主界面用绝对定位浮在底栏正上方，新页面会盖住整层 */
export function ToastBanner({
  ownerName,
  showActive = false,
  slot = 'page',
  includeBottomInset = false,
  bottomOffset,
}: ToastBannerProps): React.JSX.Element | null {
  const ctx = useContext(ToastContext);
  const activeSlot = useContext(ToastSlotContext);
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  if (!ctx || activeSlot !== slot) {
    return null;
  }
  const toast = showActive
    ? (ctx.queue.active[0] ?? null)
    : (ctx.queue.active.find((item) => item.ownerName === ownerName) ?? null);
  if (!toast) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.banner,
        bottomOffset !== undefined
          ? { position: 'absolute', left: 0, right: 0, bottom: bottomOffset + theme.spacing.sm, zIndex: 20 }
          : null,
        {
          paddingTop: theme.spacing.sm,
          paddingBottom: includeBottomInset ? Math.max(insets.bottom, theme.spacing.sm) : 0,
        },
      ]}
    >
      <View style={styles.bannerInner}>
        <ToastCard key={toast.id} toast={toast} onDismissed={ctx.dismissActive} />
      </View>
    </View>
  );
}

/** 获取全局轻提示控制器；必须在 ToastProvider 和导航树内部调用 */
export function useToast(): {
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
} {
  const ctx = useContext(ToastContext);
  const navigation = useNavigation();
  if (!ctx) {
    throw new Error('useToast 必须在 ToastProvider 内部使用');
  }
  const showToast = useCallback(
    (options: ToastOptions) => {
      ctx.showToast(options, readToastOwnerName(navigation as NavigationWithParent));
    },
    [ctx, navigation]
  );
  return { showToast, dismissToast: ctx.dismissToast };
}

const styles = StyleSheet.create({
  banner: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  bannerInner: {
    width: '100%',
    maxWidth: 420,
  },
  toastCard: {
    alignSelf: 'center',
    maxWidth: '100%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  message: {
    flexShrink: 1,
    lineHeight: 20,
  },
  actionBtn: {
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
