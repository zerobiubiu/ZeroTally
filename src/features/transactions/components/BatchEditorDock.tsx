import React, { type ComponentRef, type RefObject } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  getCurrencyDecimals,
  getCurrencyMeta,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../../categories/types';
import {
  evaluateAmountExpression,
  hasPendingOperation,
  type AmountKey,
} from '../amount-expression';
import type { BatchDraftRow, BatchRowStats } from '../batch-rules';
import { MAX_TRANSACTION_NOTE_LENGTH } from '../rules';
import { BatchKeypadGrid } from './BatchKeypadGrid';
import { batchRecordStyles as styles } from './BatchRecordStyles';

interface BatchEditorDockProps {
  bottomInset: number;
  formError: string | null;
  stats: BatchRowStats;
  saving: boolean;
  activeRow: BatchDraftRow | null;
  activeIndex: number;
  activeCategory: Category | undefined;
  activeCategoryLabel: string;
  activeAccountName: string;
  /** 当前行账户结算货币 */
  activeCurrency: CurrencyCode;
  /** 基准货币（合计折算展示） */
  baseCurrency: CurrencyCode;
  noteFocused: boolean;
  noteInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  onSubmitBatch: () => void;
  onOpenCategoryPicker: () => void;
  onOpenAccountPicker: () => void;
  onChangeNote: (note: string) => void;
  onNoteFocusChange: (focused: boolean) => void;
  onDismissSystemKeyboard: () => void;
  onPressKey: (key: AmountKey) => void;
  onClearAmount: () => void;
  onDuplicateActiveRow: () => void;
  onNextRow: () => void;
}

/**
 * 批量记账底部固定编辑坞：
 * 校验错误条 + 实时合计与全部入账按钮 + 当前行分类/账户/金额 + 备注输入框 + 内置 4×4 计算键盘。
 */
export function BatchEditorDock({
  bottomInset,
  formError,
  stats,
  saving,
  activeRow,
  activeIndex,
  activeCategory,
   activeCategoryLabel,
   activeAccountName,
   activeCurrency,
   baseCurrency,
   noteFocused,
  noteInputRef,
  onSubmitBatch,
  onOpenCategoryPicker,
  onOpenAccountPicker,
  onChangeNote,
  onNoteFocusChange,
  onDismissSystemKeyboard,
  onPressKey,
  onClearAmount,
  onDuplicateActiveRow,
  onNextRow,
}: BatchEditorDockProps): React.JSX.Element {
  const { theme } = useTheme();

  const activeExpr = activeRow?.amountExpr ?? '';
  const pendingOp = hasPendingOperation(activeExpr);
  const previewCents = pendingOp ? evaluateAmountExpression(activeExpr, activeCurrency) : null;
  const activeCurrencyMeta = getCurrencyMeta(activeCurrency);
  const activePlaceholder = getCurrencyDecimals(activeCurrency) === 0 ? '0' : '0.00';
  const activeTypeColor =
    activeRow?.type === 'income' ? theme.colors.income : theme.colors.expense;

  return (
    <View
      style={[
        styles.dock,
        {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.borderWidth.hairline,
        },
      ]}
    >
      {formError ? (
        <View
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

      <View
        style={[
          styles.summaryRow,
          {
            paddingHorizontal: theme.spacing.md,
            paddingTop: theme.spacing.sm,
            gap: theme.spacing.sm,
          },
        ]}
      >
        <View style={styles.flex}>
          <Text
            style={[
              styles.tabular,
              { color: theme.colors.textSecondary, fontSize: theme.fontSize.xs },
            ]}
          >
            {stats.validCount} 笔 · 支 {formatCentsToYuan(stats.expenseCents, baseCurrency)} · 收{' '}
            {formatCentsToYuan(stats.incomeCents, baseCurrency)}
          </Text>
        </View>
        <Button
          label={stats.validCount > 0 ? `全部入账（${stats.validCount}）` : '全部入账'}
          size="sm"
          onPress={onSubmitBatch}
          loading={saving}
          disabled={saving || stats.validCount === 0}
          style={{ borderRadius: theme.radius.sm }}
        />
      </View>

      {/* 当前行编辑条：分类（弹选收支+分类）/ 账户（弹选）/ 金额 */}
      <View
        style={[
          styles.activeBar,
          {
            paddingHorizontal: theme.spacing.md,
            paddingTop: theme.spacing.sm,
            gap: theme.spacing.sm,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`选择收支分类，当前 ${activeCategoryLabel || '未选'}`}
          disabled={!activeRow}
          onPress={onOpenCategoryPicker}
          style={({ pressed }) => [
            styles.metaChip,
            {
              backgroundColor:
                activeRow?.type === 'income'
                  ? theme.colors.incomeSubtle
                  : theme.colors.expenseSubtle,
              borderRadius: theme.radius.sm,
              opacity: activeRow ? 1 : theme.opacity.disabled,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          {activeCategory ? (
            <AppIcon
              name={toCategoryLineIcon(activeCategory.icon)}
              size={14}
              color={
                activeRow?.type === 'income'
                  ? theme.colors.incomeTextOnSubtle
                  : theme.colors.expenseTextOnSubtle
              }
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color:
                activeRow?.type === 'income'
                  ? theme.colors.incomeTextOnSubtle
                  : theme.colors.expenseTextOnSubtle,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {activeCategoryLabel || '选分类'}
          </Text>
          <AppIcon
            name="chevron-down"
            size={11}
            color={
              activeRow?.type === 'income'
                ? theme.colors.incomeTextOnSubtle
                : theme.colors.expenseTextOnSubtle
            }
          />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`选择账户，当前 ${activeRow ? activeAccountName || '未选' : '未选'}`}
          disabled={!activeRow}
          onPress={onOpenAccountPicker}
          style={({ pressed }) => [
            styles.metaChip,
            {
              backgroundColor: theme.colors.chipInactive,
              borderRadius: theme.radius.sm,
              opacity: activeRow ? 1 : theme.opacity.disabled,
            },
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
              fontWeight: theme.fontWeight.semibold,
            }}
          >
            {activeRow ? activeAccountName || '选账户' : '选账户'}
          </Text>
          <AppIcon name="chevron-down" size={11} color={theme.colors.textMuted} />
        </Pressable>

        <View style={styles.flex} />

        <View style={styles.amountDisplay}>
          <View style={styles.amountLine}>
            <Text
              style={{
                color: activeExpr ? activeTypeColor : theme.colors.textMuted,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
                marginRight: 2,
              }}
            >
              {activeCurrencyMeta.symbol}
            </Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}
              style={[
                styles.tabular,
                {
                  color: activeExpr ? activeTypeColor : theme.colors.textMuted,
                  fontSize: theme.fontSize.xxl,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {activeExpr || activePlaceholder}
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
              = {formatCentsToYuan(previewCents, activeCurrency)}
            </Text>
          ) : activeRow ? (
            <Text
              numberOfLines={1}
              style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}
            >
              第 {activeIndex + 1} 行 · 下一笔自动继承
            </Text>
          ) : null}
        </View>
      </View>

      {/* 备注（可选弹系统键盘，聚焦时收起内置键盘让位） */}
      <View
        style={[
          styles.noteWrap,
          {
            marginHorizontal: theme.spacing.md,
            marginTop: theme.spacing.xs,
            paddingHorizontal: theme.spacing.sm,
            backgroundColor: theme.colors.surfaceRaised,
            borderRadius: theme.radius.sm,
          },
        ]}
      >
        <AppIcon
          name="create-outline"
          size={16}
          color={noteFocused ? theme.colors.action : theme.colors.textMuted}
        />
        <TextInput
          ref={noteInputRef}
          accessibilityLabel="当前行备注"
          value={activeRow?.note ?? ''}
          editable={Boolean(activeRow)}
          onChangeText={onChangeNote}
          onFocus={() => onNoteFocusChange(true)}
          onBlur={() => onNoteFocusChange(false)}
          onSubmitEditing={onDismissSystemKeyboard}
          returnKeyType="done"
          placeholder={activeRow ? `第 ${activeIndex + 1} 行备注（选填）` : '备注（选填）'}
          placeholderTextColor={theme.colors.textMuted}
          maxLength={MAX_TRANSACTION_NOTE_LENGTH}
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
      </View>

      {!noteFocused ? (
        <BatchKeypadGrid
          bottomInset={bottomInset}
          hasActiveRow={Boolean(activeRow)}
          saving={saving}
          activeExpr={activeExpr}
          onPressKey={onPressKey}
          onClearAmount={onClearAmount}
          onDuplicateActiveRow={onDuplicateActiveRow}
          onNextRow={onNextRow}
        />
      ) : (
        <View style={{ paddingBottom: Math.max(bottomInset, theme.spacing.sm) }} />
      )}
    </View>
  );
}
