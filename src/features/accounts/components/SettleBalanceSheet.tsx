/**
 * 约束简报（Workflow B / C）：
 * - 基于全应用统一 BottomSheet 承接平账操作，内置 4×4 数字计算键盘，彻底杜绝唤起系统软键盘
 * - 信息层级：主（顶部当前值对照 + 大号等宽金额读数 + 键盘唯一主色「确认 / =」按钮）、次（实时差额与方向提示、默认不勾选的「生成平账记录」及二级页面归属分类入口）、弱（备注预览与退格/清空键）
 * - 二级分类选择与记忆：彻底移除横向滑动条；点按归属分类进入记一笔同款 5 列一二级网格二级选择视图，并持久化记住上次收入/支出平账分类（勾选开关每次仍默认不勾选）
 * - 架构边界：纯 UI 组件，通过 renderCategoryPicker 插槽由页面注入分类选择器，不反向依赖 categories 或 transactions
 */
import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import {
  CURRENCY_SYMBOL,
  formatCentsPlain,
  formatCentsToYuan,
  MAX_AMOUNT_CENTS,
} from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { BottomSheet, type BottomSheetHandle } from '../../../shared/ui/BottomSheet';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import type { Category } from '../../categories/types';
import {
  applySettleAmountKey,
  centsToSettleExpression,
  evaluateSettleAmountExpression,
  hasPendingSettleOperation,
  type SettleAmountKey,
} from '../settle-keypad-rules';
import type { Account } from '../types';

export interface SettleCategoryPickerRenderProps {
  type: 'income' | 'expense';
  selectedCategoryId: string;
  onConfirm: (categoryId: string) => void;
  onBack: () => void;
}

export interface SettleBalanceSheetProps {
  visible: boolean;
  account: Account;
  /** 全部启用中的一二级收支分类，用于在勾选生成平账记录时展示与回退默认分类 */
  categories: readonly Category[];
  /** 持久化记住的上次平账收入分类 ID */
  rememberedIncomeCategoryId?: string | null;
  /** 持久化记住的上次平账支出分类 ID */
  rememberedExpenseCategoryId?: string | null;
  /** 用户在二级分类页选中或确认生成平账记录时回调持久化记忆 */
  onRememberCategory?: (type: 'income' | 'expense', categoryId: string) => void;
  /** 二级分类选择视图插槽（由页面注入记一笔同款 CategoryPickerView，守住 accounts 与 categories 独立边界） */
  renderCategoryPicker?: (props: SettleCategoryPickerRenderProps) => React.ReactNode;
  /** 打开时预填目标金额（分，内部净余额口径：负债为负）；如「利息计入余额」预填当前±应计利息 */
  initialTargetCents?: number | null;
  /** 是否为「利息计入余额」通道（确认后将同步更新计息起点） */
  interestPosting?: boolean;
  onClose: () => void;
  onSubmit: (params: {
    targetBalanceCents: number;
    generateRecord: boolean;
    categoryId?: string;
  }) => Promise<void>;
}

export function SettleBalanceSheet({
  visible,
  account,
  categories,
  rememberedIncomeCategoryId = null,
  rememberedExpenseCategoryId = null,
  onRememberCategory,
  renderCategoryPicker,
  initialTargetCents,
  interestPosting = false,
  onClose,
  onSubmit,
}: SettleBalanceSheetProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const sheetRef = useRef<BottomSheetHandle>(null);

  const [wasVisible, setWasVisible] = useState(visible);
  const [step, setStep] = useState<'main' | 'category'>('main');
  const [amountExpr, setAmountExpr] = useState('');
  const [generateRecord, setGenerateRecord] = useState(false);
  const [selectedIncomeCatId, setSelectedIncomeCatId] = useState<string>('');
  const [selectedExpenseCatId, setSelectedExpenseCatId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setStep('main');
      setAmountExpr(
        initialTargetCents !== null && initialTargetCents !== undefined
          ? centsToSettleExpression(
              account.kind === 'liability' ? Math.abs(initialTargetCents) : initialTargetCents
            )
          : ''
      );
      setGenerateRecord(false);
      setSelectedIncomeCatId('');
      setSelectedExpenseCatId('');
      setError(null);
    }
  }

  const isLiability = account.kind === 'liability';
  const currentDisplayCents = isLiability
    ? account.balanceCents < 0
      ? Math.abs(account.balanceCents)
      : 0
    : account.balanceCents;
  const currentPlaceholder = formatCentsPlain(currentDisplayCents, false);

  const pendingOp = hasPendingSettleOperation(amountExpr);
  const trailingOp = amountExpr.length > 1 ? amountExpr.at(-1) : undefined;

  const evaluatedInputCents = useMemo(
    () => evaluateSettleAmountExpression(amountExpr),
    [amountExpr]
  );

  /** 折算为账户内部净余额分（负债欠款存为负数） */
  const parsedTargetCents = useMemo<number | null>(() => {
    if (evaluatedInputCents === null) {
      return null;
    }
    if (isLiability) {
      if (evaluatedInputCents < 0) {
        return null;
      }
      return evaluatedInputCents === 0 ? 0 : -evaluatedInputCents;
    }
    return evaluatedInputCents;
  }, [evaluatedInputCents, isLiability]);

  const deltaCents =
    parsedTargetCents !== null ? parsedTargetCents - account.balanceCents : null;
  const recordType: 'income' | 'expense' | null =
    deltaCents === null || deltaCents === 0 ? null : deltaCents > 0 ? 'income' : 'expense';

  // 与后端模板交易限制对齐：debt/lent 仅支持转账，禁止生成收支平账记录；investment 仅允许收入记录，余额减少（支出方向）禁止生成支出记录
  const isVirtualTransferOnly =
    account.templateType === 'debt' || account.templateType === 'lent';
  const recordDisallowedByDirection =
    account.templateType === 'investment' && recordType === 'expense';
  const canGenerateRecord = !isVirtualTransferOnly && !recordDisallowedByDirection;
  const effectiveGenerateRecord = canGenerateRecord && generateRecord;

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived),
    [categories]
  );
  const activeCategoryById = useMemo(
    () => new Map(activeCategories.map((c) => [c.id, c])),
    [activeCategories]
  );

  const defaultCategoryId = useMemo(() => {
    if (!recordType) {
      return '';
    }
    // 优先使用持久化记忆的同类型启用分类，再回退「其他收入 / 其他支出」与首个启用一级分类
    const rememberedId =
      recordType === 'income' ? rememberedIncomeCategoryId : rememberedExpenseCategoryId;
    if (rememberedId) {
      const hit = activeCategoryById.get(rememberedId);
      if (hit && hit.type === recordType) {
        return hit.id;
      }
    }
    const fallbackId = recordType === 'income' ? 'cat_inc_other' : 'cat_exp_other';
    const typeRoots = activeCategories.filter(
      (c) => c.type === recordType && c.parentId === null
    );
    return (
      typeRoots.find((c) => c.id === fallbackId)?.id ??
      typeRoots[0]?.id ??
      ''
    );
  }, [
    activeCategories,
    activeCategoryById,
    recordType,
    rememberedExpenseCategoryId,
    rememberedIncomeCategoryId,
  ]);

  const effectiveCategoryId = useMemo(() => {
    if (!recordType) {
      return '';
    }
    const picked = recordType === 'income' ? selectedIncomeCatId : selectedExpenseCatId;
    if (picked) {
      const hit = activeCategoryById.get(picked);
      if (hit && hit.type === recordType) {
        return hit.id;
      }
    }
    return defaultCategoryId;
  }, [
    activeCategoryById,
    defaultCategoryId,
    recordType,
    selectedExpenseCatId,
    selectedIncomeCatId,
  ]);

  const selectedCategory = effectiveCategoryId
    ? activeCategoryById.get(effectiveCategoryId) ?? null
    : null;
  const selectedCategoryDisplayPath = useMemo(() => {
    if (!selectedCategory) {
      return '选择分类';
    }
    if (!selectedCategory.parentId) {
      return selectedCategory.name;
    }
    const parent = activeCategoryById.get(selectedCategory.parentId);
    return parent ? `${parent.name} · ${selectedCategory.name}` : selectedCategory.name;
  }, [activeCategoryById, selectedCategory]);

  const isCategoryPickerStep = step === 'category' && recordType !== null && Boolean(renderCategoryPicker);

  const canConfirm = parsedTargetCents !== null && deltaCents !== null && deltaCents !== 0;

  const handlePressKey = (key: SettleAmountKey) => {
    if (submitting) {
      return;
    }
    hapticSelection();
    setAmountExpr((prev) =>
      applySettleAmountKey(prev, key, { allowLeadingNegative: !isLiability })
    );
    if (error) {
      setError(null);
    }
  };

  const handleClear = () => {
    if (submitting) {
      return;
    }
    hapticSelection();
    setAmountExpr('');
    setError(null);
  };

  const handleEvaluate = () => {
    const evaluated = evaluateSettleAmountExpression(amountExpr);
    if (evaluated === null) {
      hapticWarning();
      setError('请输入有效金额');
      return;
    }
    if (isLiability && evaluated < 0) {
      hapticWarning();
      setError('待还欠款不能为负数');
      return;
    }
    if (Math.abs(evaluated) > MAX_AMOUNT_CENTS) {
      hapticWarning();
      setError('金额超出上限');
      return;
    }
    setAmountExpr(centsToSettleExpression(evaluated));
    setError(null);
  };

  const handleConfirm = async () => {
    if (submitting) {
      return;
    }
    setError(null);
    if (!amountExpr.trim()) {
      hapticWarning();
      setError(isLiability ? '请输入实际待还欠款' : '请输入实际余额');
      return;
    }
    if (evaluatedInputCents === null) {
      hapticWarning();
      setError('请输入有效金额');
      return;
    }
    if (isLiability && evaluatedInputCents < 0) {
      hapticWarning();
      setError('待还欠款不能为负数');
      return;
    }
    if (parsedTargetCents === null) {
      hapticWarning();
      setError('请输入有效金额');
      return;
    }
    if (deltaCents === 0) {
      hapticWarning();
      setError('目标金额与当前一致，无需平账');
      return;
    }

    setSubmitting(true);
    try {
      if (effectiveGenerateRecord && effectiveCategoryId && recordType) {
        onRememberCategory?.(recordType, effectiveCategoryId);
      }
      await onSubmit({
        targetBalanceCents: parsedTargetCents,
        generateRecord: effectiveGenerateRecord,
        categoryId:
          effectiveGenerateRecord && effectiveCategoryId ? effectiveCategoryId : undefined,
      });
      hapticSuccess();
      sheetRef.current?.dismiss();
    } catch (err) {
      hapticWarning();
      setError(err instanceof Error ? err.message : '平账失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrimaryKey = () => {
    if (submitting) {
      return;
    }
    hapticSelection();
    if (pendingOp) {
      handleEvaluate();
    } else {
      void handleConfirm();
    }
  };

  const renderDigitKey = (digit: SettleAmountKey, label = digit) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => handlePressKey(digit)}
      style={({ pressed }) => [
        styles.keyCap,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.md,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <Text
        style={[
          styles.tabular,
          {
            color: theme.colors.text,
            fontSize: theme.fontSize.xl,
            fontWeight: theme.fontWeight.semibold,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  const renderOperatorKey = (op: '+' | '-') => {
    const active = trailingOp === op || (op === '-' && amountExpr === '-');
    return (
      <Pressable
        key={op}
        accessibilityRole="button"
        accessibilityLabel={op === '+' ? '加' : '减'}
        onPress={() => handlePressKey(op)}
        style={({ pressed }) => [
          styles.keyCap,
          theme.elevation.card,
          {
            backgroundColor: active ? theme.colors.actionSubtle : theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <Text
          style={{
            color: active ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary,
            fontSize: theme.fontSize.xxl,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {op}
        </Text>
      </Pressable>
    );
  };

  const primaryDisabled = submitting || (!pendingOp && !canConfirm);

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      onHardwareBack={() => {
        if (isCategoryPickerStep) {
          setStep('main');
          return true;
        }
        return false;
      }}
      title={isCategoryPickerStep ? undefined : interestPosting ? '利息计入余额' : '平账'}
      subtitle={
        isCategoryPickerStep
          ? undefined
          : interestPosting
            ? `${account.name} · 确认后将更新余额并顺延计息起点`
            : `${account.name} · 当前${isLiability ? '待还' : '余额'} ${formatCentsToYuan(currentDisplayCents)}`
      }
      backdropLabel="关闭平账弹窗"
      expandable={false}
      dragHandleOnly={isCategoryPickerStep}
      avoidKeyboard={false}
      includeBottomInset={isCategoryPickerStep}
      maxHeight="88%"
    >
      {isCategoryPickerStep && recordType && renderCategoryPicker ? (
        renderCategoryPicker({
          type: recordType,
          selectedCategoryId: effectiveCategoryId,
          onConfirm: (categoryId) => {
            if (recordType === 'income') {
              setSelectedIncomeCatId(categoryId);
            } else {
              setSelectedExpenseCatId(categoryId);
            }
            onRememberCategory?.(recordType, categoryId);
            setStep('main');
          },
          onBack: () => setStep('main'),
        })
      ) : (
      <View>
        {/* 上方平账信息区（无 TextInput，绝不触发系统软键盘） */}
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md }}>
          <View style={styles.fieldHeader}>
            <Text
              style={{
                color: theme.colors.textSecondary,
                fontSize: theme.fontSize.xs,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              {isLiability ? '实际待还欠款（元）' : '实际余额（元）'}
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
                  ? `${effectiveGenerateRecord ? '收入' : '调增'} +${formatCentsToYuan(deltaCents)}`
                  : `${effectiveGenerateRecord ? '支出' : '调减'} -${formatCentsToYuan(Math.abs(deltaCents))}`}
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
              {CURRENCY_SYMBOL}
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
                  = {formatCentsToYuan(evaluatedInputCents)}
                </Text>
              ) : null}
            </View>
            {amountExpr.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清空输入"
                hitSlop={8}
                onPress={handleClear}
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
                setGenerateRecord((prev) => !prev);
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
                  setStep('category');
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
                      name={toCategoryLineIcon(selectedCategory?.icon ?? 'ellipsis-horizontal-outline')}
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
                  fontSize: 11,
                  marginTop: 6,
                }}
              >
                备注：平账({formatCentsPlain(account.balanceCents)} ~ {formatCentsPlain(parsedTargetCents)})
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

        {/* 内置 4×4 数字计算键盘（与记一笔/还款键盘视觉与键位完全统一） */}
        <View
          style={[
            styles.keypadDock,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
              borderTopWidth: theme.borderWidth.hairline,
              paddingHorizontal: theme.spacing.sm,
              paddingTop: theme.spacing.sm,
              paddingBottom: Math.max(insets.bottom, theme.spacing.sm),
              gap: theme.spacing.sm,
            },
          ]}
        >
          <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
            {renderDigitKey('1')}
            {renderDigitKey('2')}
            {renderDigitKey('3')}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="退格，长按清空"
              onPress={() => handlePressKey('backspace')}
              onLongPress={() => {
                hapticMedium();
                handleClear();
              }}
              style={({ pressed }) => [
                styles.keyCap,
                theme.elevation.card,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: theme.radius.md,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon name="backspace-outline" size={22} color={theme.colors.textSecondary} />
            </Pressable>
          </View>

          <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
            {renderDigitKey('4')}
            {renderDigitKey('5')}
            {renderDigitKey('6')}
            {renderOperatorKey('-')}
          </View>

          <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
            {renderDigitKey('7')}
            {renderDigitKey('8')}
            {renderDigitKey('9')}
            {renderOperatorKey('+')}
          </View>

          <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空金额"
              disabled={submitting}
              onPress={handleClear}
              style={({ pressed }) => [
                styles.keyCap,
                theme.elevation.card,
                {
                  backgroundColor: theme.colors.surfaceRaised,
                  borderRadius: theme.radius.md,
                  opacity: submitting ? theme.opacity.disabled : 1,
                },
                pressed && !submitting && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.base,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                清空
              </Text>
            </Pressable>

            {renderDigitKey('0')}
            {renderDigitKey('.', '.')}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={pendingOp ? '计算结果' : '确认平账'}
              disabled={primaryDisabled}
              onPress={handlePrimaryKey}
              style={({ pressed }) => [
                styles.keyCap,
                {
                  backgroundColor: theme.colors.action,
                  borderRadius: theme.radius.md,
                  opacity: primaryDisabled ? theme.opacity.disabled : 1,
                },
                pressed && !primaryDisabled && { opacity: theme.opacity.pressed },
              ]}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={theme.colors.onAction} />
              ) : (
                <Text
                  style={{
                    color: theme.colors.onAction,
                    fontSize: pendingOp ? theme.fontSize.xxl : theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {pendingOp ? '=' : '确认'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  fieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountBox: {
    minHeight: 56,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  amountValueWrap: {
    flex: 1,
    minWidth: 0,
  },
  clearBtn: {
    paddingLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 34,
  },
  previewCard: {},
  categoryPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 34,
    gap: 12,
  },
  categoryPickerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  categoryIconDot: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryPickerRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    minWidth: 0,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  keypadDock: {},
  keyRow: {
    flexDirection: 'row',
  },
  keyCap: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
