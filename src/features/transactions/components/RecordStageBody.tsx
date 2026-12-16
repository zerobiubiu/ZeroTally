import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import type { Account } from '../../accounts/types';
import { CategoryHierarchyPicker } from '../../categories/components/CategoryHierarchyPicker';
import type { CategoryTreeNode } from '../../categories/types';
import { useTheme } from '../../../theme/theme-context';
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
  onSwapTransferAccounts: () => void;
  ledgerAccount: Account | null;
  counterparty: string;
  onChangeCounterparty: (value: string) => void;
  counterpartyNames: readonly string[];
}

export function RecordStageBody({
  txType,
  bodyScrollGesture,
  transferDismissPan,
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
  onSwapTransferAccounts,
  ledgerAccount,
  counterparty,
  onChangeCounterparty,
  counterpartyNames,
}: RecordStageBodyProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      {txType !== 'transfer' ? (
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
      ) : (
        <GestureDetector gesture={transferDismissPan}>
          <View style={styles.flex}>
            <TransferRoutePanel
              accounts={accounts}
              sourceAccountId={sourceAccountId}
              targetAccountId={targetAccountId}
              activeSlot={activeTransferSlot}
              onChangeActiveSlot={onChangeActiveSlot}
              amountCents={evaluatedAmountCents}
              onSwap={onSwapTransferAccounts}
            />
          </View>
        </GestureDetector>
      )}

      {ledgerAccount ? (
        <CounterpartyField
          value={counterparty}
          onChange={onChangeCounterparty}
          fallback={ledgerAccount.counterparty ?? ''}
          suggestions={counterpartyNames}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
