import { describe, expect, it } from 'vitest';
import { buildMoneyAccessibilityLabel } from './money-accessibility';

describe('金额读屏标签纯规则', () => {
  it('按符号与语义类型生成完整中文标签', () => {
    expect(buildMoneyAccessibilityLabel('-¥28.00')).toBe('支出 28.00 元');
    expect(buildMoneyAccessibilityLabel('+¥1,200.50')).toBe('收入 1200.50 元');
    expect(buildMoneyAccessibilityLabel('¥88.00')).toBe('金额 88.00 元');
    expect(buildMoneyAccessibilityLabel('-¥28.00', 'balance')).toBe('余额 28.00 元');
  });

  it('隐私遮罩态明确播报金额已隐藏', () => {
    expect(buildMoneyAccessibilityLabel('****')).toBe('金额已隐藏');
    expect(buildMoneyAccessibilityLabel(' **** ')).toBe('金额已隐藏');
  });
});
