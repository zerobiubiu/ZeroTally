import React, { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getCurrentMonthKey,
  getCurrentYear,
  getMonthDateRange,
  getTodayIsoDate,
  getYearDateRange,
  shiftIsoDate,
  shiftMonthKey,
} from '../../../shared/date/date';
import { hapticLight } from '../../../shared/haptics/haptics';
import { useCurrency } from '../../currency';
import { truncateExcessDecimalsInput } from '../../../shared/money/money';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import type { Category } from '../../categories/types';
import { DatePickerSheet } from './DatePickerSheet';

export interface SearchFilterValues {
  accountId: string | null;
  categoryId: string | null;
  startDate: string | null;
  endDate: string | null;
  minYuanText: string;
  maxYuanText: string;
}

const DATE_PRESETS = [
  { key: '7d', label: '近7天' },
  { key: 'month', label: '本月' },
  { key: '3m', label: '近3月' },
  { key: 'year', label: '今年' },
  { key: 'clear', label: '不限' },
] as const;

export function SearchFilterSheet({
  visible,
  values,
  accounts,
  rootCategories,
  onClose,
  onApply,
}: {
  visible: boolean;
  values: SearchFilterValues;
  accounts: readonly Account[];
  rootCategories: readonly Category[];
  onClose: () => void;
  onApply: (next: SearchFilterValues) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { baseCurrency } = useCurrency();
  const sheetRef = useRef<BottomSheetHandle>(null);

  const [prevVisible, setPrevVisible] = useState(false);
  const [draftAccountId, setDraftAccountId] = useState<string | null>(values.accountId);
  const [draftCategoryId, setDraftCategoryId] = useState<string | null>(values.categoryId);
  const [draftStartDate, setDraftStartDate] = useState<string | null>(values.startDate);
  const [draftEndDate, setDraftEndDate] = useState<string | null>(values.endDate);
  const [draftMinYuan, setDraftMinYuan] = useState(values.minYuanText);
  const [draftMaxYuan, setDraftMaxYuan] = useState(values.maxYuanText);
  const [dateTarget, setDateTarget] = useState<'start' | 'end' | null>(null);

  if (visible && !prevVisible) {
    setPrevVisible(true);
    setDraftAccountId(values.accountId);
    setDraftCategoryId(values.categoryId);
    setDraftStartDate(values.startDate);
    setDraftEndDate(values.endDate);
    setDraftMinYuan(values.minYuanText);
    setDraftMaxYuan(values.maxYuanText);
  } else if (!visible && prevVisible) {
    setPrevVisible(false);
  }

  const applyQuickDateRange = (preset: '7d' | 'month' | '3m' | 'year' | 'clear') => {
    hapticLight();
    const today = getTodayIsoDate();
    if (preset === 'clear') {
      setDraftStartDate(null);
      setDraftEndDate(null);
      return;
    }
    if (preset === '7d') {
      setDraftStartDate(shiftIsoDate(today, -6));
      setDraftEndDate(today);
      return;
    }
    if (preset === 'month') {
      const range = getMonthDateRange(getCurrentMonthKey());
      setDraftStartDate(range.start);
      setDraftEndDate(range.end);
      return;
    }
    if (preset === '3m') {
      const startMonth = shiftMonthKey(getCurrentMonthKey(), -2);
      setDraftStartDate(getMonthDateRange(startMonth).start);
      setDraftEndDate(today);
      return;
    }
    const yearRange = getYearDateRange(getCurrentYear());
    setDraftStartDate(yearRange.start);
    setDraftEndDate(yearRange.end);
  };

  const handleApply = () => {
    hapticLight();
    onApply({
      accountId: draftAccountId,
      categoryId: draftCategoryId,
      startDate: draftStartDate,
      endDate: draftEndDate,
      minYuanText: draftMinYuan,
      maxYuanText: draftMaxYuan,
    });
    sheetRef.current?.dismiss();
  };

  return (
    <>
      <BottomSheet
        ref={sheetRef}
        visible={visible}
        onClose={onClose}
        title="多维筛选"
        backdropLabel="关闭筛选面板"
        expandable={false}
        scrollable
        scrollMaxHeight={480}
        avoidKeyboard
        includeBottomInset={false}
        contentContainerStyle={{ padding: 16, gap: 18 }}
        footer={
          <View
            style={[
              styles.sheetFooter,
              {
                borderTopColor: theme.colors.divider,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            <Button
              label="重置"
              variant="secondary"
              onPress={() => {
                hapticLight();
                setDraftAccountId(null);
                setDraftCategoryId(null);
                setDraftStartDate(null);
                setDraftEndDate(null);
                setDraftMinYuan('');
                setDraftMaxYuan('');
              }}
              style={styles.flex}
            />
            <Button label="应用筛选" onPress={handleApply} style={styles.flex} />
          </View>
        }
      >
        <View>
          <Text style={[styles.sheetSectionLabel, { color: theme.colors.textMuted }]}>日期区间</Text>
          <View style={styles.presetRow}>
            {DATE_PRESETS.map((preset) => (
              <Pressable
                key={preset.key}
                accessibilityRole="button"
                onPress={() => applyQuickDateRange(preset.key)}
                style={({ pressed }) => [
                  styles.smallPill,
                  { backgroundColor: theme.colors.chipInactive, borderRadius: 8 },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>
                  {preset.label}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.rangeRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="选择起始日期"
              onPress={() => {
                Keyboard.dismiss();
                setDateTarget('start');
              }}
              style={({ pressed }) => [
                styles.rangeBox,
                { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={[
                  styles.tabular,
                  {
                    fontSize: 14,
                    color: draftStartDate ? theme.colors.text : theme.colors.placeholder,
                  },
                ]}
              >
                {draftStartDate || '起始日期'}
              </Text>
            </Pressable>
            <Text style={{ color: theme.colors.placeholder }}>至</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="选择截止日期"
              onPress={() => {
                Keyboard.dismiss();
                setDateTarget('end');
              }}
              style={({ pressed }) => [
                styles.rangeBox,
                { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={[
                  styles.tabular,
                  {
                    fontSize: 14,
                    color: draftEndDate ? theme.colors.text : theme.colors.placeholder,
                  },
                ]}
              >
                {draftEndDate || '截止日期'}
              </Text>
            </Pressable>
          </View>
        </View>

        <View>
          <Text style={[styles.sheetSectionLabel, { color: theme.colors.textMuted }]}>
            金额范围（{baseCurrency}）
          </Text>
          <View style={styles.rangeRow}>
            <TextInput
              accessibilityLabel="最小金额"
              value={draftMinYuan}
              onChangeText={(t) => setDraftMinYuan(truncateExcessDecimalsInput(t, baseCurrency))}
              inputMode="decimal"
              keyboardType="decimal-pad"
              placeholder="最低金额"
              placeholderTextColor={theme.colors.placeholder}
              style={[
                styles.rangeInput,
                styles.tabular,
                {
                  backgroundColor: theme.colors.surfaceGrouped,
                  color: theme.colors.text,
                  borderRadius: 10,
                },
              ]}
            />
            <Text style={{ color: theme.colors.placeholder }}>~</Text>
            <TextInput
              accessibilityLabel="最大金额"
              value={draftMaxYuan}
              onChangeText={(t) => setDraftMaxYuan(truncateExcessDecimalsInput(t, baseCurrency))}
              inputMode="decimal"
              keyboardType="decimal-pad"
              placeholder="最高金额"
              placeholderTextColor={theme.colors.placeholder}
              style={[
                styles.rangeInput,
                styles.tabular,
                {
                  backgroundColor: theme.colors.surfaceGrouped,
                  color: theme.colors.text,
                  borderRadius: 10,
                },
              ]}
            />
          </View>
        </View>

        <View>
          <Text style={[styles.sheetSectionLabel, { color: theme.colors.textMuted }]}>账户</Text>
          <View style={styles.wrapChips}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                setDraftAccountId(null);
              }}
              style={[
                styles.optionChip,
                {
                  backgroundColor:
                    draftAccountId === null
                      ? theme.colors.actionSurface
                      : theme.colors.chipInactive,
                  borderRadius: 10,
                },
              ]}
            >
              <Text
                style={{
                  color:
                    draftAccountId === null
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                  fontSize: 14,
                  fontWeight:
                    draftAccountId === null ? theme.fontWeight.semibold : theme.fontWeight.regular,
                }}
              >
                全部账户
              </Text>
            </Pressable>
            {accounts.map((acc) => {
              const selected = draftAccountId === acc.id;
              return (
                <Pressable
                  key={acc.id}
                  accessibilityRole="button"
                  onPress={() => {
                    hapticLight();
                    setDraftAccountId(selected ? null : acc.id);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSurface
                        : theme.colors.chipInactive,
                      borderRadius: 10,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected
                        ? theme.colors.actionTextOnSubtle
                        : theme.colors.textSecondary,
                      fontSize: 14,
                      fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    {acc.name}
                    {acc.isArchived ? '（已归档）' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View>
          <Text style={[styles.sheetSectionLabel, { color: theme.colors.textMuted }]}>分类</Text>
          <View style={styles.wrapChips}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                hapticLight();
                setDraftCategoryId(null);
              }}
              style={[
                styles.optionChip,
                {
                  backgroundColor:
                    draftCategoryId === null
                      ? theme.colors.actionSurface
                      : theme.colors.chipInactive,
                  borderRadius: 10,
                },
              ]}
            >
              <Text
                style={{
                  color:
                    draftCategoryId === null
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                  fontSize: 14,
                  fontWeight:
                    draftCategoryId === null ? theme.fontWeight.semibold : theme.fontWeight.regular,
                }}
              >
                全部分类
              </Text>
            </Pressable>
            {rootCategories.map((cat) => {
              const selected = draftCategoryId === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  accessibilityRole="button"
                  onPress={() => {
                    hapticLight();
                    setDraftCategoryId(selected ? null : cat.id);
                  }}
                  style={[
                    styles.optionChip,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSurface
                        : theme.colors.chipInactive,
                      borderRadius: 10,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected
                        ? theme.colors.actionTextOnSubtle
                        : theme.colors.textSecondary,
                      fontSize: 14,
                      fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </BottomSheet>

      <DatePickerSheet
        visible={dateTarget !== null}
        selectedDate={
          (dateTarget === 'start' ? draftStartDate : draftEndDate) || getTodayIsoDate()
        }
        onSelect={(iso) => {
          if (dateTarget === 'start') {
            setDraftStartDate(iso);
            if (draftEndDate && iso > draftEndDate) setDraftEndDate(iso);
          } else if (dateTarget === 'end') {
            setDraftEndDate(iso);
            if (draftStartDate && iso < draftStartDate) setDraftStartDate(iso);
          }
          setDateTarget(null);
        }}
        onClose={() => setDateTarget(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheetSectionLabel: { fontSize: 12, fontWeight: '600', marginBottom: 8 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  smallPill: { height: 30, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  rangeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rangeBox: { flex: 1, height: 40, paddingHorizontal: 12, justifyContent: 'center' },
  rangeInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: 12,
    fontSize: 14,
    includeFontPadding: false,
  },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optionChip: { height: 34, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  sheetFooter: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  tabular: { fontVariant: ['tabular-nums'] },
});
