/**
 * 通用汇率编辑弹窗：修改「1 原币 = X 目标币」汇率，支持记录页与账目详情复用。
 */
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import {
  formatExchangeRate,
  getCurrencyMeta,
  parseExchangeRateInput,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { BottomSheet } from '../../../shared/ui/BottomSheet';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';

export interface ExchangeRateSheetProps {
  visible: boolean;
  fromCurrency: CurrencyCode;
  toCurrency: CurrencyCode;
  initialRate: number;
  title?: string;
  description?: string;
  onClose: () => void;
  onSave: (rate: number) => Promise<void> | void;
}

export function ExchangeRateSheet({
  visible,
  fromCurrency,
  toCurrency,
  initialRate,
  title = '修改汇率',
  description,
  onClose,
  onSave,
}: ExchangeRateSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const [wasVisible, setWasVisible] = useState(visible);
  const [input, setInput] = useState(() => formatExchangeRate(initialRate));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setInput(formatExchangeRate(initialRate));
      setError(null);
      setSaving(false);
    }
  }

  const parsed = parseExchangeRateInput(input);
  const inverseText = parsed !== null ? formatExchangeRate(1 / parsed) : null;
  const fromMeta = getCurrencyMeta(fromCurrency);
  const toMeta = getCurrencyMeta(toCurrency);

  const handleSave = async () => {
    if (parsed === null || saving) {
      setError('请输入大于 0 的有效汇率（最多 8 位小数）');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存汇率失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={
        description ??
        `1 ${fromMeta.name}（${fromCurrency}）可兑换多少 ${toMeta.name}（${toCurrency}）`
      }
      backdropLabel="关闭汇率编辑"
      avoidKeyboard
      maxHeight="76%"
      includeBottomInset
    >
      <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg, gap: 12 }}>
        <View
          style={[
            styles.rateRow,
            {
              backgroundColor: theme.colors.surfaceGrouped,
              borderRadius: theme.radius.md,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.sm,
            },
          ]}
        >
          <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
            1 {fromCurrency} =
          </Text>
          <TextInput
            accessibilityLabel={`1 ${fromCurrency} 兑换 ${toCurrency} 的汇率`}
            value={input}
            onChangeText={(text) => {
              setInput(text.replace(/[^0-9.]/g, ''));
              if (error) setError(null);
            }}
            keyboardType="decimal-pad"
            inputMode="decimal"
            placeholder="0"
            placeholderTextColor={theme.colors.placeholder}
            selectionColor={theme.colors.action}
            style={[
              styles.input,
              styles.tabular,
              {
                color: theme.colors.text,
                backgroundColor: theme.colors.surface,
                borderColor: error ? theme.colors.expense : theme.colors.border,
                borderRadius: theme.radius.sm,
                paddingHorizontal: theme.spacing.sm,
              },
            ]}
          />
          <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
            {toCurrency}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: theme.colors.actionSubtle,
            borderRadius: theme.radius.md,
            paddingHorizontal: theme.spacing.md,
            paddingVertical: theme.spacing.sm,
          }}
        >
          <Text style={{ color: theme.colors.actionTextOnSubtle, fontSize: theme.fontSize.xs }}>
            {parsed !== null
              ? `反向：1 ${toCurrency} ≈ ${inverseText} ${fromCurrency}`
              : '请输入大于 0 的汇率，最多 8 位小数'}
          </Text>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12, marginTop: 2 }}>
            交易按保存的汇率折算为账本基准币；修改仅影响该笔或后续新记录，不改历史已保存快照。
          </Text>
        </View>

        {error ? (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.expense, fontSize: theme.fontSize.xs }}>
            {error}
          </Text>
        ) : null}

        <Button
          label={saving ? '保存中…' : '保存汇率'}
          loading={saving}
          disabled={parsed === null}
          onPress={() => void handleSave()}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
