import { StyleSheet } from 'react-native';

export const batchRecordStyles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  datePill: {
    height: 30,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  quickChip: {
    height: 36,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  typeDot: {
    width: 6,
    height: 6,
    marginRight: 6,
  },
  rowCard: {
    gap: 6,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowAmountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  addRowBtn: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dock: {},
  errorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaChip: {
    height: 30,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '42%',
  },
  amountDisplay: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    maxWidth: '46%',
    minHeight: 42,
  },
  amountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  noteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
  },
  noteInput: {
    flex: 1,
    paddingVertical: 6,
  },
  keyRow: {
    flexDirection: 'row',
  },
  keyCap: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
