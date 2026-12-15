import { describe, expect, it } from 'vitest';
import { orderAccountsForRecording } from './rules/account-order-rules';

function acc(id: string, name: string, sortOrder: number) {
  return { id, name, sortOrder };
}

describe('accounts 记账账户条排序规则', () => {
  it('近 90 天有使用记录的常用账户优先，同档内按资产页手动 sortOrder 升序排列', () => {
    const accounts = [
      acc('a', '钱包', 10),
      acc('b', '招商卡', 20),
      acc('c', '微信', 30),
      acc('d', '支付宝', 40),
    ];
    const ordered = orderAccountsForRecording(accounts, { b: 12, d: 12, a: 3 });
    expect(ordered.map((x) => x.id)).toEqual(['a', 'b', 'd', 'c']);
  });

  it('无任何使用记录时完全按手动 sortOrder，同序按名称稳定兜底', () => {
    const accounts = [
      acc('c', '乙账户', 20),
      acc('a', '甲账户', 20),
      acc('b', '钱包', 10),
    ];
    const ordered = orderAccountsForRecording(accounts, {});
    expect(ordered.map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });

  it('不修改入参数组且结果可重复（确定性）', () => {
    const accounts = [acc('a', '钱包', 10), acc('b', '招商卡', 20)];
    const snapshot = accounts.map((x) => x.id);
    const first = orderAccountsForRecording(accounts, { b: 1 });
    const second = orderAccountsForRecording(accounts, { b: 1 });
    expect(first.map((x) => x.id)).toEqual(second.map((x) => x.id));
    expect(accounts.map((x) => x.id)).toEqual(snapshot);
  });
});