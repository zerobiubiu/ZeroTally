/** 快捷卡片按行从左到右排布。普通网格与编辑态使用相同的尺寸和分页边界。 */
export const GRID_COLUMNS = 2;
export const GRID_ROWS_PER_PAGE = 3;
export const ITEMS_PER_PAGE = GRID_COLUMNS * GRID_ROWS_PER_PAGE;
export const QUICK_TILE_HEIGHT = 88;
export const GRID_GAP = 10;
export const ROW_STRIDE = QUICK_TILE_HEIGHT + GRID_GAP;
export const DELETE_BADGE_SIZE = 22;
export const DELETE_BADGE_OFFSET = 6;

export interface QuickGridLayout {
  width: number;
  inset: number;
  top: number;
  cardWidth: number;
}

export function quickGridLayout(width: number, inset: number, top: number): QuickGridLayout {
  const cardWidth = (width - 2 * inset - (GRID_COLUMNS - 1) * GRID_GAP) / GRID_COLUMNS;
  return { width, inset, top, cardWidth };
}

/** 卡片左上角在整条分页轨道中的坐标。 */
export function quickGridPosition(layout: QuickGridLayout, index: number) {
  const page = Math.floor(index / ITEMS_PER_PAGE);
  const row = Math.floor((index % ITEMS_PER_PAGE) / GRID_COLUMNS);
  return {
    x: page * layout.width + layout.inset + (index % GRID_COLUMNS) * (layout.cardWidth + GRID_GAP),
    y: layout.top + row * ROW_STRIDE,
  };
}

/** 起拖必须命中真实卡片；落点取最近的格子，末页空位吸附到最后一张。 */
export function quickGridIndex(
  layout: QuickGridLayout,
  page: number,
  count: number,
  x: number,
  y: number,
  phase: 'start' | 'drop'
): number | null {
  const col = Math.min(GRID_COLUMNS - 1, Math.max(0,
    Math.floor((x - layout.inset + GRID_GAP / 2) / (layout.cardWidth + GRID_GAP))
  ));
  const row = Math.min(GRID_ROWS_PER_PAGE - 1, Math.max(0,
    Math.floor((y - layout.top + GRID_GAP / 2) / ROW_STRIDE)
  ));
  const index = page * ITEMS_PER_PAGE + row * GRID_COLUMNS + col;
  if (phase === 'drop') return Math.min(index, count - 1);
  const dx = x - layout.inset - col * (layout.cardWidth + GRID_GAP);
  const dy = y - layout.top - row * ROW_STRIDE;
  if (index >= count || dx < 0 || dx > layout.cardWidth || dy < 0 || dy > QUICK_TILE_HEIGHT) {
    return null;
  }
  return index;
}

/** 只空出目标格，沿途卡片按顺序让位，不直接对调首尾两张。 */
export function previewQuickGridIndex(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < index && index <= to) return index - 1;
  if (to <= index && index < from) return index + 1;
  return index;
}

/** 判断坐标是否落在某张卡片右上角红色减号按钮热区，避免点删除时误启拖拽。 */
export function isQuickDeleteBadgeHit(
  layout: QuickGridLayout,
  page: number,
  count: number,
  x: number,
  y: number
): boolean {
  const pageStart = page * ITEMS_PER_PAGE;
  const pageEnd = Math.min(count, pageStart + ITEMS_PER_PAGE);
  for (let i = pageStart; i < pageEnd; i += 1) {
    const pos = quickGridPosition(layout, i);
    const localX = pos.x - page * layout.width;
    const centerX = localX + layout.cardWidth + DELETE_BADGE_OFFSET - DELETE_BADGE_SIZE / 2;
    const centerY = pos.y - DELETE_BADGE_OFFSET + DELETE_BADGE_SIZE / 2;
    if (Math.abs(x - centerX) <= 20 && Math.abs(y - centerY) <= 20) {
      return true;
    }
  }
  return false;
}

export function quickGridEdgePage(x: number, width: number, page: number, pageCount: number) {
  const edge = 26;
  if (x <= edge && page > 0) return page - 1;
  if (x >= width - edge && page + 1 < pageCount) return page + 1;
  return page;
}
