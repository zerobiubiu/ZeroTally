import { describe, expect, it } from 'vitest';
import {
  createToastQueueState,
  dismissActiveToast,
  enqueueToastItem,
  normalizeToastOwnerName,
  resolveToastDurationMs,
  TABS_TOAST_OWNER,
  TOAST_ACTION_DURATION_MS,
  TOAST_PLAIN_DURATION_MS,
  TOAST_SCREEN_READER_ACTION_DURATION_MS,
} from './toast-queue';

interface Item {
  id: string;
}

describe('全局提示队列纯状态机', () => {
  it('新提示替换当前条，不累积、不排队', () => {
    let state = createToastQueueState<Item>();
    state = enqueueToastItem(state, { id: '1' });
    state = enqueueToastItem(state, { id: '2' });
    expect(state.active.map((item) => item.id)).toEqual(['2']);
    expect(state.pending).toHaveLength(0);
  });

  it('移除当前提示后清空，未知 id 不改变状态', () => {
    const state = enqueueToastItem(createToastQueueState<Item>(), { id: '1' });
    const cleared = dismissActiveToast(state, '1');
    expect(cleared.active).toHaveLength(0);
    expect(cleared.pending).toHaveLength(0);

    const unchanged = dismissActiveToast(state, 'missing');
    expect(unchanged).toBe(state);
  });

  it('明细和资产上的删除撤销归到底栏上方的提示槽', () => {
    expect(normalizeToastOwnerName(undefined)).toBe(TABS_TOAST_OWNER);
    expect(normalizeToastOwnerName('')).toBe(TABS_TOAST_OWNER);
    expect(normalizeToastOwnerName('index')).toBe(TABS_TOAST_OWNER);
    expect(normalizeToastOwnerName('assets')).toBe(TABS_TOAST_OWNER);
    expect(normalizeToastOwnerName('(tabs)')).toBe(TABS_TOAST_OWNER);
    expect(normalizeToastOwnerName('account-detail')).toBe('account-detail');
  });

  it('普通提示 2.2 秒收起，带操作 3.2 秒，读屏带操作至少 8 秒', () => {
    expect(resolveToastDurationMs({}, false)).toBe(TOAST_PLAIN_DURATION_MS);
    expect(resolveToastDurationMs({ actionLabel: '撤销' }, false)).toBe(TOAST_ACTION_DURATION_MS);
    expect(resolveToastDurationMs({ actionLabel: '撤销', durationMs: 5000 }, false)).toBe(5000);
    expect(resolveToastDurationMs({ actionLabel: '撤销' }, true)).toBe(
      TOAST_SCREEN_READER_ACTION_DURATION_MS
    );
    expect(resolveToastDurationMs({ durationMs: 4000 }, false)).toBe(4000);
  });
});
