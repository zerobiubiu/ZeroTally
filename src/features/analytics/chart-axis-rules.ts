/**
 * 密集柱图横轴：标签固定 12px。超过 12 根时只显示首尾、选中柱和固定步长，避免缩到字号尺度以外。
 */
export function shouldShowDenseAxisLabel(
  index: number,
  total: number,
  selected: boolean,
): boolean {
  if (total <= 0 || index < 0 || index >= total) return false;
  if (total <= 12 || selected || index === 0 || index === total - 1) return true;
  const step = total > 24 ? 5 : 2;
  return index % step === 0;
}
