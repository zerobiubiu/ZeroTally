/**
 * 记账键盘顶部校验提示与输入抬头区：
 * - 左侧备注输入（唤起系统键盘，带聚焦态与完成按钮）
 * - 右侧大号等宽金额展示、算式实时预览、空金额提示或当前分类标注
 */
import React, { type ComponentRef, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getCurrencyMeta, type CurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';

export interface RecordKeypadInputBarProps {
  noteInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  noteFocused: boolean;
  onFocusNote: () => void;
  onBlurNote: () => void;
  onDismissSystemKeyboard: () => void;
  note: string;
  onChangeNote: (text: string) => void;
  notePlaceholder: string;
  noteAccessibilityLabel: string;
  noteIconName: string;
  noteMaxLength: number;
  amountExpr: string;
  amountPlaceholder?: string;
  emptyAmountHint: string | null;
  amountColor: string;
  pendingOp: boolean;
  previewCents: number | null;
  selectedCategoryLabel: string | null;
  formError: string | null;
  currency?: CurrencyCode;
  /** 外币/跨币种汇率提示（点按金额区可打开汇率编辑） */
  rateHint?: string | null;
  onPressRate?: () => void;
  /** 当前分类近 30 天高频历史备注（最多 4 条，聚焦备注时才展示） */
  noteSuggestions?: readonly string[];
  /** 托盘展开时拦截备注输入聚焦：点击仅触发 onInterceptNotePress，收起后再聚焦输入法 */
  interceptNoteFocus?: boolean;
  onInterceptNotePress?: () => void;
}

export function RecordKeypadInputBar({
  noteInputRef,
  noteFocused,
  onFocusNote,
  onBlurNote,
  onDismissSystemKeyboard,
  note,
  onChangeNote,
  notePlaceholder,
  noteAccessibilityLabel,
  noteIconName,
  noteMaxLength,
  amountExpr,
  amountPlaceholder,
  emptyAmountHint,
  amountColor,
  pendingOp,
  previewCents,
  selectedCategoryLabel,
  formError,
  currency = 'CNY',
  rateHint = null,
  onPressRate,
  noteSuggestions = [],
  interceptNoteFocus = false,
  onInterceptNotePress,
}: RecordKeypadInputBarProps): React.JSX.Element {
  const { theme } = useTheme();
  const currencyMeta = getCurrencyMeta(currency);

  return (
    <>
      {/* 校验提示条 */}
      {formError ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.errorStrip,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              paddingHorizontal: theme.spacing.lg,
              paddingVertical: theme.spacing.sm,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={16}
            color={theme.colors.expenseTextOnSubtle}
          />
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
              flex: 1,
            }}
          >
            {formError}
          </Text>
        </View>
      ) : null}

      {/* 聚焦备注时在输入栏上方浮出该分类高频历史备注胶囊，点按填入并收起键盘 */}
      {noteFocused && noteSuggestions.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={{ backgroundColor: theme.colors.surfaceRaised }}
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.lg,
            paddingVertical: theme.spacing.sm,
            gap: theme.spacing.sm,
          }}
        >
          {noteSuggestions.map((suggestion) => (
            <Pressable
              key={suggestion}
              accessibilityRole="button"
              accessibilityLabel={`填入备注 ${suggestion}`}
              onPress={() => {
                onChangeNote(suggestion);
                onDismissSystemKeyboard();
              }}
              style={({ pressed }) => [
                styles.suggestionChip,
                {
                  backgroundColor: theme.colors.chipInactive,
                  borderRadius: theme.radius.full,
                  paddingHorizontal: theme.spacing.md,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  maxWidth: 180,
                }}
              >
                {suggestion}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {/* 输入抬头区：左备注（系统键盘），右金额 + 运算预览/当前分类（自制键盘） */}
      <View
        style={[
          styles.inputBar,
          {
            backgroundColor: theme.colors.surfaceRaised,
            paddingHorizontal: theme.spacing.md,
            paddingTop: theme.spacing.sm,
            paddingBottom: theme.spacing.xs,
          },
        ]}
      >
        <View
          style={[
            styles.noteWrap,
            noteFocused && {
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.sm,
              paddingHorizontal: theme.spacing.sm,
            },
          ]}
        >
          <AppIcon
            name={noteIconName}
            size={16}
            color={noteFocused ? theme.colors.action : theme.colors.textMuted}
          />
          <TextInput
            ref={noteInputRef}
            accessibilityLabel={noteAccessibilityLabel}
            value={note}
            onChangeText={onChangeNote}
            onFocus={onFocusNote}
            onBlur={onBlurNote}
            onSubmitEditing={onDismissSystemKeyboard}
            returnKeyType="done"
            placeholder={notePlaceholder}
            placeholderTextColor={theme.colors.textMuted}
            maxLength={noteMaxLength}
            style={[
              styles.noteInput,
              {
                color: theme.colors.text,
                fontSize: theme.fontSize.sm,
                marginLeft: theme.spacing.xs,
              },
            ]}
          />
          {noteFocused ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="收起文字键盘"
              onPress={onDismissSystemKeyboard}
              hitSlop={8}
              style={{ paddingLeft: theme.spacing.sm }}
            >
              <Text
                style={{
                  color: theme.colors.action,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                完成
              </Text>
            </Pressable>
          ) : null}
          {interceptNoteFocus ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={noteAccessibilityLabel}
              accessibilityHint="收起账户托盘并输入备注"
              onPress={onInterceptNotePress}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`金额 ${amountExpr || amountPlaceholder || '0.00'} ${currency}`}
          onPress={() => (rateHint && onPressRate ? onPressRate() : onDismissSystemKeyboard())}
          style={styles.amountDisplay}
        >
          <View style={styles.amountLine}>
            <Text
              style={{
                color: amountExpr ? amountColor : theme.colors.textMuted,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                marginRight: 2,
              }}
            >
              {currencyMeta.symbol}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}
              style={[
                styles.tabular,
                styles.amountValue,
                {
                  color: amountExpr ? amountColor : theme.colors.textMuted,
                  fontSize: theme.fontSize.xxl,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {amountExpr || amountPlaceholder || '0.00'}
            </Text>
          </View>
          {pendingOp && previewCents !== null ? (
            <Text
              numberOfLines={1}
              style={[
                styles.tabular,
                {
                  color: previewCents > 0 ? theme.colors.textMuted : theme.colors.expense,
                  fontSize: theme.fontSize.xs,
                },
              ]}
            >
              = {formatCentsToYuan(previewCents, currency)}
            </Text>
          ) : rateHint ? (
            <Text
              numberOfLines={1}
              style={{
                color: onPressRate ? theme.colors.action : theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
              }}
            >
              {rateHint}
              {onPressRate ? ' · 改' : ''}
            </Text>
          ) : !amountExpr && emptyAmountHint ? (
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
              }}
            >
              {emptyAmountHint}
            </Text>
          ) : selectedCategoryLabel ? (
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
              }}
            >
              {selectedCategoryLabel}
            </Text>
          ) : null}
        </Pressable>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  errorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  suggestionChip: {
    minHeight: 36,
    justifyContent: 'center',
  },
  noteWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
  },
  noteInput: {
    flex: 1,
    paddingVertical: 6,
  },
  amountDisplay: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    maxWidth: '52%',
    minHeight: 42,
  },
  amountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  amountValue: {
    textAlign: 'right',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
