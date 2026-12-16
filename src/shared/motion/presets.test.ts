import { describe, expect, it } from 'vitest';
import {
  MOTION_DURATION,
  resolveMotionDuration,
  shouldAnimateScale,
} from './presets';

describe('动效预设纯规则', () => {
  it('减弱动效开启时统一降级为 120ms 且禁用装饰性缩放', () => {
    expect(resolveMotionDuration(true, 260)).toBe(MOTION_DURATION.reduced);
    expect(resolveMotionDuration(true, 120)).toBe(120);
    expect(shouldAnimateScale(true)).toBe(false);
  });

  it('正常模式保留原始时长并允许缩放', () => {
    expect(resolveMotionDuration(false, 260)).toBe(260);
    expect(MOTION_DURATION.fast).toBe(140);
    expect(MOTION_DURATION.normal).toBe(220);
    expect(MOTION_DURATION.sheet).toBe(280);
    expect(shouldAnimateScale(false)).toBe(true);
  });
});
