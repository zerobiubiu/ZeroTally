import { StyleSheet } from 'react-native';
import type { SlidingSegmentOption } from '../../../shared/ui/SlidingSegmentedControl';
import type { StatementDayRule } from '../types';

export const ACCOUNT_FORM_CARD_RADIUS = 16;
export const ACCOUNT_FORM_CONTROL_RADIUS = 10;

export const STATEMENT_DAY_RULE_OPTIONS: readonly SlidingSegmentOption<StatementDayRule>[] = [
  { value: 'next', label: '计入下一期' },
  { value: 'current', label: '计入本期' },
];

export const accountFormStyles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 12,
    paddingBottom: 24,
  },
  moduleGap: {
    marginTop: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  sectionTitleIndented: {
    paddingHorizontal: 20,
  },
  sectionTitleCard: {
    paddingHorizontal: 20,
  },
  templateGrid: {
    marginHorizontal: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  templateRow: {
    marginHorizontal: 16,
    flexDirection: 'row',
    gap: 8,
  },
  templatePill: {
    minHeight: 40,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  templatePillFlex: {
    flex: 1,
  },
  categorySummaryRow: {
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  categorySummaryText: {
    flex: 1,
    minWidth: 0,
  },
  categorySummaryTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  categorySummaryHint: {
    fontSize: 12,
    marginTop: 2,
  },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  lockBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  currencyValue: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  currencyCode: {
    fontSize: 16,
    fontWeight: '600',
  },
  currencyName: {
    flexShrink: 1,
    fontSize: 12,
  },
  currencyLockHint: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    fontSize: 12,
  },
  fieldHint: {
    fontSize: 12,
    lineHeight: 16,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
  },
  reminderRow: {
    flexDirection: 'row',
    padding: 12,
    gap: 8,
  },
  reminderPill: {
    flex: 1,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  ruleLabel: {
    fontSize: 14,
  },
  ruleSegmented: {
    width: 176,
  },
  card: {
    marginHorizontal: 16,
    overflow: 'hidden',
  },
  bankInfoToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconBadgeCorner: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 15,
    height: 15,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameInput: {
    flex: 1,
    minHeight: 40,
    paddingVertical: 4,
    fontSize: 16,
    fontWeight: '600',
    includeFontPadding: false,
  },
  clearInlineBtn: {
    paddingLeft: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountBlock: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  currencyPrefix: {
    fontSize: 20,
    fontWeight: '600',
    marginRight: 6,
    includeFontPadding: false,
  },
  amountHeroInput: {
    flex: 1,
    fontSize: 30,
    fontWeight: '600',
    paddingVertical: 2,
    minHeight: 40,
    includeFontPadding: false,
  },
  readonlyAmount: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'right',
  },
  compactRow: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  fixedLabel: {
    width: 68,
    fontSize: 14,
  },
  rowInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 8,
    fontSize: 16,
    includeFontPadding: false,
  },
  insetDivider: {
    height: 1,
    marginHorizontal: 16,
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  twoColLeft: {
    flex: 1,
    paddingVertical: 10,
    paddingLeft: 16,
    paddingRight: 12,
  },
  twoColRight: {
    flex: 1,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 16,
  },
  verticalDivider: {
    width: 1,
    height: 30,
  },
  gridLabel: {
    fontSize: 12,
  },
  gridInput: {
    marginTop: 2,
    minHeight: 26,
    paddingVertical: 2,
    fontSize: 16,
    includeFontPadding: false,
  },
  gridDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    minHeight: 26,
  },
  gridDateTrigger: {
    flex: 1,
    justifyContent: 'center',
    minHeight: 26,
  },
  gridDateText: {
    fontSize: 16,
  },
  gridDateAction: {
    paddingLeft: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    marginHorizontal: 16,
    flexDirection: 'row',
    gap: 8,
  },
  checkChip: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  manageSection: {
    marginTop: 18,
  },
  manageRow: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerBar: {
    borderTopWidth: 1,
    paddingTop: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
