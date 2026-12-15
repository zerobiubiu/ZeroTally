/**
 * 分类管理列表行共享尺寸常量与样式定义
 */
import { StyleSheet } from 'react-native';

export const ROOT_ROW_HEIGHT = 64;
export const ROOT_CARD_GAP = 0;
export const ROOT_DRAG_STRIDE = ROOT_ROW_HEIGHT;
export const CHILD_ROW_HEIGHT = 50;
export const CHILD_PANEL_EXTRA_HEIGHT = 12;

export const SWIPE_BTN_WIDTH = 66;
export const SWIPE_MAX_OVERDRAG = 32;

export const categoryManageRowStyles = StyleSheet.create({
  rootItemShell: {
    position: 'relative',
  },
  swipeViewport: {
    position: 'relative',
    overflow: 'hidden',
  },
  rootRow: {
    height: ROOT_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rowLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rootIconWrap: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rootTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  rootTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  childCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  addSubBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsViewport: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  actionSlot: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: SWIPE_BTN_WIDTH,
  },
  actionFillExtend: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
  },
  actionBtn: {
    width: SWIPE_BTN_WIDTH,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionInner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  nestedChildrenPanel: {
    overflow: 'visible',
    paddingVertical: 2,
  },
  childRowWrap: {
    position: 'relative',
  },
  childRow: {
    height: CHILD_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  childIconWrap: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  childActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  childPillBtn: {
    height: 26,
    paddingHorizontal: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  childDivider: {
    marginLeft: 52,
    marginRight: 12,
    opacity: 0.7,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
