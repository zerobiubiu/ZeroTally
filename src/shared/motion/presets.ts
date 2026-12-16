/**
 * 统一动效时长与弹簧参数：
 * - 开启系统「减弱动态效果」时，所有弹性缩放与长距离位移动画降级为 120ms 短时淡入淡出；
 * - 用户手指 1:1 跟手拖拽保持直接操纵感，不强制取消。
 */
export const MOTION_DURATION = {
  reduced: 120,
  fast: 140,
  normal: 220,
  sheet: 280,
} as const;

export const MOTION_SPRINGS = {
  standard: { stiffness: 300, damping: 30, mass: 0.9 },
  snappy: { stiffness: 340, damping: 28, mass: 0.85 },
  gentle: { stiffness: 280, damping: 30, mass: 0.9 },
} as const;

/** 减弱动效开启时统一切换到 120ms 短时过渡，否则保留原时长 */
export function resolveMotionDuration(reduced: boolean, normalDuration: number): number {
  return reduced ? MOTION_DURATION.reduced : normalDuration;
}

/** 减弱动效开启时禁用缩放/横移等装饰动作 */
export function shouldAnimateScale(reduced: boolean): boolean {
  return !reduced;
}
