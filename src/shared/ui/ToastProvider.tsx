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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../motion/use-reduced-motion';
import { useTheme } from '../../theme/theme-context';
import { AppIcon } from './AppIcon';
import { CountdownRing } from './CountdownRing';
import {
  createToastQueueState,
  dismissActiveToast,
  enqueueToastItem,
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
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_TOAST_DURATION_MS = 4500;
const SCREEN_READER_TOAST_DURATION_MS = 8000;
/** 提示条常态略透明，避免抢占主界面视觉但保持文字对比 */
const TOAST_REST_OPACITY = 0.9;

let toastSeq = 0;

function resolveToastDuration(options: ToastOptions, screenReaderEnabled: boolean): number {
  const base = options.durationMs ?? DEFAULT_TOAST_DURATION_MS;
  return screenReaderEnabled && options.actionLabel
    ? Math.max(base, SCREEN_READER_TOAST_DURATION_MS)
    : base;
}

interface ToastCardProps {
  toast: ToastItem;
  screenReaderEnabled: boolean;
  onDismissed: (id: string) => void;
}

/**
 * 单条提示卡片：
 * - 左侧倒计时圆环内显示剩余秒数，进度与自动收起同步；
 * - 淡入 0.9 透明度、结束或点击操作后渐隐退出并释放队列槽位；
 * - accessibilityLiveRegion=polite 让 Android TalkBack 自动播报状态。
 */
function ToastCard({
  toast,
  screenReaderEnabled,
  onDismissed,
}: ToastCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const effectiveDuration = resolveToastDuration(toast, screenReaderEnabled);
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(reducedMotion ? 0 : 8));
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(1, Math.ceil(effectiveDuration / 1000))
  );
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

  useEffect(() => {
    const start = Date.now();
    const tick = () => {
      const leftMs = effectiveDuration - (Date.now() - start);
      setRemainingSec(Math.max(1, Math.ceil(Math.max(0, leftMs) / 1000)));
    };
    const initialTick = setTimeout(tick, 0);
    const interval = setInterval(tick, 200);
    return () => {
      clearTimeout(initialTick);
      clearInterval(interval);
    };
  }, [effectiveDuration]);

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
          toValue: reducedMotion ? 0 : -4,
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
        theme.elevation.floating,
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
      <View style={styles.countdownWrap}>
        <CountdownRing
          key={toast.id}
          size={32}
          strokeWidth={2.5}
          durationMs={effectiveDuration}
          activeColor={theme.colors.toastAction}
          trackColor={theme.colors.heroDivider}
        >
          <Text
            style={[
              styles.tabular,
              {
                color: theme.colors.toastText,
                fontSize: theme.fontSize.xs,
                lineHeight: 14,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {remainingSec}
          </Text>
        </CountdownRing>
      </View>

      <Text
        numberOfLines={2}
        style={[
          styles.message,
          {
            color: theme.colors.toastText,
            fontSize: theme.fontSize.sm,
            fontWeight: theme.fontWeight.semibold,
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

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="关闭提示"
        hitSlop={10}
        onPress={() => beginDismiss()}
        style={({ pressed }) => [
          styles.closeBtn,
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="close" size={16} color={theme.colors.toastText} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * 全局轻提示与可撤销操作条：
 * - 活动提示最多 3 条上下罗列，超出后进入等待堆叠区，避免只显示单条或被瞬间吞没；
 * - 每条提示独立倒计时圆环与渐隐退出，退出后自动递补队首；
 * - 读屏模式且带操作按钮时自动延长至 8 秒；
 * - 浮于底栏上方，宽屏限宽居中。
 */
export function ToastProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [queue, setQueue] = useState<ToastQueueState<ToastItem>>(() =>
    createToastQueueState<ToastItem>()
  );
  const [screenReaderEnabled, setScreenReaderEnabled] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (active) setScreenReaderEnabled(Boolean(enabled));
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      if (active) setScreenReaderEnabled(Boolean(enabled));
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  const showToast = useCallback((options: ToastOptions) => {
    toastSeq += 1;
    const item: ToastItem = { ...options, id: `toast_${toastSeq}` };
    setQueue((prev) => enqueueToastItem(prev, item));
  }, []);

  const dismissToast = useCallback(() => {
    setQueue(createToastQueueState<ToastItem>());
  }, []);

  const handleDismissed = useCallback((id: string) => {
    setQueue((prev) => dismissActiveToast(prev, id));
  }, []);

  const contextValue = useMemo<ToastContextValue>(
    () => ({ showToast, dismissToast }),
    [dismissToast, showToast]
  );

  const hasToasts = queue.active.length > 0 || queue.pending.length > 0;

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {hasToasts ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.wrapper,
            { bottom: Math.max(insets.bottom, theme.spacing.sm) + 84 },
          ]}
        >
          {queue.pending.length > 0 ? (
            <View style={styles.pendingStack} pointerEvents="none">
              <View
                style={[
                  styles.pendingLayer,
                  {
                    width: '56%',
                    backgroundColor: theme.colors.toastBg,
                    opacity: 0.3,
                    borderRadius: theme.radius.full,
                  },
                ]}
              />
              <View
                style={[
                  styles.pendingLayer,
                  {
                    width: '72%',
                    backgroundColor: theme.colors.toastBg,
                    opacity: 0.5,
                    borderRadius: theme.radius.full,
                    marginTop: 3,
                  },
                ]}
              />
              <View
                style={[
                  styles.pendingCountPill,
                  {
                    backgroundColor: theme.colors.toastBg,
                    borderRadius: theme.radius.full,
                    marginTop: 4,
                    paddingHorizontal: theme.spacing.md,
                    paddingVertical: theme.spacing.xs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: theme.colors.toastAction,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  还有 {queue.pending.length} 条提示排队
                </Text>
              </View>
            </View>
          ) : null}

          <View style={styles.toastList} pointerEvents="box-none">
            {queue.active.map((toast) => (
              <ToastCard
                key={toast.id}
                toast={toast}
                screenReaderEnabled={screenReaderEnabled}
                onDismissed={handleDismissed}
              />
            ))}
          </View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

/** 获取全局轻提示控制器；必须在 ToastProvider 内部调用 */
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast 必须在 ToastProvider 内部使用');
  }
  return ctx;
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 12,
    zIndex: 200,
    elevation: 30,
  },
  pendingStack: {
    width: '100%',
    maxWidth: 520,
    alignItems: 'center',
    marginBottom: 6,
  },
  pendingLayer: {
    height: 4,
  },
  pendingCountPill: {
    minHeight: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastList: {
    width: '100%',
    maxWidth: 520,
    gap: 8,
  },
  toastCard: {
    width: '100%',
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countdownWrap: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    flex: 1,
    minWidth: 0,
    lineHeight: 20,
  },
  actionBtn: {
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 32,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
