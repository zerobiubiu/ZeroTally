export const CONTENT_MAX_WIDTH = 680;
export const WIDE_LAYOUT_MIN_WIDTH = 600;
export const SHEET_MAX_WIDTH = 520;

export interface ContentLayout {
  isWide: boolean;
  /** 宽屏下核心内容区最大宽度；窄屏为 undefined（占满可用宽度） */
  contentMaxWidth: number | undefined;
  /** 宽屏下底部弹窗/浮层最大宽度；窄屏为 undefined */
  sheetMaxWidth: number | undefined;
}

/** 依据窗口宽度计算大屏约束：>= 600dp 时内容区限宽 680dp、居中弹窗限宽 520dp */
export function computeContentLayout(windowWidth: number): ContentLayout {
  const isWide = Number.isFinite(windowWidth) && windowWidth >= WIDE_LAYOUT_MIN_WIDTH;
  return {
    isWide,
    contentMaxWidth: isWide ? CONTENT_MAX_WIDTH : undefined,
    sheetMaxWidth: isWide ? SHEET_MAX_WIDTH : undefined,
  };
}

/** 供容器使用的居中限宽样式片段（宽屏生效，窄屏不注入任何额外约束） */
export function contentContainerLayoutStyle(layout: ContentLayout): {
  width: '100%';
  maxWidth?: number;
  alignSelf: 'center';
} {
  return {
    width: '100%',
    alignSelf: 'center',
    ...(layout.contentMaxWidth !== undefined ? { maxWidth: layout.contentMaxWidth } : {}),
  };
}
