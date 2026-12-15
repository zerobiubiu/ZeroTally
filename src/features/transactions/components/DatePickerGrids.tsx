import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../../theme/theme-context';

const WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export function DatePickerDayGrid({
  calendarWeeks,
  selectedDate,
  todayIso,
  onPickDate,
}: {
  calendarWeeks: readonly (readonly (string | null)[])[];
  selectedDate: string;
  todayIso: string;
  onPickDate: (isoDate: string) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View>
      <View style={[styles.weekRow, { marginTop: theme.spacing.sm }]}>
        {WEEKDAY_HEADERS.map((wd) => (
          <View key={wd} style={styles.weekdayCell}>
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>{wd}</Text>
          </View>
        ))}
      </View>

      <View style={{ marginTop: theme.spacing.xs, gap: 2 }}>
        {calendarWeeks.map((week, weekIdx) => (
          <View key={weekIdx} style={styles.weekRow}>
            {week.map((iso, dayIdx) => {
              if (!iso) {
                return <View key={`pad_${dayIdx}`} style={styles.dayCell} />;
              }
              const selected = iso === selectedDate;
              const isToday = iso === todayIso;
              const dayNum = Number(iso.slice(8, 10));

              return (
                <Pressable
                  key={iso}
                  accessibilityRole="button"
                  accessibilityLabel={iso}
                  accessibilityState={{ selected }}
                  onPress={() => onPickDate(iso)}
                  style={styles.dayCell}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      {
                        backgroundColor: selected ? theme.colors.action : 'transparent',
                        borderColor: !selected && isToday ? theme.colors.action : 'transparent',
                        borderWidth: !selected && isToday ? theme.borderWidth.hairline : 0,
                        borderRadius: theme.radius.full,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: selected
                            ? theme.colors.onAction
                            : isToday
                              ? theme.colors.action
                              : theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight:
                            selected || isToday
                              ? theme.fontWeight.semibold
                              : theme.fontWeight.regular,
                        },
                      ]}
                    >
                      {dayNum}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

export function DatePickerMonthGrid({
  monthRows,
  viewYear,
  selectedMonthKey,
  currentMonthKey,
  onSelectMonth,
}: {
  monthRows: readonly (readonly number[])[];
  viewYear: number;
  selectedMonthKey: string;
  currentMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={[styles.gridPanel, { gap: theme.spacing.sm }]}>
      {monthRows.map((row, rowIdx) => (
        <View key={rowIdx} style={[styles.gridRow, { gap: theme.spacing.sm }]}>
          {row.map((monthNum) => {
            const key = `${viewYear}-${String(monthNum).padStart(2, '0')}`;
            const selected = key === selectedMonthKey;
            const isCurrent = key === currentMonthKey;

            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`${viewYear}年${monthNum}月`}
                accessibilityState={{ selected }}
                onPress={() => onSelectMonth(key)}
                style={({ pressed }) => [
                  styles.gridOption,
                  {
                    backgroundColor: selected ? theme.colors.action : theme.colors.surface,
                    borderColor: !selected && isCurrent ? theme.colors.action : 'transparent',
                    borderWidth: !selected && isCurrent ? theme.borderWidth.hairline : 0,
                    borderRadius: theme.radius.md,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: selected
                        ? theme.colors.onAction
                        : isCurrent
                          ? theme.colors.action
                          : theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight:
                        selected || isCurrent
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                    },
                  ]}
                >
                  {monthNum}月
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

export function DatePickerYearGrid({
  yearRows,
  selectedYear,
  currentYear,
  onSelectYear,
}: {
  yearRows: readonly (readonly number[])[];
  selectedYear: number;
  currentYear: number;
  onSelectYear: (year: number) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={[styles.gridPanel, { gap: theme.spacing.sm }]}>
      {yearRows.map((row, rowIdx) => (
        <View key={rowIdx} style={[styles.gridRow, { gap: theme.spacing.sm }]}>
          {row.map((yr) => {
            const selected = yr === selectedYear;
            const isCurrent = yr === currentYear;

            return (
              <Pressable
                key={yr}
                accessibilityRole="button"
                accessibilityLabel={`${yr}年`}
                accessibilityState={{ selected }}
                onPress={() => onSelectYear(yr)}
                style={({ pressed }) => [
                  styles.gridOption,
                  {
                    backgroundColor: selected ? theme.colors.action : theme.colors.surface,
                    borderColor: !selected && isCurrent ? theme.colors.action : 'transparent',
                    borderWidth: !selected && isCurrent ? theme.borderWidth.hairline : 0,
                    borderRadius: theme.radius.md,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: selected
                        ? theme.colors.onAction
                        : isCurrent
                          ? theme.colors.action
                          : theme.colors.text,
                      fontSize: theme.fontSize.base,
                      fontWeight:
                        selected || isCurrent
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                    },
                  ]}
                >
                  {yr}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  weekRow: { flexDirection: 'row' },
  weekdayCell: { flex: 1, height: 28, alignItems: 'center', justifyContent: 'center' },
  dayCell: { flex: 1, height: 39, alignItems: 'center', justifyContent: 'center' },
  dayCircle: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  gridPanel: { paddingVertical: 16 },
  gridRow: { flexDirection: 'row' },
  gridOption: { flex: 1, height: 58, alignItems: 'center', justifyContent: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
});
