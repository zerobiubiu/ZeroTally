import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import {
  __resetDiagnosticsForTests,
  getDiagnosticEntries,
} from '../../shared/diagnostics/logger';
import { createAccount, getAccountById } from '../accounts/service';
import { createTransaction } from '../transactions/service';
import {
  createQuickTemplate,
  deleteQuickTemplate,
  executeQuickRecord,
  listAllQuickTemplates,
  listQuickRecordButtons,
  reorderQuickTemplates,
  updateQuickTemplate,
} from './service';

describe('quick-record 快捷记账服务层（真实 SQLite）', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('无自定义模板时，自动基于近 30 天高频收支流水生成推荐快捷按钮', async () => {
    // 近 30 天内记 3 次地铁 5 元、2 次咖啡 18 元、1 次偶发 66 元（不算常用），以及 1 笔 45 天前的旧账（应被排除）
    for (const date of ['2026-11-23', '2026-11-24', '2026-11-25']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 500,
        categoryId: 'cat_exp_transport_metro',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
        note: '上班地铁',
      });
    }
    for (const amountCents of [1800, 1800, 6600]) {
      await createTransaction(db, {
        type: 'expense',
        amountCents,
        categoryId: 'cat_exp_food_drinks',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: '2026-11-25',
      });
    }
    await createTransaction(db, {
      type: 'expense',
      amountCents: 9900,
      categoryId: 'cat_exp_shopping_daily',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-10-01',
    });

    const result = await listQuickRecordButtons(db, '2026-11-26');
    expect(result.custom).toHaveLength(0);
    expect(result.recommendations).toHaveLength(2);
    expect(result.recommendations.every((item) => item.source === 'recommended')).toBe(true);
    expect(result.recommendations[0]).toMatchObject({
      source: 'recommended',
      categoryId: 'cat_exp_transport_metro',
      amountCents: 500,
    });

    // 推荐项被快速点击记账导致排名变化后，其 ID 必须保持稳定（确保 3 秒原地撤销卡片不丢失状态）
    const coffeeBefore = result.recommendations[1]!;
    await executeQuickRecord(db, coffeeBefore, '2026-11-26');
    await executeQuickRecord(db, coffeeBefore, '2026-11-26');
    const reordered = await listQuickRecordButtons(db, '2026-11-26');
    expect(reordered.recommendations[0]?.id).toBe(coffeeBefore.id);
  });

  it('支持自定义快捷模板增改删，存在自定义时优先展示自定义，并可一键入账联动余额', async () => {
    const tpl = await createQuickTemplate(db, {
      name: '早饭',
      type: 'expense',
      amountCents: 1200,
      categoryId: 'cat_exp_food_lunch',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '豆浆油条',
    });

    const updated = await updateQuickTemplate(db, tpl.id, {
      name: '早餐套餐',
      type: 'expense',
      amountCents: 1500,
      categoryId: 'cat_exp_food_lunch',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '豆浆包子',
    });
    expect(updated.name).toBe('早餐套餐');
    expect(updated.amountCents).toBe(1500);

    const list = await listQuickRecordButtons(db, '2026-11-26');
    expect(list.custom).toHaveLength(1);
    // 尚无高频流水时，回退展示冷启动推荐模板（默认模板均未被当前自定义模板覆盖）
    expect(list.recommendations).toHaveLength(5);
    expect(list.recommendations.every((item) => item.source === 'suggested')).toBe(true);

    const tx = await executeQuickRecord(db, list.custom[0]!, '2026-11-26');
    expect(tx.amountCents).toBe(1500);
    expect(tx.note).toBe('豆浆包子');
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(-1500);

    await executeQuickRecord(db, list.custom[0]!, '2026-11-26');
    await deleteQuickTemplate(db, tpl.id);
    const afterDelete = await listQuickRecordButtons(db, '2026-11-26');
    expect(afterDelete.custom).toHaveLength(0);
    // 删除模板后，此前一键入账留下的同签名高频流水重新成为未覆盖推荐
    expect(afterDelete.recommendations).toHaveLength(1);
    expect(afterDelete.recommendations[0]).toMatchObject({
      categoryId: 'cat_exp_food_lunch',
      amountCents: 1500,
    });
  });

  describe('手动排序', () => {
    const input = {
      type: 'expense',
      amountCents: 500,
      categoryId: 'cat_exp_transport_metro',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
    } as const;

    it('跨页移动同名卡，保留每张卡的内容、推荐顺序与账户余额，新卡追加在最后', async () => {
      for (let i = 1; i <= 7; i++) {
        await createQuickTemplate(db, { ...input, name: '地铁', amountCents: i * 100, note: `线路${i}` });
      }
      const { custom, recommendations } = await listQuickRecordButtons(db);
      const moved = [custom[6]!, ...custom.slice(0, 6)];
      await reorderQuickTemplates(db, moved.map((card) => card.id));
      expect(await listQuickRecordButtons(db)).toEqual({ custom: moved, recommendations });

      const appended = await createQuickTemplate(db, { ...input, name: '返程' });
      const stored = await listAllQuickTemplates(db);
      expect(stored.map((card) => card.id)).toEqual([...moved.map((card) => card.id), appended.id]);
      expect((await getAccountById(db, input.accountId))?.balanceCents).toBe(0);
    });

    it('停用的卡片保留原位置，恢复后与并列序号的旧卡均按新顺序展示', async () => {
      const a = await createQuickTemplate(db, { ...input, name: '上班' });
      const hidden = await createQuickTemplate(db, {
        ...input, name: '午餐', categoryId: 'cat_exp_food_lunch',
      });
      const b = await createQuickTemplate(db, { ...input, name: '下班' });
      await db.run('UPDATE categories SET is_archived = 1 WHERE id = ?', [hidden.categoryId]);
      await reorderQuickTemplates(db, [b.id, a.id]);
      expect((await listAllQuickTemplates(db))[1]).toEqual(hidden);
      await db.run('UPDATE categories SET is_archived = 0 WHERE id = ?', [hidden.categoryId]);
      const readIds = async () => (await listQuickRecordButtons(db)).custom.map((card) => card.id);
      expect(await readIds()).toEqual([b.id, hidden.id, a.id]);

      await db.run('UPDATE quick_templates SET sort_order = 0');
      const reversed = (await readIds()).reverse();
      await reorderQuickTemplates(db, reversed);
      expect(await readIds()).toEqual(reversed);
    });

    it('拒绝重复、遗漏、失效或推荐 ID，写入中途失败也不留下半套排序', async () => {
      const a = await createQuickTemplate(db, { ...input, name: '上班' });
      const b = await createQuickTemplate(db, { ...input, name: '下班' });
      const original = await listAllQuickTemplates(db);
      const rec = (await listQuickRecordButtons(db)).recommendations[0]!;
      await expect(reorderQuickTemplates(db, [a.id, a.id])).rejects.toThrow('重复');
      for (const ids of [[b.id], [b.id, 'removed'], [b.id, rec.id]]) {
        await expect(reorderQuickTemplates(db, ids)).rejects.toThrow('已变化');
      }
      await db.exec(`CREATE TRIGGER refuse_second_move BEFORE UPDATE OF sort_order ON quick_templates
        WHEN OLD.name = '上班' BEGIN SELECT RAISE(ABORT, '排序写入失败'); END`);
      await expect(reorderQuickTemplates(db, [b.id, a.id])).rejects.toThrow('排序写入失败');
      expect(await listAllQuickTemplates(db)).toEqual(original);
    });
  });

  it('存在自定义模板时仍返回常用推荐，并剔除与活跃模板同签名的已覆盖项', async () => {
    for (const date of ['2026-11-24', '2026-11-25']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 500,
        categoryId: 'cat_exp_transport_metro',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    for (const date of ['2026-11-24', '2026-11-25']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 1800,
        categoryId: 'cat_exp_food_drinks',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    // 自定义模板覆盖「地铁 5 元」签名（模板名称与推荐不同，不影响判定）
    await createQuickTemplate(db, {
      name: '上班地铁',
      type: 'expense',
      amountCents: 500,
      categoryId: 'cat_exp_transport_metro',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
    });

    const result = await listQuickRecordButtons(db, '2026-11-26');
    expect(result.custom).toHaveLength(1);
    expect(result.recommendations).toHaveLength(1);
    expect(result.recommendations[0]).toMatchObject({
      source: 'recommended',
      categoryId: 'cat_exp_food_drinks',
      amountCents: 1800,
    });
  });

  it('推荐项转为常驻模板后，因签名被覆盖立即从推荐区消失', async () => {
    for (const date of ['2026-11-24', '2026-11-25']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 500,
        categoryId: 'cat_exp_transport_metro',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    const before = await listQuickRecordButtons(db, '2026-11-26');
    expect(before.recommendations).toHaveLength(1);
    const rec = before.recommendations[0]!;

    // 模拟「常驻」按钮：以推荐项字段（名称取分类名）创建自定义模板
    const promoted = await createQuickTemplate(db, {
      name: rec.name,
      type: rec.type,
      amountCents: rec.amountCents,
      categoryId: rec.categoryId,
      accountId: rec.accountId,
      note: '',
    });
    expect(promoted.name).toBe(rec.categoryName);

    const after = await listQuickRecordButtons(db, '2026-11-26');
    expect(after.custom).toHaveLength(1);
    // 唯一高频项被常驻覆盖后，冷启动推荐模板接替展示，与已常驻模板同签名的「公交地铁 ¥5」被剔除
    expect(after.recommendations).toHaveLength(4);
    expect(after.recommendations.every((item) => item.source === 'suggested')).toBe(true);
    expect(
      after.recommendations.some(
        (item) => item.categoryId === 'cat_exp_transport_metro' && item.amountCents === 500
      )
    ).toBe(false);
  });

  it('模板增改删各聚合一条 before/after 日志；一键入账只由 transactions 层发事件', async () => {
    __resetDiagnosticsForTests();
    const tpl = await createQuickTemplate(db, {
      name: '早餐',
      type: 'expense',
      amountCents: 1200,
      categoryId: 'cat_exp_food_lunch',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '',
    });
    await updateQuickTemplate(db, tpl.id, {
      name: '早餐套餐',
      type: 'expense',
      amountCents: 1500,
      categoryId: 'cat_exp_food_lunch',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '',
    });

    const created = getDiagnosticEntries().filter((e) => e.event === 'template_created');
    expect(created).toHaveLength(1);
    expect(created[0]!.module).toBe('quick-record');
    expect(created[0]!.data?.after).toMatchObject({
      id: tpl.id,
      name: '早餐',
      amountCents: 1200,
    });
    const updated = getDiagnosticEntries().filter((e) => e.event === 'template_updated');
    expect(updated).toHaveLength(1);
    expect(updated[0]!.data?.before).toMatchObject({ amountCents: 1200 });
    expect(updated[0]!.data?.after).toMatchObject({ name: '早餐套餐', amountCents: 1500 });
    expect(typeof updated[0]!.data?.durationMs).toBe('number');

    // 一键入账：quick-record 层不发事件，仅 transactions 层一条 transaction_created
    __resetDiagnosticsForTests();
    await executeQuickRecord(db, tpl, '2026-11-26');
    const execEntries = getDiagnosticEntries();
    expect(execEntries.filter((e) => e.module === 'quick-record')).toHaveLength(0);
    expect(execEntries.filter((e) => e.event === 'transaction_created')).toHaveLength(1);

    // 删除：warn 级单条终态含 before 快照
    __resetDiagnosticsForTests();
    await deleteQuickTemplate(db, tpl.id);
    const deleted = getDiagnosticEntries().filter((e) => e.event === 'template_deleted');
    expect(deleted).toHaveLength(1);
    expect(deleted[0]!.level).toBe('warn');
    expect(deleted[0]!.data?.before).toMatchObject({ id: tpl.id, amountCents: 1500 });
    __resetDiagnosticsForTests();
  });

  it('靠前的推荐全部常驻后继续补位，不会整区消失', async () => {
    for (let i = 1; i <= 12; i += 1) {
      for (let k = 0; k < 2; k += 1) {
        await createTransaction(db, {
          type: 'expense',
          amountCents: 1000 + i,
          categoryId: 'cat_exp_food_drinks',
          accountId: DEFAULT_WALLET_ACCOUNT_ID,
          toAccountId: null,
          occurredOn: '2026-11-25',
        });
      }
    }
    const first = (await listQuickRecordButtons(db, '2026-11-26')).recommendations;
    expect(first).toHaveLength(8);
    for (const rec of first) {
      await createQuickTemplate(db, {
        name: `常驻${rec.amountCents}`,
        type: rec.type,
        amountCents: rec.amountCents,
        categoryId: rec.categoryId,
        accountId: rec.accountId,
      });
    }
    expect((await listQuickRecordButtons(db, '2026-11-26')).recommendations).toHaveLength(4);
  });

  it('回归：创建与更新快捷模板时校验账户模板交易限制（debt/lent 与投资理财支出均拦截）', async () => {
    const debt = await createAccount(db, {
      name: '外债',
      category: 'loan',
      initialBalanceCents: -10_000,
      icon: 'receipt-outline',
      color: '#C25A00',
    });
    const invest = await createAccount(db, {
      name: '理财账户',
      category: 'investment',
      initialBalanceCents: 50_000,
      icon: 'trending-up-outline',
      color: '#D97706',
    });

    await expect(
      createQuickTemplate(db, {
        name: '非法欠款支出',
        type: 'expense',
        amountCents: 1_000,
        categoryId: 'cat_exp_food',
        accountId: debt.id,
      })
    ).rejects.toThrow('仅支持转账');

    await expect(
      createQuickTemplate(db, {
        name: '非法理财支出',
        type: 'expense',
        amountCents: 1_000,
        categoryId: 'cat_exp_food',
        accountId: invest.id,
      })
    ).rejects.toThrow('不支持直接支出');

    // 投资理财可创建收入快捷模板
    const investIncome = await createQuickTemplate(db, {
      name: '分红入账',
      type: 'income',
      amountCents: 5_000,
      categoryId: 'cat_inc_other',
      accountId: invest.id,
    });
    expect(investIncome.accountId).toBe(invest.id);

    // 将合法模板改为投资理财支出时同样拦截
    await expect(
      updateQuickTemplate(db, investIncome.id, {
        name: '改支出',
        type: 'expense',
        amountCents: 5_000,
        categoryId: 'cat_exp_food',
        accountId: invest.id,
      })
    ).rejects.toThrow('不支持直接支出');
  });

  it('推荐权重按发生日期分档：近期 2 次优先于更早的 3 次，并排除未来日期与平账记录', async () => {
    // 15–30 天档：3 次（每次 1 分，共 3 分）
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 500,
        categoryId: 'cat_exp_transport_metro',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    // 8–14 天档：2 次（每次 2 分，共 4 分）
    for (const date of ['2026-12-09', '2026-12-10']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 1800,
        categoryId: 'cat_exp_food_drinks',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    // 近 7 天档：2 次（每次 3 分，共 6 分）
    for (const date of ['2026-12-20', '2026-12-21']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 2500,
        categoryId: 'cat_exp_food_lunch',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    // 未来日期流水：即使重复 2 次也不计入推荐
    for (const date of ['2026-12-22', '2026-12-23']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 9900,
        categoryId: 'cat_exp_shopping_daily',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
      });
    }
    // 平账生成的分类收支：即使固定金额重复 2 次也不计入推荐
    for (const date of ['2026-12-20', '2026-12-21']) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 6600,
        categoryId: 'cat_exp_shopping_daily',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: date,
        note: '平账(0 ~ 66)',
      });
    }

    const result = await listQuickRecordButtons(db, '2026-12-21');
    expect(result.recommendations.map((item) => item.amountCents)).toEqual([2500, 1800, 500]);
  });

  it('推荐近期加权与同分决胜使用发生日期 occurred_on，而非录入时间 created_at', async () => {
    for (let i = 0; i < 2; i += 1) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 1800,
        categoryId: 'cat_exp_food_drinks',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: '2026-12-20',
      });
    }
    for (let i = 0; i < 2; i += 1) {
      await createTransaction(db, {
        type: 'expense',
        amountCents: 500,
        categoryId: 'cat_exp_transport_metro',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        toAccountId: null,
        occurredOn: '2026-12-01',
      });
    }
    // 模拟导入：近期发生流水的录入时间更早，早期流水的录入时间更新
    await db.run('UPDATE transactions SET created_at = ? WHERE amount_cents = ?', [
      '2026-12-01T00:00:00.000Z',
      1800,
    ]);
    await db.run('UPDATE transactions SET created_at = ? WHERE amount_cents = ?', [
      '2026-12-21T23:00:00.000Z',
      500,
    ]);

    const result = await listQuickRecordButtons(db, '2026-12-21');
    expect(result.recommendations.map((item) => item.amountCents)).toEqual([1800, 500]);
  });

  it('冷启动没有高频流水时给出推荐模板，常驻后退出并继续补位', async () => {
    const first = await listQuickRecordButtons(db, '2026-12-21');
    expect(first.custom).toHaveLength(0);
    expect(
      first.recommendations.map((item) => ({
        source: item.source,
        categoryId: item.categoryId,
        amountCents: item.amountCents,
        name: item.name,
        accountId: item.accountId,
      }))
    ).toEqual([
      {
        source: 'suggested',
        categoryId: 'cat_exp_food_lunch',
        amountCents: 2000,
        name: '堂食外卖',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
      },
      {
        source: 'suggested',
        categoryId: 'cat_exp_transport_metro',
        amountCents: 500,
        name: '公交地铁',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
      },
      {
        source: 'suggested',
        categoryId: 'cat_exp_food_drinks',
        amountCents: 1500,
        name: '水果零饮',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
      },
      {
        source: 'suggested',
        categoryId: 'cat_exp_shopping_daily',
        amountCents: 3000,
        name: '日用百货',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
      },
      {
        source: 'suggested',
        categoryId: 'cat_exp_food_dinner',
        amountCents: 3000,
        name: '食材调料',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
      },
    ]);
    expect(first.recommendations[0]).toMatchObject({
      categoryName: '堂食外卖',
      accountName: '钱包',
    });
    // 重复加载 ID 稳定，保证推荐模板原地撤销卡片不丢失状态
    expect(
      (await listQuickRecordButtons(db, '2026-12-21')).recommendations.map((item) => item.id)
    ).toEqual(first.recommendations.map((item) => item.id));

    const promoted = first.recommendations[0]!;
    await createQuickTemplate(db, {
      name: promoted.name,
      type: promoted.type,
      amountCents: promoted.amountCents,
      categoryId: promoted.categoryId,
      accountId: promoted.accountId,
      note: '',
    });
    const after = await listQuickRecordButtons(db, '2026-12-21');
    expect(after.custom).toHaveLength(1);
    expect(after.recommendations).toHaveLength(4);
    expect(after.recommendations.some((item) => item.id === promoted.id)).toBe(false);
    expect(after.recommendations.every((item) => item.source === 'suggested')).toBe(true);
  });

  it('推荐模板按当前分类名称生成，跳过停用分类，无可用支出账户时不返回', async () => {
    await db.run('UPDATE categories SET name = ? WHERE id = ?', ['工作餐', 'cat_exp_food_lunch']);
    await db.run('UPDATE categories SET is_archived = 1 WHERE id = ?', [
      'cat_exp_transport_metro',
    ]);
    const renamed = await listQuickRecordButtons(db, '2026-12-21');
    expect(renamed.recommendations.map((item) => item.name)).toEqual([
      '工作餐',
      '水果零饮',
      '日用百货',
      '食材调料',
    ]);
    expect(renamed.recommendations[0]).toMatchObject({
      source: 'suggested',
      categoryName: '工作餐',
    });

    await db.run('UPDATE accounts SET is_archived = 1 WHERE id = ?', [
      DEFAULT_WALLET_ACCOUNT_ID,
    ]);
    const noAccount = await listQuickRecordButtons(db, '2026-12-21');
    expect(noAccount.recommendations).toEqual([]);
  });
});
