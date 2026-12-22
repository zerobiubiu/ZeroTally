/**
 * 账户结算货币选择弹窗：两列网格展示 16 种支持币种（符号、代码、中文名与小数位），
 * 点选即更新账户表单并收起；与账户图标选择共用统一 BottomSheet。
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
  type CurrencyMeta,
} from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BottomSheet } from '../../../shared/ui/BottomSheet';
import { useTheme } from '../../../theme/theme-context';

export interface AccountCurrencyPickerSheetProps {
  visible: boolean;
  selectedCurrency: CurrencyCode;
  onSelect: (currency: CurrencyCode) => void;
  onClose: () => void;
}

function chunkCurrencyRows(
  currencies: readonly CurrencyMeta[]
): readonly (readonly CurrencyMeta[])[] {
  const rows: CurrencyMeta[][] = [];
  for (let index = 0; index < currencies.length; index += 2) {
    rows.push(currencies.slice(index, index + 2));
  }
  return rows;
}

export function AccountCurrencyPickerSheet({
  visible,
  selectedCurrency,
  onSelect,
  onClose,
}: AccountCurrencyPickerSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const rows = React.useMemo(() => chunkCurrencyRows(SUPPORTED_CURRENCIES), []);

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="选择结算货币"
      subtitle="账户余额、限额与流水均按所选币种记录"
      backdropLabel="关闭结算货币选择"
      scrollable
      maxHeight="74%"
      includeBottomInset
    >
      <View
        style={[
          styles.content,
          {
            paddingHorizontal: theme.spacing.lg,
            paddingTop: theme.spacing.md,
            paddingBottom: theme.spacing.lg,
            gap: 8,
          },
        ]}
      >
        {rows.map((row) => (
          <View key={row.map((item) => item.code).join('-')} style={styles.row}>
            {row.map((meta) => {
              const selected = meta.code === selectedCurrency;
              return (
                <Pressable
                  key={meta.code}
                  accessibilityRole="button"
                  accessibilityLabel={`结算货币 ${meta.name} ${meta.code}`}
                  accessibilityState={{ selected }}
                  onPress={() => {
                    hapticLight();
                    onSelect(meta.code);
                  }}
                  style={({ pressed }) => [
                    styles.tile,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSurface
                        : theme.colors.chipInactive,
                      borderRadius: 12,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <View
                    style={[
                      styles.symbolBadge,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: 9,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        color: selected
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textSecondary,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {meta.symbol}
                    </Text>
                  </View>
                  <View style={styles.labelBlock}>
                    <View style={styles.codeRow}>
                      <Text
                        numberOfLines={1}
                        style={{
                          color: selected
                            ? theme.colors.actionTextOnSubtle
                            : theme.colors.text,
                          fontSize: theme.fontSize.sm,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        {meta.code}
                      </Text>
                      {meta.decimals === 0 ? (
                        <Text
                          style={{
                            color: selected
                              ? theme.colors.actionTextOnSubtle
                              : theme.colors.textMuted,
                            fontSize: 10,
                            marginLeft: 4,
                          }}
                        >
                          无小数
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{
                        color: selected
                          ? theme.colors.actionTextOnSubtle
                          : theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                        marginTop: 1,
                      }}
                    >
                      {meta.name}
                    </Text>
                  </View>
                  {selected ? (
                    <View style={styles.checkBadge} pointerEvents="none">
                      <AppIcon name="checkmark-circle" size={16} color={theme.colors.action} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  tile: {
    flex: 1,
    minHeight: 56,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  symbolBadge: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  labelBlock: {
    flex: 1,
    minWidth: 0,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  checkBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
  },
});
