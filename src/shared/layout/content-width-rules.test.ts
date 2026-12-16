import { describe, expect, it } from 'vitest';
import {
  CONTENT_MAX_WIDTH,
  SHEET_MAX_WIDTH,
  computeContentLayout,
  contentContainerLayoutStyle,
} from './content-width-rules';

describe('宽屏内容宽度约束纯规则', () => {
  it('窄屏不注入最大宽度限制', () => {
    const layout = computeContentLayout(360);
    expect(layout).toEqual({ isWide: false, contentMaxWidth: undefined, sheetMaxWidth: undefined });
    expect(contentContainerLayoutStyle(layout)).toEqual({ width: '100%', alignSelf: 'center' });
  });

  it('>=600dp 启用 680 内容宽与 520 弹窗宽，并保留居中样式', () => {
    const layout = computeContentLayout(600);
    expect(layout).toEqual({
      isWide: true,
      contentMaxWidth: CONTENT_MAX_WIDTH,
      sheetMaxWidth: SHEET_MAX_WIDTH,
    });
    expect(CONTENT_MAX_WIDTH).toBe(680);
    expect(SHEET_MAX_WIDTH).toBe(520);
    expect(contentContainerLayoutStyle(layout)).toEqual({
      width: '100%',
      alignSelf: 'center',
      maxWidth: 680,
    });
  });

  it('非法宽度按窄屏处理', () => {
    expect(computeContentLayout(Number.NaN).isWide).toBe(false);
  });
});
