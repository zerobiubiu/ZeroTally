import React, { type ComponentRef, type RefObject } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  getCurrencyDecimals,
  getCurrencyMeta,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { formatRelativeDateLabel } from '../../../shared/date/date';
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
import type { DeletedBatchRowUndo } from './useBatchRecord';

interface BatchEditorDockProps {
  bottomInset: number;
  formError: string | null;
  deletedUndo: DeletedBatchRowUndo | null;
  stats: BatchRowStats;
  hasMixedCurrency: boolean;
  saving: boolean;
  activeRow: BatchDraftRow | null;
  activeIndex: number;
  activeRowDate: string;
  activeHasCustomDate: boolean;
  activeCategory: Category | undefined;
  activeCategoryLabel: string;
  activeAccountName: string;
  /** 当前行账户结算货币 */
  activeCurrency: CurrencyCode;
  /** 基准货币（合计折算展示） */
  baseCurrency: CurrencyCode;
  noteFocused: boolean;
  noteInputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  onUndoDelete: () => void;
  onSubmitBatch: () => void;
  onOpenRowDatePicker: () => void;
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
 * 批量记账底部固定编辑坞（零挤压 3 层布局）：
 * 1. 按需错误条 / 删除撤销条 + 实时分色合计与主提交按钮
 * 2. 当前行独立卡片（第 N 行 + 单行日期 + 大号金额；分类 + 账户宽敞并排；备注输入）
 * 3. 内置 4×4 计算键盘（0 位小数禁小数点，待运算时显示「= 下一笔」）
 */
export function BatchEditorDock({
  bottomInset,
  formError,
  deletedUndo,
  stats,
  hasMixedCurrency,
  saving,
  activeRow,
  activeIndex,
  activeRowDate,
  activeHasCustomDate,
  activeCategory,
  activeCategoryLabel,
  activeAccountName,
  activeCurrency,
  baseCurrency,
  noteFocused,
  noteInputRef,
  onUndoDelete,
  onSubmitBatch,
  onOpenRowDatePicker,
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
  const activeDecimals = getCurrencyDecimals(activeCurrency);
  const activePlaceholder = activeDecimals === 0 ? '0' : '0.00';
  const activeTypeColor =
    activeRow?.type === 'income' ? theme.colors.income : theme.colors.expense;
  const activeDateLabel = formatRelativeDateLabel(activeRowDate);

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
          accessibilityLiveRegion="polite"
          style={[
            styles.bannerStrip,
            {
              backgroundColor: theme.colors.expenseSubtle,
              borderLeftColor: theme.colors.expense,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: 6,
            },
          ]}
        >
          <View style={styles.bannerLeft}>
            <AppIcon
              name="alert-circle-outline"
              size={15}
              color={theme.colors.expenseTextOnSubtle}
            />
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.expenseTextOnSubtle,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
                marginLeft: 6,
                flex: 1,
              }}
            >
              {formError}
            </Text>
          </View>
        </View>
      ) : deletedUndo ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.bannerStrip,
            {
              backgroundColor: theme.colors.actionSurface,
              borderLeftColor: theme.colors.action,
              paddingHorizontal: theme.spacing.md,
              paddingVertical: 6,
            },
          ]}
        >
          <View style={styles.bannerLeft}>
            <AppIcon name="arrow-undo-outline" size={15} color={theme.colors.actionTextOnSubtle} />
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.xs,
                marginLeft: 6,
                flex: 1,
              }}
            >
              已删除「{deletedUndo.label}」
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="撤销删除刚才的草稿行"
            hitSlop={8}
            onPress={onUndoDelete}
            style={({ pressed }) => [
              { paddingLeft: 12 },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              style={{
                color: theme.colors.action,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              撤销
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* 层 1：分色实时合计 + 主提交按钮 */}
      <View
        style={[
          styles.summaryRow,
          {
            paddingHorizontal: theme.spacing.md,
            paddingTop: theme.spacing.sm,
          },
        ]}
      >
        <View style={styles.summaryStats}>
          {stats.validCount === 0 ? (
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
              输入金额开始批量记账
            </Text>
          ) : (
            <>
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.text,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {stats.validCount} 笔
              </Text>
              {stats.expenseCents > 0 ? (
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.expense,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  支 {formatCentsToYuan(stats.expenseCents, baseCurrency)}
                </Text>
              ) : null}
              {stats.incomeCents > 0 ? (
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: theme.colors.income,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  收 {formatCentsToYuan(stats.incomeCents, baseCurrency)}
                </Text>
              ) : null}
              {hasMixedCurrency ? (
                <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
                  折算{baseCurrency}
                </Text>
              ) : null}
            </>
          )}
        </View>
        <Button
          label={stats.validCount > 0 ? `全部入账（${stats.validCount}）` : '全部入账'}
          size="sm"
          onPress={onSubmitBatch}
          loading={saving}
          disabled={saving || stats.validCount === 0}
          style={{ borderRadius: theme.radius.md }}
        />
      </View>

      {/* 层 2：当前行宽敞编辑卡（序号+单行日期+金额；分类+账户；备注） */}
      <View
        style={[
          styles.activeCard,
          {
            backgroundColor: theme.colors.surfaceRaised,
            borderColor: theme.colors.border,
            borderWidth: theme.borderWidth.hairline,
            borderRadius: theme.radius.md,
            marginHorizontal: theme.spacing.md,
            marginTop: theme.spacing.sm,
            paddingHorizontal: theme.spacing.sm,
            paddingVertical: theme.spacing.sm,
          },
        ]}
      >
        <View style={styles.activeTopRow}>
          <View style={styles.activeIndexGroup}>
            <View
              style={[
                styles.activeIndexBadge,
                {
                  backgroundColor: theme.colors.chipInactive,
                  borderRadius: theme.radius.sm,
                },
              ]}
            >
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {activeRow ? `第 ${activeIndex + 1} 行` : '未选中'}
              </Text>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`选择第 ${activeIndex + 1} 行记账日期，当前 ${activeDateLabel}`}
              disabled={!activeRow}
              onPress={onOpenRowDatePicker}
              style={({ pressed }) => [
                styles.rowDateChip,
                {
                  backgroundColor: activeHasCustomDate
                    ? theme.colors.actionSurface
                    : theme.colors.surfaceGrouped,
                  borderRadius: theme.radius.sm,
                  opacity: activeRow ? 1 : theme.opacity.disabled,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon
                name="calendar-outline"
                size={12}
                color={activeHasCustomDate ? theme.colors.action : theme.colors.textMuted}
              />
              <Text
                style={[
                  styles.tabular,
                  {
                    color: activeHasCustomDate
                      ? theme.colors.actionTextOnSubtle
                      : theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {activeDateLabel}
              </Text>
            </Pressable>
          </View>

          <View style={styles.activeAmountWrap}>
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
                    fontSize: 11,
                  },
                ]}
              >
                = {formatCentsToYuan(previewCents, activeCurrency)}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.activeMetaRow}>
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
            <AppIcon name="wallet-outline" size={13} color={theme.colors.textMuted} />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {activeRow
                ? `${activeAccountName || '选账户'}${activeCurrency !== baseCurrency ? ` · ${activeCurrency}` : ''}`
                : '选账户'}
            </Text>
            <AppIcon name="chevron-down" size={11} color={theme.colors.textMuted} />
          </Pressable>
        </View>

        <View
          style={[
            styles.noteWrap,
            {
              paddingHorizontal: theme.spacing.sm,
              backgroundColor: theme.colors.surfaceGrouped,
              borderRadius: theme.radius.sm,
            },
          ]}
        >
          <AppIcon
            name="create-outline"
            size={15}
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
      </View>

      {/* 层 3：内置 4×4 计算键盘 */}
      {!noteFocused ? (
        <BatchKeypadGrid
          bottomInset={bottomInset}
          hasActiveRow={Boolean(activeRow)}
          saving={saving}
          activeExpr={activeExpr}
          allowDecimal={activeDecimals > 0}
          pendingOp={pendingOp}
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
