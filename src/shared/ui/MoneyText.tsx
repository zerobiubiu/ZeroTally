import React from 'react';
import {
  StyleSheet,
  Text,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { useTheme } from '../../theme/theme-context';
import { maskSensitiveAmount } from '../privacy/mask';
import {
  buildMoneyAccessibilityLabel,
  type MoneyAccessibilityKind,
} from '../money/money-accessibility';

export type MoneyTextTone =
  | 'default'
  | 'expense'
  | 'income'
  | 'transfer'
  | 'muted'
  | 'hero'
  | 'custom';

export interface MoneyTextProps {
  /** 已格式化金额文本（如 -¥28.00、+¥1,200.00、****） */
  text: string;
  /** 隐私模式下替换为 **** */
  amountsHidden?: boolean;
  tone?: MoneyTextTone;
  /** tone='custom' 或需局部语义色时显式指定 */
  color?: string;
  fontSize?: number;
  fontWeight?: TextStyle['fontWeight'];
  lineHeight?: number;
  numberOfLines?: number;
  adjustsFontSizeToFit?: boolean;
  minimumFontScale?: number;
  maxFontSizeMultiplier?: number;
  allowFontScaling?: boolean;
  /** 用于生成读屏语义（金额 / 支出 / 收入 / 转账 / 余额） */
  kind?: MoneyAccessibilityKind;
  accessibilityLabel?: string;
  /** 读屏标签里附加的业务上下文，如「午餐」 */
  contextLabel?: string;
  style?: StyleProp<TextStyle>;
}

/**
 * 统一金额文本：等宽数字、隐私脱敏、语义色与完整读屏标签的唯一封装。
 */
export function MoneyText({
  text,
  amountsHidden = false,
  tone = 'default',
  color,
  fontSize,
  fontWeight,
  lineHeight,
  numberOfLines,
  adjustsFontSizeToFit,
  minimumFontScale,
  maxFontSizeMultiplier,
  allowFontScaling,
  kind = 'amount',
  accessibilityLabel,
  contextLabel,
  style,
}: MoneyTextProps): React.JSX.Element {
  const { theme } = useTheme();
  const displayText = maskSensitiveAmount(text, amountsHidden);
  const resolvedColor =
    color ??
    (tone === 'custom'
      ? theme.colors.text
      : tone === 'expense'
        ? theme.colors.expense
        : tone === 'income'
          ? theme.colors.income
          : tone === 'transfer'
            ? theme.colors.transfer
            : tone === 'muted'
              ? theme.colors.textMuted
              : tone === 'hero'
                ? theme.colors.heroText
                : theme.colors.text);
  const baseLabel = buildMoneyAccessibilityLabel(displayText, kind);
  const fullLabel =
    accessibilityLabel ?? (contextLabel ? `${contextLabel}，${baseLabel}` : baseLabel);

  return (
    <Text
      accessibilityLabel={fullLabel}
      numberOfLines={numberOfLines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      minimumFontScale={minimumFontScale}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      allowFontScaling={allowFontScaling}
      style={[
        styles.tabular,
        {
          color: resolvedColor,
          fontSize: fontSize ?? theme.fontSize.base,
          fontWeight: fontWeight ?? theme.fontWeight.semibold,
          ...(lineHeight !== undefined ? { lineHeight } : null),
        },
        style,
      ]}
    >
      {displayText}
    </Text>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
