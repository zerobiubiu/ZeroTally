import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * 订阅系统「减弱动态效果」偏好（iOS/Android 无障碍设置）。
 * 默认 false，避免首帧误判；订阅变化后即时刷新，卸载时清理监听。
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) {
          setReduced(Boolean(enabled));
        }
      })
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      if (active) {
        setReduced(Boolean(enabled));
      }
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}
