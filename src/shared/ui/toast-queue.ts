/** 同时只展示最新一条，避免多条提示固定占位、挡住操作 */
export const MAX_ACTIVE_TOASTS = 1;

/** 主界面底栏上方那条提示槽。明细/资产的导航名都归到这里，避免删除撤销对不上槽位而不显示。 */
export const TABS_TOAST_OWNER = '(tabs)';

const TAB_ROUTE_NAMES = new Set(['', TABS_TOAST_OWNER, 'index', 'assets']);

/** 把当前导航页收成提示槽名：主界面统一为底栏上方，其它全屏页用自己的路由名 */
export function normalizeToastOwnerName(name: string | undefined): string {
  if (!name || TAB_ROUTE_NAMES.has(name)) return TABS_TOAST_OWNER;
  return name;
}

/** 普通提示自动收起（毫秒） */
export const TOAST_PLAIN_DURATION_MS = 2200;
/** 带撤销等操作的提示自动收起（毫秒）：够点到按钮，但不长时间占位 */
export const TOAST_ACTION_DURATION_MS = 3200;
/** 读屏且带操作时的最短展示（毫秒） */
export const TOAST_SCREEN_READER_ACTION_DURATION_MS = 8000;

export interface ToastQueueState<T> {
  /** 当前展示的提示；新提示会替换上一条，不累积 */
  active: readonly T[];
  /** 保留字段：不再排队占位 */
  pending: readonly T[];
}

export function createToastQueueState<T>(): ToastQueueState<T> {
  return { active: [], pending: [] };
}

/**
 * 新提示直接替换当前条。上一条若仍在倒计时，会被立刻换掉，避免多条叠在固定位置。
 */
export function enqueueToastItem<T>(
  _state: ToastQueueState<T>,
  item: T
): ToastQueueState<T> {
  return { active: [item], pending: [] };
}

/**
 * 移除指定活动提示。未知 id 返回原状态。
 */
export function dismissActiveToast<T extends { id: string }>(
  state: ToastQueueState<T>,
  id: string
): ToastQueueState<T> {
  if (!state.active.some((item) => item.id === id)) {
    return state;
  }
  return {
    active: state.active.filter((item) => item.id !== id),
    pending: [],
  };
}

/** 按是否带操作、是否读屏决定自动收起时长；调用方传入的时长优先，读屏带操作时不低于 8 秒 */
export function resolveToastDurationMs(
  options: { durationMs?: number; actionLabel?: string },
  screenReaderEnabled: boolean
): number {
  const fallback = options.actionLabel ? TOAST_ACTION_DURATION_MS : TOAST_PLAIN_DURATION_MS;
  const requested = options.durationMs ?? fallback;
  if (screenReaderEnabled && options.actionLabel) {
    return Math.max(requested, TOAST_SCREEN_READER_ACTION_DURATION_MS);
  }
  return requested;
}
