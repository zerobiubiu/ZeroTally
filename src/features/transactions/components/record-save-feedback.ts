import type { ToastOptions } from '../../../shared/ui/ToastProvider';

export interface RecordSaveFeedbackParams {
  showToast: (options: ToastOptions) => void;
  createdTransactionId: string | null;
  continueRecording: boolean;
}

/** 记一笔保存后的轻提示：继续记下一笔与编辑保存给出短反馈；新建入账直接返回，不再弹出撤销条 */
export function showRecordSaveFeedback({
  showToast,
  createdTransactionId,
  continueRecording,
}: RecordSaveFeedbackParams): void {
  if (continueRecording && createdTransactionId) {
    showToast({ message: '已保存，继续记下一笔', durationMs: 2200 });
    return;
  }
  if (!createdTransactionId) {
    showToast({ message: '已保存修改', durationMs: 2200 });
  }
}
