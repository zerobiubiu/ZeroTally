import { StyleSheet } from 'react-native';

export const batchRecordStyles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  datePill: {
    height: 32,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  quickSection: {
    gap: 6,
  },
  quickHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  quickScrollContent: {
    gap: 8,
    paddingRight: 4,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  clearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  quickChip: {
    height: 36,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  typeDot: {
    width: 6,
    height: 6,
    marginRight: 6,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 62,
    gap: 10,
  },
  rowRank: {
    minWidth: 18,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  rowIconCircle: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowDateBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  rowSubLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowIconBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRowBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  dock: {},
  bannerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderLeftWidth: 3,
    minHeight: 36,
  },
  bannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryStats: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  activeCard: {
    gap: 8,
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeIndexGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  activeIndexBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  rowDateChip: {
    height: 26,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  activeAmountWrap: {
    flex: 1,
    alignItems: 'flex-end',
    justifyContent: 'center',
    minHeight: 34,
  },
  amountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  activeMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaChip: {
    height: 32,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  noteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
  },
  noteInput: {
    flex: 1,
    paddingVertical: 5,
  },
  keyRow: {
    flexDirection: 'row',
  },
  keyCap: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
