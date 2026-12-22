/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（右侧大号等宽金额 + 键盘唯一实色主按钮「保存」）、次（备注输入、横滑直选账户条与固定日期按钮 + 数字键）、弱（当前分类/槽位标注、运算预览与功能键）
 * - 上滑抬升 · 双向原地撑满全输入区（Bidirectional Dock Bloom）：收起态账户横滑条在 strip 矩形内，上滑后叠加层 ExpandDockShell 由顶部/右侧/底部三向撑满整个底部输入区；注明确实退场，数字键盘与「今天」原地缩放淡出，固定 3 列网格由第 1 行无缝承接
 * - 键盘隔离：金额、账户与日期均不唤起系统键盘，仅备注聚焦时唤起系统键盘并收起自制数字键盘
 */
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  Keyboard,
  StyleSheet,
  useWindowDimensions,
  type TextInput,
  View,
} from 'react-native';
import type { CurrencyCode } from '../../../shared/currency/currency';
import { hapticSelection } from '../../../shared/haptics/haptics';
import { useReducedMotion } from '../../../shared/motion/use-reduced-motion';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import {
  evaluateAmountExpression,
  hasPendingOperation,
  type AmountKey,
} from '../amount-expression';
import { isAccountSelectableForTxType } from '../rules';
import type { TransactionType } from '../types';
import { RecordAccountDockBloom } from './RecordAccountDockBloom';
import type { LeadingAccountOption } from './RecordKeypadAccountCard';
import { RecordKeypadGrid } from './RecordKeypadGrid';
import { RecordKeypadInputBar } from './RecordKeypadInputBar';
import { RecordKeypadTodayCard } from './RecordKeypadTodayCard';
import {
  DOCK_BLOOM_DEFAULT_TODAY_WIDTH,
  DOCK_BLOOM_KEYPAD_END,
  DOCK_BLOOM_KEYPAD_EXIT_SCALE,
  DOCK_BLOOM_REMARK_END,
  DOCK_BLOOM_REMARK_TRANSLATE_Y,
  DOCK_BLOOM_TODAY_END,
  DOCK_BLOOM_TODAY_EXIT_SCALE,
  computeDockBloomGeometry,
} from './record-account-expand-rules';
import { useRecordAccountGridExpansion } from './useRecordAccountGridExpansion';

export type { LeadingAccountOption };

export type KeypadTransactionType = Exclude<TransactionType, 'refund' | 'adjustment'>;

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
  /** 当前输入金额所属币种（决定小数位与货币符号；默认 CNY） */
  currency?: CurrencyCode;
  /** 外币/跨币种汇率提示 */
  rateHint?: string | null;
  onPressRate?: () => void;
  /** 可选：通知宿主页账户展开层是否处于展开/收起过程中（用于覆盖顶部分类区） */
  onExpansionVisibilityChange?: (visible: boolean) => void;
  /** 可选：宿主页遮罩点击时调用收起 */
  externalCloseRef?: { current: (() => void) | null };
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
  onSave,
  isEditing,
  saving,
  disabled = false,
  accounts,
  selectedAccountId,
  onSelectAccount,
  leadingAccountOption = null,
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
  currency = 'CNY',
  rateHint = null,
  onPressRate,
  onExpansionVisibilityChange,
  externalCloseRef,
}: RecordKeypadProps): React.JSX.Element {
  const { theme } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const noteInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [noteFocused, setNoteFocused] = useState(false);
  const [dockWidth, setDockWidth] = useState(windowWidth);
  const [dockHeight, setDockHeight] = useState(0);
  const [stripTop, setStripTop] = useState(56);
  const [todayWidth, setTodayWidth] = useState(DOCK_BLOOM_DEFAULT_TODAY_WIDTH);
  const reducedMotion = useReducedMotion();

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

  const selectableAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) => isAccountSelectableForTxType(acc, txType) || acc.id === selectedAccountId
      ),
    [accounts, txType, selectedAccountId]
  );

  const geometry = useMemo(
    () =>
      computeDockBloomGeometry({
        dockWidth,
        dockHeight: dockHeight > 0 ? dockHeight : 366,
        cardCount: selectableAccounts.length + (leadingAccountOption ? 1 : 0),
        todayWidth,
        hideDateButton,
      }),
    [
      dockWidth,
      dockHeight,
      hideDateButton,
      leadingAccountOption,
      selectableAccounts.length,
      todayWidth,
    ]
  );

  const {
    progress,
    active: dockActive,
    settledOpen: dockSettledOpen,
    beginDrag,
    updateDrag,
    endDrag,
    closeTray,
  } = useRecordAccountGridExpansion({
    dragDistance: geometry.dragDistance,
    reducedMotion,
    onExpansionVisibilityChange,
    externalCloseRef,
  });

  // 下层退场全部按原型线性进度（弹簧/手势本身提供缓动，不叠加 easeOutCubic）
  const inputBarOpacity = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_REMARK_END],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const inputBarTranslateY = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_REMARK_END],
    outputRange: [0, -DOCK_BLOOM_REMARK_TRANSLATE_Y],
    extrapolate: 'clamp',
  });
  const todayOpacity = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_TODAY_END],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const todayScale = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_TODAY_END],
    outputRange: [1, DOCK_BLOOM_TODAY_EXIT_SCALE],
    extrapolate: 'clamp',
  });
  const keypadOpacity = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_KEYPAD_END],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const keypadScale = progress.interpolate({
    inputRange: [0, DOCK_BLOOM_KEYPAD_END],
    outputRange: [1, DOCK_BLOOM_KEYPAD_EXIT_SCALE],
    extrapolate: 'clamp',
  });

  const handleInterceptNotePress = () => {
    if (!dockActive) {
      return;
    }
    closeTray(() => {
      setNoteFocused(true);
      requestAnimationFrame(() => {
        noteInputRef.current?.focus();
      });
    });
  };

  const handleFocusNote = () => {
    if (dockActive) {
      handleInterceptNotePress();
      return;
    }
    setNoteFocused(true);
  };

  const handleSelectCollapsed = (id: string) => {
    dismissSystemKeyboard();
    hapticSelection();
    onSelectAccount(id);
  };

  const handleSelectExpandedAccount = (id: string) => {
    dismissSystemKeyboard();
    hapticSelection();
    onSelectAccount(id);
  };

  const handleDockLayout = (event: {
    nativeEvent: { layout: { width: number; height: number } };
  }) => {
    const nextWidth = event.nativeEvent.layout.width;
    const nextHeight = event.nativeEvent.layout.height;
    if (nextWidth > 0 && Math.abs(nextWidth - dockWidth) > 0.5) {
      setDockWidth(nextWidth);
    }
    if (nextHeight > 0 && Math.abs(nextHeight - dockHeight) > 0.5) {
      setDockHeight(nextHeight);
    }
  };

  const handleStripRowLayout = (event: {
    nativeEvent: { layout: { y: number } };
  }) => {
    const nextTop = event.nativeEvent.layout.y;
    if (nextTop >= 0 && Math.abs(nextTop - stripTop) > 0.5) {
      setStripTop(nextTop);
    }
  };

  const handleTodayLayout = (event: { nativeEvent: { layout: { width: number } } }) => {
    const nextWidth = event.nativeEvent.layout.width;
    if (nextWidth > 0 && Math.abs(nextWidth - todayWidth) > 0.5) {
      setTodayWidth(nextWidth);
    }
  };

  const pendingOp = hasPendingOperation(amountExpr);
  const previewCents = pendingOp ? evaluateAmountExpression(amountExpr, currency) : null;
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
      onLayout={handleDockLayout}
      style={[styles.dock, { backgroundColor: theme.colors.surface }]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.dockDivider,
          {
            height: theme.borderWidth.hairline,
            backgroundColor: theme.colors.border,
          },
        ]}
      />

      <View style={styles.underlay}>
      <Animated.View
        pointerEvents={dockActive ? 'none' : 'auto'}
        accessibilityElementsHidden={dockActive}
        importantForAccessibility={dockActive ? 'no-hide-descendants' : 'auto'}
        style={{
          opacity: inputBarOpacity,
          transform: [{ translateY: inputBarTranslateY }],
        }}
      >
        <RecordKeypadInputBar
          noteInputRef={noteInputRef}
          noteFocused={noteFocused}
          onFocusNote={handleFocusNote}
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
          currency={currency}
          rateHint={rateHint}
          onPressRate={onPressRate}
          noteSuggestions={noteSuggestions}
          interceptNoteFocus={dockActive}
          onInterceptNotePress={handleInterceptNotePress}
        />
      </Animated.View>

      <View onLayout={handleStripRowLayout} style={styles.stripRow}>
        {!hideDateButton ? (
          <Animated.View
            onLayout={handleTodayLayout}
            pointerEvents={dockActive ? 'none' : 'auto'}
            accessibilityElementsHidden={dockActive}
            importantForAccessibility={dockActive ? 'no-hide-descendants' : 'auto'}
            style={[
              styles.todayWrap,
              { opacity: todayOpacity, transform: [{ scale: todayScale }] },
            ]}
          >
            <RecordKeypadTodayCard
              occurredOn={occurredOn}
              onPress={() => {
                dismissSystemKeyboard();
                onPressDate();
              }}
            />
          </Animated.View>
        ) : null}
      </View>

      {!noteFocused ? (
        <Animated.View
          needsOffscreenAlphaCompositing
          renderToHardwareTextureAndroid={dockActive}
          pointerEvents={dockActive ? 'none' : 'auto'}
          accessibilityElementsHidden={dockActive}
          importantForAccessibility={dockActive ? 'no-hide-descendants' : 'auto'}
          style={{
            opacity: keypadOpacity,
            transform: [{ scale: keypadScale }],
          }}
        >
          <RecordKeypadGrid
            trailingOp={trailingOp}
            showClearAsSecondary={isEditing || forceClearSecondary}
            saving={saving}
            disabled={disabled}
            includeBottomInset={includeBottomInset}
            disableElevation={dockActive}
            saveAccessibilityLabel={saveAccessibilityLabel}
            onPressKey={onPressKey}
            onLongPressBackspace={onLongPressBackspace}
            onClearAmount={onClearAmount}
            onSave={onSave}
          />
        </Animated.View>
      ) : null}
      </View>

      <RecordAccountDockBloom
        progress={progress}
        active={dockActive}
        settledOpen={dockSettledOpen}
        noteFocused={noteFocused}
        geometry={geometry}
        stripTop={stripTop}
        leadingAccountOption={leadingAccountOption}
        accounts={selectableAccounts}
        selectedAccountId={selectedAccountId}
        counterpartAccountId={counterpartAccountId}
        counterpartBadge={counterpartBadge}
        onBeginDrag={beginDrag}
        onUpdateDrag={updateDrag}
        onEndDrag={endDrag}
        onSelectCollapsed={handleSelectCollapsed}
        onSelectExpandedAccount={handleSelectExpandedAccount}
        onRequestClose={closeTray}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'relative',
    zIndex: 1,
  },
  underlay: {
    zIndex: 0,
  },
  dockDivider: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 40,
  },
  stripRow: {
    height: 60,
    marginTop: 4,
    position: 'relative',
  },
  todayWrap: {
    position: 'absolute',
    right: 12,
    top: 0,
    width: 64,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
