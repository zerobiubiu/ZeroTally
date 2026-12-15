/**
 * 账户图标选择弹窗共享常量、分组分行工具与样式定义
 */
import { StyleSheet } from 'react-native';
import { ACCOUNT_ICON_GROUPS } from '../../../shared/ui/icon-catalog';

export const GRID_COLUMNS = 4;
/** 搜索结果上限：「银行」这类宽泛词会命中数百个矢量图标 */
export const MAX_SEARCH_RESULTS = 120;
export const EDGE_RESISTANCE = 0.25;

export function chunkIntoRows(items: readonly string[], columns: number): string[][] {
  const rows: string[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

export const GROUP_ROWS_BY_KEY: Readonly<Record<string, readonly string[][]>> = Object.fromEntries(
  ACCOUNT_ICON_GROUPS.map((group) => [group.key, chunkIntoRows(group.icons, GRID_COLUMNS)])
);

export const accountIconPickerStyles = StyleSheet.create({
  headerBlock: {},
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    height: 40,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
  },
  groupChip: {
    height: 30,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pagerViewport: {
    flex: 1,
    overflow: 'hidden',
  },
  pagerTrack: {
    flex: 1,
    flexDirection: 'row',
  },
  pageScroll: {
    flex: 1,
  },
  grid: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  cell: {
    flex: 1,
    minHeight: 68,
    paddingHorizontal: 4,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellPlaceholder: {
    flex: 1,
  },
  checkDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 14,
    height: 14,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
});
