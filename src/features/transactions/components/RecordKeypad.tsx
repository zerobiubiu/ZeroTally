/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（右侧大号等宽金额 + 键盘唯一实色主按钮「保存 / =」）、次（备注输入、全场景统一横向直选账户卡片与固定日期选择按钮 + 数字键）、弱（当前分类/槽位标注、运算预览与功能键）
 * - 统一体验：支出、收入、转账与负债还款全量复用键盘上方同一横向直选账户条（含边缘柔和渐变遮罩与自动滚入视野），零模式跳跃；支持可选首位特殊选项（如还款「无账户支出」）与转账对端角标
 * - 键盘隔离：金额、账户与日期均不唤起系统键盘，仅备注聚焦时唤起系统键盘并收起自制数字键盘
 */
import React, { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, StyleSheet, type TextInput, View } from 'react-native';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import {
  evaluateAmountExpression,
  hasPendingOperation,
  type AmountKey,
} from '../amount-expression';
import {
  RecordKeypadAccountStrip,
  type KeypadTransactionType,
  type LeadingAccountOption,
} from './RecordKeypadAccountStrip';
import { RecordKeypadGrid } from './RecordKeypadGrid';
import { RecordKeypadInputBar } from './RecordKeypadInputBar';

export type { LeadingAccountOption };

interface RecordKeypadProps {
  txType: KeypadTransactionType;
  amountExpr: string;
  /** 当 amountExpr 为空时展示的浅色默认占位金额（如负债还款待还全额） */
  amountPlaceholder?: string;
  /** 当 amountExpr 为空且未处于算式态时展示在金额下方的精简提示（如「留空默认还清」） */
  emptyAmountHint?: string | null;
  note: string;
  onChangeNote: (text: string) => void;
  onPressKey: (key: AmountKey) => void;
  onLongPressBackspace: () => void;
  onClearAmount: () => void;
  onEvaluate: () => void;
  onSave: (continueRecording: boolean) => void;
  isEditing: boolean;
  saving: boolean;
  disabled?: boolean;
  /** 全场景统一横向直选账户列表（支出/收入/转账/还款共用） */
  accounts: readonly Account[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  /** 可选：插在横向账户条首位的特殊选项（如还款模式「无账户支出」） */
  leadingAccountOption?: LeadingAccountOption | null;
  /** 横向账户条选中高亮色调（默认主色 action；转账选转入账户时切为 transfer） */
  accountHighlightTone?: 'action' | 'transfer';
  /** 转账场景标记对端账户 ID 与短角标（如「转出」/「转入」） */
  counterpartAccountId?: string | null;
  counterpartBadge?: string | null;
  occurredOn: string;
  onPressDate: () => void;
  /** 当前选中分类或当前操作槽位的简短标注（如「餐饮美食 · 午餐」或「选择转入账户」） */
  selectedCategoryLabel: string | null;
  formError: string | null;
  /** 可选：覆写左侧文本输入框占位文案（默认「点此输入备注...」） */
  notePlaceholder?: string;
  /** 可选：覆写左侧文本输入框无障碍标签（默认「备注」） */
  noteAccessibilityLabel?: string;
  /** 可选：覆写左侧文本输入框图标（默认 create-outline） */
  noteIconName?: string;
  /** 可选：覆写左侧文本输入框最大长度（默认 120） */
  noteMaxLength?: number;
  /** 可选：隐藏右侧日期选择按钮（用于无需日期的快捷模板编辑模式） */
  hideDateButton?: boolean;
  /** 可选：左下角始终显示「清空」而非「再记」 */
  forceClearSecondary?: boolean;
  /** 可选：是否自动添加底部安全区内边距（默认 true） */
  includeBottomInset?: boolean;
  /** 可选：覆写主保存按钮无障碍文案 */
  saveAccessibilityLabel?: string;
  /** 可选：当前分类近 30 天高频备注胶囊（聚焦备注输入时展示） */
  noteSuggestions?: readonly string[];
}

export function RecordKeypad({
  txType,
  amountExpr,
  amountPlaceholder,
  emptyAmountHint = null,
  note,
  onChangeNote,
  onPressKey,
  onLongPressBackspace,
  onClearAmount,
  onEvaluate,
  onSave,
  isEditing,
  saving,
  disabled = false,
  accounts,
  selectedAccountId,
  onSelectAccount,
  leadingAccountOption = null,
  accountHighlightTone = 'action',
  counterpartAccountId = null,
  counterpartBadge = null,
  occurredOn,
  onPressDate,
  selectedCategoryLabel,
  formError,
  notePlaceholder = '点此输入备注...',
  noteAccessibilityLabel = '备注',
  noteIconName = 'create-outline',
  noteMaxLength = 120,
  hideDateButton = false,
  forceClearSecondary = false,
  includeBottomInset = true,
  saveAccessibilityLabel = '保存账目',
  noteSuggestions = [],
}: RecordKeypadProps): React.JSX.Element {
  const { theme } = useTheme();
  const noteInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [noteFocused, setNoteFocused] = useState(false);

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      noteInputRef.current?.blur();
      setNoteFocused(false);
    });
    return () => {
      sub.remove();
    };
  }, []);

  const dismissSystemKeyboard = () => {
    if (noteFocused) {
      noteInputRef.current?.blur();
      Keyboard.dismiss();
      setNoteFocused(false);
    }
  };

  const pendingOp = hasPendingOperation(amountExpr);
  const previewCents = pendingOp ? evaluateAmountExpression(amountExpr) : null;
  const trailingOp = amountExpr.at(-1);

  const amountColor =
    txType === 'expense'
      ? theme.colors.expense
      : txType === 'income'
        ? theme.colors.income
        : txType === 'repayment'
          ? theme.colors.action
          : theme.colors.transfer;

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
      <RecordKeypadInputBar
        noteInputRef={noteInputRef}
        noteFocused={noteFocused}
        onFocusNote={() => setNoteFocused(true)}
        onBlurNote={() => setNoteFocused(false)}
        onDismissSystemKeyboard={dismissSystemKeyboard}
        note={note}
        onChangeNote={onChangeNote}
        notePlaceholder={notePlaceholder}
        noteAccessibilityLabel={noteAccessibilityLabel}
        noteIconName={noteIconName}
        noteMaxLength={noteMaxLength}
        amountExpr={amountExpr}
        amountPlaceholder={amountPlaceholder}
        emptyAmountHint={emptyAmountHint}
        amountColor={amountColor}
        pendingOp={pendingOp}
        previewCents={previewCents}
        selectedCategoryLabel={selectedCategoryLabel}
        formError={formError}
        noteSuggestions={noteSuggestions}
      />

      {/* 全场景统一融合条：左侧横向直选账户卡片（支出/收入/转账/还款统一）+ 可选右侧固定日期按钮 */}
      <RecordKeypadAccountStrip
        txType={txType}
        accounts={accounts}
        selectedAccountId={selectedAccountId}
        onSelectAccount={onSelectAccount}
        leadingAccountOption={leadingAccountOption}
        accountHighlightTone={accountHighlightTone}
        counterpartAccountId={counterpartAccountId}
        counterpartBadge={counterpartBadge}
        occurredOn={occurredOn}
        onPressDate={onPressDate}
        hideDateButton={hideDateButton}
        noteFocused={noteFocused}
        onDismissSystemKeyboard={dismissSystemKeyboard}
      />

      {/* 自制 4x4 数字计算键盘（仅在备注未聚焦时展示） */}
      {!noteFocused ? (
        <RecordKeypadGrid
          trailingOp={trailingOp}
          pendingOp={pendingOp}
          showClearAsSecondary={isEditing || forceClearSecondary}
          saving={saving}
          disabled={disabled}
          includeBottomInset={includeBottomInset}
          saveAccessibilityLabel={saveAccessibilityLabel}
          onPressKey={onPressKey}
          onLongPressBackspace={onLongPressBackspace}
          onClearAmount={onClearAmount}
          onEvaluate={onEvaluate}
          onSave={onSave}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {},
});
