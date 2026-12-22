import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { contentContainerLayoutStyle } from '../../../shared/layout/content-width-rules';
import { useContentWidth } from '../../../shared/layout/use-content-width';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { CategoryHierarchyPicker } from '../../categories/components/CategoryHierarchyPicker';
import type { CategoryTreeNode } from '../../categories/types';
import { CounterpartyField } from './CounterpartyField';
import type { RecordableTransactionType } from './RecordTopBar';
import { TransferRoutePanel, type TransferSlot } from './TransferRoutePanel';
import type { useRecordDismissGestures } from './useRecordDismissGestures';

type RecordDismissGestures = ReturnType<typeof useRecordDismissGestures>;

export interface RecordStageBodyProps {
  txType: RecordableTransactionType;
  bodyScrollGesture: RecordDismissGestures['bodyScrollGesture'];
  transferDismissPan: RecordDismissGestures['transferDismissPan'];
  onScrollOffsetY: (y: number) => void;
  categoryTree: CategoryTreeNode[];
  effectiveCategoryId: string | null;
  effectiveExpandedRootId: string | null;
  onSelectCategory: (id: string) => void;
  onToggleExpand: (rootId: string | null) => void;
  accounts: Account[];
  sourceAccountId: string;
  targetAccountId: string;
  activeTransferSlot: TransferSlot;
  onChangeActiveSlot: (slot: TransferSlot) => void;
  evaluatedAmountCents: number | null;
  evaluatedTargetAmountCents?: number | null;
  amountExpr?: string;
  toAmountExpr?: string;
  rateHint?: string | null;
  resolvedCrossRate?: number | null;
  onPressRate?: () => void;
  onClearTransferAmounts?: () => void;
  onSwapTransferAccounts: () => void;
  ledgerAccount: Account | null;
  counterparty: string;
  onChangeCounterparty: (value: string) => void;
  counterpartyNames: readonly string[];
}

export function RecordStageBody({
  txType,
  bodyScrollGesture,
  onScrollOffsetY,
  categoryTree,
  effectiveCategoryId,
  effectiveExpandedRootId,
  onSelectCategory,
  onToggleExpand,
  accounts,
  sourceAccountId,
  targetAccountId,
  activeTransferSlot,
  onChangeActiveSlot,
  evaluatedAmountCents,
  evaluatedTargetAmountCents = null,
  amountExpr = '',
  toAmountExpr = '',
  rateHint = null,
  resolvedCrossRate = null,
  onPressRate,
  onClearTransferAmounts,
  onSwapTransferAccounts,
  ledgerAccount,
  counterparty,
  onChangeCounterparty,
  counterpartyNames,
}: RecordStageBodyProps): React.JSX.Element {
  const { theme } = useTheme();
  const contentLayout = useContentWidth();

  if (txType !== 'transfer') {
    return (
      <GestureDetector gesture={bodyScrollGesture}>
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e) => onScrollOffsetY(e.nativeEvent.contentOffset.y)}
          contentContainerStyle={{
            paddingHorizontal: theme.spacing.sm,
            paddingTop: theme.spacing.sm,
            paddingBottom: theme.spacing.lg,
          }}
        >
          <CategoryHierarchyPicker
            nodes={categoryTree}
            selectedCategoryId={effectiveCategoryId}
            expandedRootId={effectiveExpandedRootId}
            onSelectCategory={onSelectCategory}
            onToggleExpand={onToggleExpand}
          />
        </ScrollView>
      </GestureDetector>
    );
  }

  return (
    <GestureDetector gesture={bodyScrollGesture}>
      <ScrollView
        style={[styles.flex, { backgroundColor: theme.colors.surfaceGrouped }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={(e) => onScrollOffsetY(e.nativeEvent.contentOffset.y)}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          styles.transferScrollContent,
        ]}
      >
        <TransferRoutePanel
          accounts={accounts}
          sourceAccountId={sourceAccountId}
          targetAccountId={targetAccountId}
          activeSlot={activeTransferSlot}
          onChangeActiveSlot={onChangeActiveSlot}
          amountCents={evaluatedAmountCents}
          targetAmountCents={evaluatedTargetAmountCents}
          amountExpr={amountExpr}
          toAmountExpr={toAmountExpr}
          rateHint={rateHint}
          resolvedCrossRate={resolvedCrossRate}
          onPressRate={onPressRate}
          onClearAmounts={onClearTransferAmounts}
          onSwap={onSwapTransferAccounts}
        />

        {ledgerAccount ? (
          <CounterpartyField
            value={counterparty}
            onChange={onChangeCounterparty}
            fallback={ledgerAccount.counterparty ?? ''}
            suggestions={counterpartyNames}
          />
        ) : null}
      </ScrollView>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  transferScrollContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
});
