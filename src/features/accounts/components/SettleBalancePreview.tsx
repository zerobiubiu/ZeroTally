/**
 * 平账弹窗上方信息与预览区：金额读数、实时差额、生成记录开关、分类入口与错误提示
 */
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { getCurrencyMeta, type CurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsPlain, formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { settleBalanceStyles as styles } from './SettleBalanceStyles';

export interface SettleBalancePreviewProps {
  isLiability: boolean;
  currency: CurrencyCode;
  accountBalanceCents: number;
  amountExpr: string;
  currentPlaceholder: string;
  pendingOp: boolean;
  evaluatedInputCents: number | null;
  parsedTargetCents: number | null;
  deltaCents: number | null;
  recordType: 'income' | 'expense' | null;
  isVirtualTransferOnly: boolean;
  recordDisallowedByDirection: boolean;
  effectiveGenerateRecord: boolean;
  selectedCategoryIcon?: string;
  selectedCategoryDisplayPath: string;
  error: string | null;
  onClear: () => void;
  onToggleGenerateRecord: () => void;
  onOpenCategoryPicker: () => void;
}

export function SettleBalancePreview({
  isLiability,
  currency,
  accountBalanceCents,
  amountExpr,
  currentPlaceholder,
  pendingOp,
  evaluatedInputCents,
  parsedTargetCents,
  deltaCents,
  recordType,
  isVirtualTransferOnly,
  recordDisallowedByDirection,
  effectiveGenerateRecord,
  selectedCategoryIcon,
  selectedCategoryDisplayPath,
  error,
  onClear,
  onToggleGenerateRecord,
  onOpenCategoryPicker,
}: SettleBalancePreviewProps): React.JSX.Element {
  const { theme } = useTheme();
  const currencyMeta = getCurrencyMeta(currency);

  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md }}>
      <View style={styles.fieldHeader}>
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {isLiability ? `实际待还欠款（${currencyMeta.code}）` : `实际余额（${currencyMeta.code}）`}
        </Text>
        {deltaCents !== null && deltaCents !== 0 ? (
          <Text
            style={[
              styles.tabular,
              {
                color: deltaCents > 0 ? theme.colors.income : theme.colors.expense,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {deltaCents > 0
              ? `${effectiveGenerateRecord ? '收入' : '调增'} +${formatCentsToYuan(deltaCents, currency)}`
              : `${effectiveGenerateRecord ? '支出' : '调减'} -${formatCentsToYuan(Math.abs(deltaCents), currency)}`}
          </Text>
        ) : null}
      </View>

      {/* 只读等宽金额展示框，由下方自制键盘直接输入 */}
      <View
        style={[
          styles.amountBox,
          {
            backgroundColor: theme.colors.surface,
            borderColor: error ? theme.colors.expense : theme.colors.action,
            borderRadius: theme.radius.md,
            marginTop: theme.spacing.sm,
          },
        ]}
      >
        <Text
          style={{
            color: amountExpr ? theme.colors.text : theme.colors.textMuted,
            fontSize: theme.fontSize.xl,
            fontWeight: theme.fontWeight.semibold,
            marginRight: theme.spacing.xs,
          }}
        >
          {currencyMeta.symbol}
        </Text>
        <View style={styles.amountValueWrap}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              styles.tabular,
              {
                color: amountExpr ? theme.colors.text : theme.colors.placeholder,
                fontSize: theme.fontSize.xxl,
                fontWeight: theme.fontWeight.semibold,
              },
            ]}
          >
            {amountExpr || currentPlaceholder}
          </Text>
          {pendingOp && evaluatedInputCents !== null ? (
            <Text
              numberOfLines={1}
              style={[
                styles.tabular,
                {
                  color:
                    isLiability && evaluatedInputCents < 0
                      ? theme.colors.expense
                      : theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                },
              ]}
            >
              = {formatCentsToYuan(evaluatedInputCents, currency)}
            </Text>
          ) : null}
        </View>
        {amountExpr.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空输入"
            hitSlop={8}
            onPress={onClear}
            style={({ pressed }) => [
              styles.clearBtn,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="close-circle" size={18} color={theme.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {/* 可选生成平账记录（debt/lent 仅可转账不展示；investment 余额减少时禁选支出记录） */}
      {!isVirtualTransferOnly ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{
            checked: effectiveGenerateRecord,
            disabled: recordDisallowedByDirection,
          }}
          disabled={recordDisallowedByDirection}
          onPress={() => {
            hapticLight();
            onToggleGenerateRecord();
          }}
          style={({ pressed }) => [
            styles.toggleRow,
            { marginTop: theme.spacing.md },
            recordDisallowedByDirection && { opacity: theme.opacity.disabled },
            pressed && !recordDisallowedByDirection && { opacity: theme.opacity.pressed },
          ]}
        >
          <AppIcon
            name={effectiveGenerateRecord ? 'checkbox' : 'square-outline'}
            size={20}
            color={effectiveGenerateRecord ? theme.colors.action : theme.colors.textMuted}
          />
          <Text
            style={{
              flex: 1,
              color: theme.colors.text,
              fontSize: theme.fontSize.sm,
              fontWeight: theme.fontWeight.regular,
              marginLeft: theme.spacing.sm,
            }}
          >
            {recordDisallowedByDirection
              ? '投资理财不支持支出记录，本次仅调整余额'
              : '生成平账记录（计入明细收支）'}
          </Text>
        </Pressable>
      ) : null}

      {/* 勾选生成记录且存在差额时：点按进入记一笔同款二级分类选择视图并预览备注 */}
      {effectiveGenerateRecord && recordType && parsedTargetCents !== null && deltaCents !== null ? (
        <View
          style={[
            styles.previewCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderWidth: theme.borderWidth.hairline,
              borderRadius: theme.radius.md,
              marginTop: theme.spacing.sm,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: theme.spacing.sm,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`选择平账${recordType === 'income' ? '收入' : '支出'}分类，当前${selectedCategoryDisplayPath}`}
            onPress={() => {
              hapticLight();
              onOpenCategoryPicker();
            }}
            style={({ pressed }) => [
              styles.categoryPickerRow,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <View style={styles.categoryPickerLeft}>
              <View
                style={[
                  styles.categoryIconDot,
                  {
                    backgroundColor: theme.colors.actionSubtle,
                    borderRadius: theme.radius.full,
                  },
                ]}
              >
                <AppIcon
                  name={toCategoryLineIcon(selectedCategoryIcon ?? 'ellipsis-horizontal-outline')}
                  size={14}
                  color={theme.colors.actionTextOnSubtle}
                />
              </View>
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                }}
              >
                平账分类
              </Text>
            </View>

            <View style={styles.categoryPickerRight}>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                  flexShrink: 1,
                }}
              >
                {selectedCategoryDisplayPath}
              </Text>
              <AppIcon name="chevron-forward" size={16} color={theme.colors.textMuted} />
            </View>
          </Pressable>

          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.textMuted,
              fontSize: 12,
              marginTop: 6,
            }}
          >
            备注：平账({formatCentsPlain(accountBalanceCents, true, currency)} ~ {formatCentsPlain(parsedTargetCents, true, currency)})
          </Text>
        </View>
      ) : null}

      {error ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              borderRadius: theme.radius.sm,
              marginTop: theme.spacing.sm,
              paddingHorizontal: theme.spacing.sm,
              paddingVertical: theme.spacing.xs,
            },
          ]}
        >
          <AppIcon
            name="alert-circle-outline"
            size={15}
            color={theme.colors.expenseTextOnSubtle}
          />
          <Text
            style={{
              color: theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
              marginLeft: theme.spacing.xs,
              flex: 1,
            }}
          >
            {error}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
