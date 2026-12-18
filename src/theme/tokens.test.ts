import { describe, expect, it } from 'vitest';
import designTokens from './design-tokens.json';
import { buildTheme, DARK_COLORS, LIGHT_COLORS } from './tokens';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`非法 6 位十六进制色值：${hex}`);
  }
  const channels = [0, 2, 4].map((offset) => parseInt(clean.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('theme 语义令牌与 WCAG 2.1 AA 对比度门禁', () => {
  it('design-tokens.json 中全部浅色与深色配对均达到 WCAG AA (>= 4.5:1)', () => {
    expect(designTokens.pairs.length).toBeGreaterThanOrEqual(50);
    for (const pair of designTokens.pairs) {
      const ratio = contrastRatio(pair.fg, pair.bg);
      expect(ratio, `${pair.name} (${pair.fg} on ${pair.bg}) 对比度仅 ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
        4.5
      );
    }
  });

  it('深色模式遵循反光晕规范与严格递增的表面明度层级', () => {
    const dark = buildTheme('dark').colors;
    expect(dark.surface.toLowerCase()).not.toBe('#000000');
    expect(dark.surfaceGrouped.toLowerCase()).not.toBe('#000000');
    expect(dark.text.toLowerCase()).not.toBe('#ffffff');

    // 明度阶梯：页面底 < 卡片 < 槽位 < 悬浮层 < 边框
    expect(relativeLuminance(dark.surface)).toBeLessThan(relativeLuminance(dark.surfaceRaised));
    expect(relativeLuminance(dark.surfaceRaised)).toBeLessThan(relativeLuminance(dark.surfaceSunken));
    expect(relativeLuminance(dark.surfaceSunken)).toBeLessThan(relativeLuminance(dark.surfaceOverlay));
    expect(relativeLuminance(dark.surfaceOverlay)).toBeLessThan(relativeLuminance(dark.border));

    // 文字三档层级：主 > 次 > 弱 > 占位符
    expect(relativeLuminance(dark.text)).toBeGreaterThan(relativeLuminance(dark.textSecondary));
    expect(relativeLuminance(dark.textSecondary)).toBeGreaterThan(relativeLuminance(dark.textMuted));
    expect(relativeLuminance(dark.textMuted)).toBeGreaterThan(relativeLuminance(dark.placeholder));
  });

  it('运行时 LIGHT_COLORS 与 DARK_COLORS 关键语义配对全部满足 AA (>= 4.5:1)', () => {
    const checkSet = (label: string, c: typeof DARK_COLORS) => {
      const pairs: readonly [string, string, string][] = [
        ['text on surface', c.text, c.surface],
        ['text on surfaceRaised', c.text, c.surfaceRaised],
        ['text on surfaceOverlay', c.text, c.surfaceOverlay],
        ['textSecondary on surfaceRaised', c.textSecondary, c.surfaceRaised],
        ['textMuted on surface', c.textMuted, c.surface],
        ['textMuted on surfaceRaised', c.textMuted, c.surfaceRaised],
        ['textMuted on chipInactive', c.textMuted, c.chipInactive],
        ['onAction on action', c.onAction, c.action],
        ['onAction on expense', c.onAction, c.expense],
        ['onAction on warning', c.onAction, c.warning],
        ['actionTextOnSubtle on actionSubtle', c.actionTextOnSubtle, c.actionSubtle],
        ['heroText on heroBg', c.heroText, c.heroBg],
        ['heroSubtext on heroBg', c.heroSubtext, c.heroBg],
        ['expense on surfaceRaised', c.expense, c.surfaceRaised],
        ['expenseTextOnSubtle on expenseSubtle', c.expenseTextOnSubtle, c.expenseSubtle],
        ['income on surfaceRaised', c.income, c.surfaceRaised],
        ['incomeTextOnSubtle on incomeSubtle', c.incomeTextOnSubtle, c.incomeSubtle],
        ['transfer on surfaceRaised', c.transfer, c.surfaceRaised],
        ['transferTextOnSubtle on transferSubtle', c.transferTextOnSubtle, c.transferSubtle],
        ['warning on surfaceRaised', c.warning, c.surfaceRaised],
        ['warningTextOnSubtle on warningSubtle', c.warningTextOnSubtle, c.warningSubtle],
        ['toastText on toastBg', c.toastText, c.toastBg],
        ['toastAction on toastBg', c.toastAction, c.toastBg],
        ['actionTextOnSubtle on actionSubtle', c.actionTextOnSubtle, c.actionSubtle],
        ['textSecondary on chipInactive', c.textSecondary, c.chipInactive],
        ['accountCardTitle on accountCardBg', c.accountCardTitle, c.accountCardBg],
        ['accountCardBalance on accountCardBg', c.accountCardBalance, c.accountCardBg],
        ['accountCardTitle on accountCardSelectedBg', c.accountCardTitle, c.accountCardSelectedBg],
        ['accountCardSelectedAmount on accountCardSelectedBg', c.accountCardSelectedAmount, c.accountCardSelectedBg],
        ['accountCardSelectedBorder on accountPanelBg', c.accountCardSelectedBorder, c.accountPanelBg],
        ['text on accountTodayBg', c.text, c.accountTodayBg],
      ];
      for (const [name, fg, bg] of pairs) {
        const ratio = contrastRatio(fg, bg);
        expect(ratio, `${label} ${name} (${fg} on ${bg}) = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(
          4.5
        );
      }
    };

    checkSet('Light', LIGHT_COLORS);
    checkSet('Dark', DARK_COLORS);
  });

  it('骨架屏占位色与卡片表面可辨且为合法色值', () => {
    for (const [label, c] of [
      ['Light', LIGHT_COLORS],
      ['Dark', DARK_COLORS],
    ] as const) {
      expect(c.skeleton, `${label} skeleton`).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(c.skeletonHighlight, `${label} skeletonHighlight`).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(c.skeleton.toLowerCase()).not.toBe(c.surfaceRaised.toLowerCase());
      expect(c.skeletonHighlight.toLowerCase()).not.toBe(c.skeleton.toLowerCase());
    }
  });
});
