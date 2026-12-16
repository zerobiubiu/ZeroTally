/**
 * 分类编辑弹窗共享样式、常量与快捷模板配置
 */
import { StyleSheet } from 'react-native';

export const ICON_COLS = 5;
export const MAX_NAME_LENGTH = 12;

export interface CategoryTemplate {
  key: string;
  label: string;
  name: string;
  icon: string;
  color: string;
}

export const EXPENSE_QUICK_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'food', label: '餐饮', name: '餐饮美食', icon: 'restaurant-outline', color: '#D97706' },
  { key: 'transport', label: '交通', name: '交通出行', icon: 'bus-outline', color: '#0284C7' },
  { key: 'shopping', label: '购物', name: '日用购物', icon: 'bag-handle-outline', color: '#DB2777' },
  { key: 'housing', label: '居家', name: '居家住房', icon: 'home-outline', color: '#0F766E' },
];

export const EXPENSE_MORE_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'medical', label: '医疗', name: '医疗健康', icon: 'medkit-outline', color: '#E11D48' },
  { key: 'fun', label: '娱乐', name: '休闲娱乐', icon: 'game-controller-outline', color: '#7C3AED' },
  { key: 'study', label: '教育', name: '学习教育', icon: 'book-outline', color: '#059669' },
  { key: 'social', label: '人情', name: '人情往来', icon: 'gift-outline', color: '#D97706' },
  {
    key: 'other',
    label: '其他',
    name: '其他支出',
    icon: 'ellipsis-horizontal-circle-outline',
    color: '#5C6479',
  },
];

export const INCOME_QUICK_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'salary', label: '工资', name: '职业薪酬', icon: 'briefcase-outline', color: '#059669' },
  { key: 'invest', label: '理财', name: '理财收益', icon: 'trending-up-outline', color: '#0F766E' },
  { key: 'redpacket', label: '红包', name: '红包礼金', icon: 'mail-open-outline', color: '#E11D48' },
  { key: 'refund', label: '报销', name: '退款报销', icon: 'return-down-back-outline', color: '#0284C7' },
];

export const INCOME_MORE_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'parttime', label: '兼职', name: '兼职劳务', icon: 'laptop-outline', color: '#7C3AED' },
  { key: 'interest', label: '利息', name: '存款利息', icon: 'mci:piggy-bank-outline', color: '#0F766E' },
  { key: 'family', label: '家人', name: '家人给付', icon: 'mci:heart-multiple-outline', color: '#DB2777' },
  {
    key: 'other_income',
    label: '其他',
    name: '其他收入',
    icon: 'add-circle-outline',
    color: '#5C6479',
  },
];

export function chunkItems<T>(items: readonly T[], cols: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }
  return rows;
}

export const categoryEditorStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 16,
    paddingBottom: 8,
  },
  headerIconBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderWidth: 1,
  },
  previewBadge: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderWidth: 1,
    marginTop: 10,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 8,
  },
  templateRow: {
    flexDirection: 'row',
    gap: 8,
  },
  templateChip: {
    flex: 1,
    minHeight: 64,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  nameLabelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  nameInput: {
    height: 46,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 0,
    fontSize: 16,
    textAlignVertical: 'center',
  },
  appearanceCard: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  appearanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  appearanceLabel: {
    width: 32,
    fontSize: 12,
  },
  colorRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  colorOuter: {
    width: 28,
    height: 28,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorDot: {
    width: 20,
    height: 20,
  },
  customColorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  customSwatch: {
    width: 22,
    height: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  customInput: {
    flex: 1,
    height: 34,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 0,
    fontSize: 12,
  },
  customApply: {
    height: 34,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  appearanceDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recentRow: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
  },
  recentCell: {
    width: 34,
    height: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  recordIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTile: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placementCard: {
    borderWidth: 1,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  placementLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 30,
  },
  placementDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  segmented: {
    flexDirection: 'row',
    padding: 3,
    gap: 2,
  },
  segment: {
    minWidth: 44,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  parentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  parentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  infoTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    marginTop: 8,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
    marginTop: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingBottom: 12,
  },
  footerBtn: {
    flex: 1,
    height: 46,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  currentIconTile: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    height: 40,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 0,
    fontSize: 14,
    textAlignVertical: 'center',
  },
  groupSelector: {
    height: 34,
    borderWidth: 1,
    marginTop: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  groupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  groupChip: {
    minHeight: 30,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  iconGrid: {
    padding: 8,
    gap: 4,
  },
  iconGridRow: {
    flexDirection: 'row',
    gap: 4,
  },
  iconCell: {
    flex: 1,
    height: 46,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandIconCell: {
    flex: 1,
    minHeight: 54,
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcons: {
    paddingVertical: 22,
    alignItems: 'center',
  },
});
