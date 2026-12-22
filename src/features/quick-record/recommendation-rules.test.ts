import { describe, expect, it } from 'vitest';
import {
  buildStarterRecommendedQuickButtons,
  fillRadialQuickItems,
  filterUncoveredRecommendations,
  quickButtonSignature,
  rankRecommendedQuickButtons,
  recommendationScore,
  resolveRecommendationWindow,
  STARTER_QUICK_TEMPLATE_SPECS,
} from './recommendation-rules';
import type { QuickRecommendationCandidate, QuickRecordButtonItem } from './types';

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

function makeCandidate(
  item: QuickRecordButtonItem,
  stats: Partial<
    Pick<QuickRecommendationCandidate, 'usageCount' | 'recentCount' | 'midCount' | 'lastOccurredOn'>
  > = {}
): QuickRecommendationCandidate {
  return {
    item,
    usageCount: 2,
    recentCount: 0,
    midCount: 0,
    lastOccurredOn: '2026-12-01',
    ...stats,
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

  it('推荐列表内部同签名去重，保留先出现者且保持传入顺序', () => {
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

  it('推荐窗口：含今日共 30 天，近 7 天与 8–14 天边界精确', () => {
    expect(resolveRecommendationWindow('2026-12-21')).toEqual({
      sinceIso: '2026-11-22',
      untilIso: '2026-12-21',
      recentStartIso: '2026-12-15',
      midStartIso: '2026-12-08',
    });
  });

  it('加权得分：总次数 + 2×近 7 天 + 1×8–14 天，等价 3 / 2 / 1 分档权重', () => {
    expect(recommendationScore({ usageCount: 2, recentCount: 0, midCount: 0 })).toBe(2);
    expect(recommendationScore({ usageCount: 2, recentCount: 2, midCount: 0 })).toBe(6);
    expect(recommendationScore({ usageCount: 2, recentCount: 0, midCount: 2 })).toBe(4);
    expect(recommendationScore({ usageCount: 4, recentCount: 1, midCount: 1 })).toBe(7);
  });

  it('排名：近期高频优先于更早的更多次数，并过滤不足 2 次的偶发项', () => {
    const oldThree = makeCandidate(makeItem({ id: 'old_3', categoryId: 'cat_old' }), {
      usageCount: 3,
      recentCount: 0,
      midCount: 0,
      lastOccurredOn: '2026-12-01',
    });
    const midTwo = makeCandidate(makeItem({ id: 'mid_2', categoryId: 'cat_mid' }), {
      usageCount: 2,
      recentCount: 0,
      midCount: 2,
      lastOccurredOn: '2026-12-10',
    });
    const recentTwo = makeCandidate(makeItem({ id: 'recent_2', categoryId: 'cat_recent' }), {
      usageCount: 2,
      recentCount: 2,
      midCount: 0,
      lastOccurredOn: '2026-12-20',
    });
    const oneOff = makeCandidate(makeItem({ id: 'one_off', categoryId: 'cat_one' }), {
      usageCount: 1,
      recentCount: 1,
      midCount: 0,
      lastOccurredOn: '2026-12-21',
    });
    const ranked = rankRecommendedQuickButtons([oldThree, oneOff, midTwo, recentTwo], []);
    expect(ranked.map((i) => i.id)).toEqual(['recent_2', 'mid_2', 'old_3']);
  });

  it('排名：同分依次按总次数、最近发生日期、四元组签名稳定决胜', () => {
    const highUsage = makeCandidate(makeItem({ id: 'high_usage', categoryId: 'cat_high' }), {
      usageCount: 3,
      recentCount: 1,
      midCount: 0,
      lastOccurredOn: '2026-12-10',
    });
    const newer = makeCandidate(makeItem({ id: 'newer', categoryId: 'cat_newer' }), {
      usageCount: 2,
      recentCount: 1,
      midCount: 1,
      lastOccurredOn: '2026-12-20',
    });
    const older = makeCandidate(makeItem({ id: 'older', categoryId: 'cat_older' }), {
      usageCount: 2,
      recentCount: 1,
      midCount: 1,
      lastOccurredOn: '2026-12-15',
    });
    const sigB = makeCandidate(makeItem({ id: 'sig_b', categoryId: 'cat_z' }), {
      usageCount: 2,
      recentCount: 1,
      midCount: 1,
      lastOccurredOn: '2026-12-15',
    });
    const sigA = makeCandidate(makeItem({ id: 'sig_a', categoryId: 'cat_a' }), {
      usageCount: 2,
      recentCount: 1,
      midCount: 1,
      lastOccurredOn: '2026-12-15',
    });
    const ranked = rankRecommendedQuickButtons([older, sigB, highUsage, newer, sigA], []);
    expect(ranked.map((i) => i.id)).toEqual([
      'high_usage',
      'newer',
      'sig_a',
      'older',
      'sig_b',
    ]);
  });

  it('排名：先按模板覆盖过滤，再截断 limit，避免被覆盖项占位', () => {
    const covered = makeCandidate(makeItem({ id: 'covered', categoryId: 'cat_covered' }), {
      usageCount: 4,
      recentCount: 4,
      lastOccurredOn: '2026-12-21',
    });
    const next = makeCandidate(makeItem({ id: 'next', categoryId: 'cat_next' }), {
      usageCount: 3,
      recentCount: 1,
      lastOccurredOn: '2026-12-18',
    });
    const low = makeCandidate(makeItem({ id: 'low', categoryId: 'cat_low' }), {
      usageCount: 2,
      recentCount: 0,
      midCount: 2,
      lastOccurredOn: '2026-12-10',
    });
    const template = makeItem({ id: 'tpl', source: 'template', categoryId: 'cat_covered' });
    expect(
      rankRecommendedQuickButtons([low, covered, next], [template], 1).map((i) => i.id)
    ).toEqual(['next']);
    expect(
      rankRecommendedQuickButtons([low, covered, next], [template], 2).map((i) => i.id)
    ).toEqual(['next', 'low']);
  });

  it('冷启动推荐模板：按固定顺序生成、跳过缺失分类、覆盖过滤并尊重 limit', () => {
    const context = {
      categories: [
        { id: 'cat_exp_food_lunch', name: '堂食外卖', icon: 'restaurant', color: '#D97706' },
        { id: 'cat_exp_transport_metro', name: '公交地铁', icon: 'subway', color: '#0EA5E9' },
      ],
      expenseAccount: { id: 'acc_wallet', name: '钱包' },
    };
    const starters = buildStarterRecommendedQuickButtons(context, []);
    expect(starters.map((item) => [item.id, item.name, item.amountCents, item.source])).toEqual([
      ['sugg_expense_cat_exp_food_lunch_2000_acc_wallet', '堂食外卖', 2000, 'suggested'],
      ['sugg_expense_cat_exp_transport_metro_500_acc_wallet', '公交地铁', 500, 'suggested'],
    ]);
    expect(starters[0]).toMatchObject({
      type: 'expense',
      categoryId: 'cat_exp_food_lunch',
      categoryName: '堂食外卖',
      categoryIcon: 'restaurant',
      categoryColor: '#D97706',
      accountId: 'acc_wallet',
      accountName: '钱包',
      note: '',
    });
    expect(STARTER_QUICK_TEMPLATE_SPECS.length).toBeGreaterThanOrEqual(2);

    const covered = makeItem({
      id: 'tpl',
      source: 'template',
      categoryId: 'cat_exp_food_lunch',
      amountCents: 2000,
    });
    expect(buildStarterRecommendedQuickButtons(context, [covered]).map((item) => item.name)).toEqual([
      '公交地铁',
    ]);
    expect(buildStarterRecommendedQuickButtons(context, [], 1).map((item) => item.name)).toEqual([
      '堂食外卖',
    ]);
    expect(buildStarterRecommendedQuickButtons(context, [], 0)).toEqual([]);
    expect(
      buildStarterRecommendedQuickButtons({ ...context, expenseAccount: null }, [])
    ).toEqual([]);
  });
});