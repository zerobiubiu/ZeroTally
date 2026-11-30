import { describe, expect, it } from 'vitest';
import {
  fillRadialQuickItems,
  filterUncoveredRecommendations,
  quickButtonSignature,
} from './recommendation-rules';
import type { QuickRecordButtonItem } from './types';

function makeItem(
  overrides: Partial<QuickRecordButtonItem> & Pick<QuickRecordButtonItem, 'id'>
): QuickRecordButtonItem {
  return {
    source: 'recommended',
    name: '地铁',
    type: 'expense',
    amountCents: 500,
    categoryId: 'cat_metro',
    categoryName: '地铁',
    categoryIcon: 'subway',
    categoryColor: '#3B82F6',
    accountId: 'acc_wallet',
    accountName: '钱包',
    note: '',
    ...overrides,
  };
}

describe('quick-record 常用推荐纯规则', () => {
  it('签名为 type + categoryId + accountId + amountCents 四元组，四字段任一不同即不同签名', () => {
    const base = makeItem({ id: 'a' });
    expect(quickButtonSignature(base)).toBe('expense|cat_metro|acc_wallet|500');
    expect(quickButtonSignature({ ...base, type: 'income' })).not.toBe(
      quickButtonSignature(base)
    );
    expect(quickButtonSignature({ ...base, categoryId: 'cat_bus' })).not.toBe(
      quickButtonSignature(base)
    );
    expect(quickButtonSignature({ ...base, accountId: 'acc_bank' })).not.toBe(
      quickButtonSignature(base)
    );
    expect(quickButtonSignature({ ...base, amountCents: 600 })).not.toBe(
      quickButtonSignature(base)
    );
    // 名称/备注等展示字段不参与覆盖判定
    expect(quickButtonSignature(makeItem({ id: 'renamed', name: '通勤', note: 'x' }))).toBe(
      quickButtonSignature(base)
    );
  });

  it('剔除与活跃模板同签名的推荐（模板名称不影响判定）', () => {
    const covered = makeItem({ id: 'rec_1' });
    const template = makeItem({ id: 'tpl_1', source: 'template', name: '上班地铁' });
    const uncovered = makeItem({ id: 'rec_2', categoryId: 'cat_coffee', amountCents: 1800 });
    const result = filterUncoveredRecommendations([covered, uncovered], [template]);
    expect(result.map((i) => i.id)).toEqual(['rec_2']);
  });

  it('四元组任一字段不同的推荐不被覆盖', () => {
    const rec = makeItem({ id: 'rec_1' });
    const templates = [
      makeItem({ id: 't1', source: 'template', type: 'income' }),
      makeItem({ id: 't2', source: 'template', categoryId: 'cat_bus' }),
      makeItem({ id: 't3', source: 'template', accountId: 'acc_bank' }),
      makeItem({ id: 't4', source: 'template', amountCents: 600 }),
    ];
    expect(filterUncoveredRecommendations([rec], templates)).toHaveLength(1);
  });

  it('推荐列表内部同签名去重，保留先出现者且保持频次排序', () => {
    const first = makeItem({ id: 'rec_a' });
    const dup = makeItem({ id: 'rec_b', name: '改名同签名' });
    const other = makeItem({ id: 'rec_c', categoryId: 'cat_coffee', amountCents: 1800 });
    const result = filterUncoveredRecommendations([first, other, dup], []);
    expect(result.map((i) => i.id)).toEqual(['rec_a', 'rec_c']);
  });

  it('无模板时推荐原样保留；全部被覆盖时返回空', () => {
    const rec = makeItem({ id: 'rec_1' });
    expect(filterUncoveredRecommendations([rec], [])).toEqual([rec]);
    expect(
      filterUncoveredRecommendations([rec], [makeItem({ id: 'tpl', source: 'template' })])
    ).toEqual([]);
  });

  it('扇形补位：模板优先，不足 5 项用推荐补足且不超容量', () => {
    const templates = [1, 2].map((n) =>
      makeItem({ id: `tpl_${n}`, source: 'template', categoryId: `cat_${n}` })
    );
    const recs = [1, 2, 3, 4].map((n) =>
      makeItem({ id: `rec_${n}`, categoryId: `rcat_${n}` })
    );
    const filled = fillRadialQuickItems(templates, recs);
    expect(filled.map((i) => i.id)).toEqual(['tpl_1', 'tpl_2', 'rec_1', 'rec_2', 'rec_3']);
  });

  it('扇形补位：无模板全推荐、模板已满只用模板、自定义容量生效', () => {
    const recs = [1, 2, 3, 4, 5, 6].map((n) =>
      makeItem({ id: `rec_${n}`, categoryId: `rcat_${n}` })
    );
    expect(fillRadialQuickItems([], recs).map((i) => i.id)).toEqual([
      'rec_1',
      'rec_2',
      'rec_3',
      'rec_4',
      'rec_5',
    ]);
    const templates = [1, 2, 3, 4, 5, 6].map((n) =>
      makeItem({ id: `tpl_${n}`, source: 'template', categoryId: `cat_${n}` })
    );
    expect(fillRadialQuickItems(templates, recs).map((i) => i.id)).toEqual([
      'tpl_1',
      'tpl_2',
      'tpl_3',
      'tpl_4',
      'tpl_5',
    ]);
    expect(fillRadialQuickItems([templates[0]!], recs, 3).map((i) => i.id)).toEqual([
      'tpl_1',
      'rec_1',
      'rec_2',
    ]);
    expect(fillRadialQuickItems([], [])).toEqual([]);
  });
});