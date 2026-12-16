import type { SqlExecutor } from '../../../db/types';
import { hapticWarning } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import type { ToastOptions } from '../../../shared/ui/ToastProvider';
import { maskSensitiveAmount } from '../../security/rules';
import { deleteTransaction } from '../service';

export interface RecordSaveFeedbackParams {
  db: SqlExecutor;
  notifyChange: () => void;
  showToast: (options: ToastOptions) => void;
  txType: 'expense' | 'income' | 'transfer';
  amountCents: number;
  categoryLabel: string;
  amountsHidden: boolean;
  createdTransactionId: string | null;
  continueRecording: boolean;
}

/** 记一笔保存成功后的全局提示条：新单支持撤销回滚，编辑与继续记下一笔给出轻反馈 */
export function showRecordSaveFeedback({
  db,
  notifyChange,
  showToast,
  txType,
  amountCents,
  categoryLabel,
  amountsHidden,
  createdTransactionId,
  continueRecording,
}: RecordSaveFeedbackParams): void {
  if (continueRecording && createdTransactionId) {
    showToast({ message: '已保存，继续记下一笔', durationMs: 2200 });
    return;
  }
  if (!createdTransactionId) {
    showToast({ message: '已保存修改', durationMs: 2200 });
    return;
  }
  const sign = txType === 'expense' ? '-' : txType === 'income' ? '+' : '';
  const amountText = maskSensitiveAmount(`${sign}${formatCentsToYuan(amountCents)}`, amountsHidden);
  const label = txType === 'transfer' ? '账户转账' : categoryLabel;
  const createdId = createdTransactionId;
  showToast({
    message: `已记 · ${label} ${amountText}`,
    actionLabel: '撤销',
    durationMs: 4500,
    onAction: async () => {
      try {
        await deleteTransaction(db, createdId);
        notifyChange();
        showToast({ message: '已撤销这笔账目', durationMs: 2200 });
      } catch (err) {
        hapticWarning();
        showToast({
          message: err instanceof Error ? err.message : '撤销失败',
          tone: 'warning',
          durationMs: 4000,
        });
      }
    },
  });
}
