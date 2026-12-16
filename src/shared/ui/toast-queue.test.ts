import { describe, expect, it } from 'vitest';
import {
  createToastQueueState,
  dismissActiveToast,
  enqueueToastItem,
  MAX_ACTIVE_TOASTS,
  MAX_PENDING_TOASTS,
} from './toast-queue';

interface Item {
  id: string;
}

function add(state: ReturnType<typeof createToastQueueState<Item>>, id: string) {
  return enqueueToastItem(state, { id });
}

describe('全局提示队列纯状态机', () => {
  it('先纵向罗列最多 3 条活动提示，超出后进入等待堆叠队列', () => {
    let state = createToastQueueState<Item>();
    for (let i = 1; i <= MAX_ACTIVE_TOASTS; i += 1) {
      state = add(state, String(i));
    }
    expect(state.active.map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(state.pending).toHaveLength(0);

    state = add(state, '4');
    expect(state.active.map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(state.pending.map((item) => item.id)).toEqual(['4']);
  });

  it('活动提示渐隐移除后按先进先出递补等待项，且未知 id 不改变状态', () => {
    let state = createToastQueueState<Item>();
    for (let i = 1; i <= MAX_ACTIVE_TOASTS + 2; i += 1) {
      state = add(state, String(i));
    }
    expect(state.pending.map((item) => item.id)).toEqual(['4', '5']);

    state = dismissActiveToast(state, '2');
    expect(state.active.map((item) => item.id)).toEqual(['1', '3', '4']);
    expect(state.pending.map((item) => item.id)).toEqual(['5']);

    const unchanged = dismissActiveToast(state, 'missing');
    expect(unchanged).toBe(state);
  });

  it('等待队列超过上限时丢弃最旧排队项，保留最新提示', () => {
    let state = createToastQueueState<Item>();
    for (let i = 1; i <= MAX_ACTIVE_TOASTS + MAX_PENDING_TOASTS + 1; i += 1) {
      state = add(state, String(i));
    }
    expect(state.active.map((item) => item.id)).toEqual(['1', '2', '3']);
    expect(state.pending).toHaveLength(MAX_PENDING_TOASTS);
    expect(state.pending[0]?.id).toBe('5');
    expect(state.pending.at(-1)?.id).toBe(String(MAX_ACTIVE_TOASTS + MAX_PENDING_TOASTS + 1));
  });
});
