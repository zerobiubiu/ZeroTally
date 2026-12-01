/**
 * 转账对方输入：仅在转账涉及欠款 / 借出账户时出现。
 * 留空沿用账户默认对方（占位提示），下方胶囊可一键选用该账户已有对方。
 */
import React from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { OptionChip } from '../../../shared/ui/OptionChip';
import { useTheme } from '../../../theme/theme-context';
import { MAX_COUNTERPARTY_LENGTH } from '../rules';

interface CounterpartyFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** 账户默认对方 */
  fallback: string;
  /** 该账户已有的对方名称 */
  suggestions: readonly string[];
}

export function CounterpartyField({
  value,
  onChange,
  fallback,
  suggestions,
}: CounterpartyFieldProps): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.sm }}>
      <View
        style={[
          styles.row,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
            gap: theme.spacing.sm,
          },
        ]}
      >
        <AppIcon name="person-outline" size={16} color={theme.colors.textMuted} />
        <TextInput
          accessibilityLabel="对方"
          value={value}
          onChangeText={onChange}
          maxLength={MAX_COUNTERPARTY_LENGTH}
          placeholder={fallback ? `对方：${fallback}` : '对方'}
          placeholderTextColor={theme.colors.placeholder}
          style={[styles.input, { color: theme.colors.text, fontSize: theme.fontSize.sm }]}
        />
      </View>
      {suggestions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: theme.spacing.xs, paddingTop: theme.spacing.xs }}
        >
          {suggestions.map((name) => (
            <OptionChip
              key={name}
              label={name}
              selected={value === name}
              onPress={() => {
                hapticLight();
                onChange(value === name ? '' : name);
              }}
            />
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  input: {
    flex: 1,
    paddingVertical: 8,
  },
});
