/**
 * 周期账单「每次手动选户」入账选户弹窗：
 * 复用统一 BottomSheet 与 AccountListPickerView，供周期账单页与首页快捷条共用。
 */
import React, { useMemo } from 'react';
import { BottomSheet } from '../../../shared/ui/BottomSheet';
import { AccountListPickerView } from '../../accounts/components/AccountListPickerView';
import type { Account } from '../../accounts/types';
import { isAccountSelectableForTxType } from '../../transactions/rules';
import type { RecurringPlan } from '../types';

export interface RecurringManualAccountPickerSheetProps {
  plan: RecurringPlan | null;
  accounts: readonly Account[];
  onSelect: (accountId: string) => void | Promise<void>;
  onCancel: () => void;
}

export function RecurringManualAccountPickerSheet({
  plan,
  accounts,
  onSelect,
  onCancel,
}: RecurringManualAccountPickerSheetProps): React.JSX.Element {
  const eligibleAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) => !acc.isArchived && acc.isSelectable && isAccountSelectableForTxType(acc, 'expense')
      ),
    [accounts]
  );

  return (
    <BottomSheet
      visible={plan !== null}
      onClose={onCancel}
      backdropLabel="关闭扣款账户选择"
      expandable={false}
      scrollable={false}
      dragHandleOnly
      includeBottomInset
    >
      <AccountListPickerView
        accounts={eligibleAccounts}
        selectedAccountId={null}
        title={plan ? `选择「${plan.name}」扣款账户` : '选择扣款账户'}
        backLabel="取消"
        emptyText="暂无可用于支出的账户"
        onSelect={(accountId) => {
          void onSelect(accountId);
        }}
        onBack={onCancel}
      />
    </BottomSheet>
  );
}
