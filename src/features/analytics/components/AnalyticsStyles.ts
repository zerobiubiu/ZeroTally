import { StyleSheet } from 'react-native';

export const CHART_BAR_MAX_HEIGHT = 96;
export const DAILY_BAR_MAX_HEIGHT = 112;

export const analyticsStyles = StyleSheet.create({
  card: {},
  allHeader: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  periodArrow: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodCenterBtn: {
    minHeight: 48,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiItem: {
    flex: 1,
    alignItems: 'center',
  },
  deltaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  deltaChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  subMetaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  subMetaItem: {
    flex: 1,
    alignItems: 'center',
  },
  highlightFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  dailyEmptyWrap: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  dailyPlotWrap: {
    position: 'relative',
    paddingTop: 6,
  },
  avgRefLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderStyle: 'dashed',
    zIndex: 1,
    alignItems: 'flex-end',
  },
  avgRefTag: {
    fontSize: 12,
    paddingHorizontal: 4,
    marginTop: -8,
  },
  dailyBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  dailyCol: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 4,
    paddingBottom: 2,
  },
  dailyBarSlot: {
    height: DAILY_BAR_MAX_HEIGHT,
    justifyContent: 'flex-end',
    alignItems: 'center',
    width: '100%',
  },
  dailyBar: {
    width: '66%',
    minWidth: 3,
    maxWidth: 8,
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  selectedDayPanel: {
    gap: 10,
  },
  selectedDayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectedDayTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  dayDetailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  selectedDayMetrics: {
    flexDirection: 'row',
    gap: 8,
  },
  selectedDayMetricCell: {
    flex: 1,
    alignItems: 'center',
  },
  legendRow: {
    flexDirection: 'row',
    gap: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  chartCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
  },
  barsWrap: {
    height: CHART_BAR_MAX_HEIGHT,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  bar: {
    borderRadius: 3,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  catBadge: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rankTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  rankValueGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  progressTrack: {
    height: 6,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
  },
  subListWrap: {
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  subCatRow: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  viewAllSubBtn: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  topTxRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  rankNumBadge: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
