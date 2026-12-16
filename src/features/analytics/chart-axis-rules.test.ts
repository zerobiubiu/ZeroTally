import { describe, expect, it } from 'vitest';
import { shouldShowDenseAxisLabel } from './chart-axis-rules';

describe('shouldShowDenseAxisLabel', () => {
  it('12 根以内每根都标', () => {
    expect(shouldShowDenseAxisLabel(3, 12, false)).toBe(true);
    expect(shouldShowDenseAxisLabel(11, 12, false)).toBe(true);
  });

  it('13 到 24 根按步长 2 显示，并始终保留首尾与选中柱', () => {
    expect(shouldShowDenseAxisLabel(0, 18, false)).toBe(true);
    expect(shouldShowDenseAxisLabel(17, 18, false)).toBe(true);
    expect(shouldShowDenseAxisLabel(2, 18, false)).toBe(true);
    expect(shouldShowDenseAxisLabel(1, 18, false)).toBe(false);
    expect(shouldShowDenseAxisLabel(1, 18, true)).toBe(true);
  });

  it('超过 24 根按步长 5 显示', () => {
    expect(shouldShowDenseAxisLabel(5, 30, false)).toBe(true);
    expect(shouldShowDenseAxisLabel(4, 30, false)).toBe(false);
    expect(shouldShowDenseAxisLabel(29, 30, false)).toBe(true);
  });

  it('空序列或越界不显示', () => {
    expect(shouldShowDenseAxisLabel(0, 0, true)).toBe(false);
    expect(shouldShowDenseAxisLabel(-1, 10, false)).toBe(false);
    expect(shouldShowDenseAxisLabel(10, 10, false)).toBe(false);
  });
});
