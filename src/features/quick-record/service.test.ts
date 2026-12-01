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
  listQuickRecordButtons,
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
      categoryId: 'cat_exp_food_breakfast',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '豆浆油条',
    });

    const updated = await updateQuickTemplate(db, tpl.id, {
      name: '早餐套餐',
      type: 'expense',
      amountCents: 1500,
      categoryId: 'cat_exp_food_breakfast',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '豆浆包子',
    });
    expect(updated.name).toBe('早餐套餐');
    expect(updated.amountCents).toBe(1500);

    const list = await listQuickRecordButtons(db, '2026-11-26');
    expect(list.custom).toHaveLength(1);
    expect(list.recommendations).toHaveLength(0);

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
      categoryId: 'cat_exp_food_breakfast',
      amountCents: 1500,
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
    expect(after.recommendations).toHaveLength(0);
  });

  it('模板增改删各聚合一条 before/after 日志；一键入账只由 transactions 层发事件', async () => {
    __resetDiagnosticsForTests();
    const tpl = await createQuickTemplate(db, {
      name: '早餐',
      type: 'expense',
      amountCents: 1200,
      categoryId: 'cat_exp_food_breakfast',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      note: '',
    });
    await updateQuickTemplate(db, tpl.id, {
      name: '早餐套餐',
      type: 'expense',
      amountCents: 1500,
      categoryId: 'cat_exp_food_breakfast',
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
});
