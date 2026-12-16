/** 系统字体放大达到 140% 起，总览卡双列指标切换为上下堆叠，避免大字号裁切 */
export const SUMMARY_STACK_FONT_SCALE_THRESHOLD = 1.4;

export function shouldStackSummaryColumns(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= SUMMARY_STACK_FONT_SCALE_THRESHOLD;
}
