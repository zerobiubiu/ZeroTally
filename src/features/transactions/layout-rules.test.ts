import { describe, expect, it } from 'vitest';
import {
  SUMMARY_STACK_FONT_SCALE_THRESHOLD,
  shouldStackSummaryColumns,
} from './layout-rules';

describe('总览卡大字号堆叠规则', () => {
  it('系统字体 >= 1.4 倍时切换为上下堆叠，以下保持双列', () => {
    expect(SUMMARY_STACK_FONT_SCALE_THRESHOLD).toBe(1.4);
    expect(shouldStackSummaryColumns(1.0)).toBe(false);
    expect(shouldStackSummaryColumns(1.39)).toBe(false);
    expect(shouldStackSummaryColumns(1.4)).toBe(true);
    expect(shouldStackSummaryColumns(2.0)).toBe(true);
    expect(shouldStackSummaryColumns(Number.NaN)).toBe(false);
  });
});
