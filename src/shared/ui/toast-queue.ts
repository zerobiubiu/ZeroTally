/** 同时纵向罗列展开的最大提示数；超出后进入队列堆叠区 */
export const MAX_ACTIVE_TOASTS = 3;
/** 排队区保留的最大待展示提示数；超出时丢弃最旧排队项 */
export const MAX_PENDING_TOASTS = 6;

export interface ToastQueueState<T> {
  /** 当前纵向展开显示的活动提示（按进入顺序自上而下罗列） */
  active: readonly T[];
  /** 活动区占满后的等待队列，活动提示渐隐退出后按先进先出递补 */
  pending: readonly T[];
}

export function createToastQueueState<T>(): ToastQueueState<T> {
  return { active: [], pending: [] };
}

/**
 * 新提示优先进入活动区纵向罗列；活动区达到上限后才进入等待队列堆叠。
 */
export function enqueueToastItem<T>(
  state: ToastQueueState<T>,
  item: T
): ToastQueueState<T> {
  if (state.active.length < MAX_ACTIVE_TOASTS) {
    return { active: [...state.active, item], pending: state.pending };
  }
  const nextPending = [...state.pending, item];
  const pending =
    nextPending.length > MAX_PENDING_TOASTS
      ? nextPending.slice(nextPending.length - MAX_PENDING_TOASTS)
      : nextPending;
  return { active: state.active, pending };
}

/**
 * 移除指定活动提示并空出槽位时，从等待队列头部依次递补，保持上下罗列稳定。
 */
export function dismissActiveToast<T extends { id: string }>(
  state: ToastQueueState<T>,
  id: string
): ToastQueueState<T> {
  if (!state.active.some((item) => item.id === id)) {
    return state;
  }
  const active = state.active.filter((item) => item.id !== id);
  const promoteCount = Math.max(0, MAX_ACTIVE_TOASTS - active.length);
  const promoted = state.pending.slice(0, promoteCount);
  const pending = state.pending.slice(promoted.length);
  return { active: [...active, ...promoted], pending };
}
