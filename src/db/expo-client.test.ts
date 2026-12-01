import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { wrapDatabaseExecutor } from './expo-client';
import { initializeSchema } from './schema';
import { seedDefaultData } from './seed';
import type { SqlBindValue, SqlExecutor } from './types';

vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));

/** 以 node:sqlite 文件库模拟 expo-sqlite 的单条连接 */
function fakeConnection(file: string): { conn: SQLiteDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(file, { enableForeignKeyConstraints: false });
  const conn = {
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, params: SqlBindValue[]) => {
      const res = raw.prepare(sql).run(...params);
      return { changes: Number(res.changes), lastInsertRowId: Number(res.lastInsertRowid) };
    },
    getFirstAsync: async (sql: string, params: SqlBindValue[]) =>
      raw.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, params: SqlBindValue[]) => raw.prepare(sql).all(...params),
  } as unknown as SQLiteDatabase;
  return { conn, raw };
}

describe('expo-sqlite 适配层（双连接）', () => {
  let dir: string;
  let db: SqlExecutor;
  let closers: DatabaseSync[];

  beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'zerotally-'));
    const file = path.join(dir, 'ledger.db');
    const main = fakeConnection(file);
    const tx = fakeConnection(file);
    for (const item of [main, tx]) {
      item.raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 100;');
    }
    closers = [main.raw, tx.raw];
    db = wrapDatabaseExecutor(main.conn, tx.conn);
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    closers.forEach((item) => item.close());
    rmSync(dir, { recursive: true, force: true });
  });

  it('事务内外键约束生效，违规整体回滚', async () => {
    await expect(
      db.withTransaction(async (tx) => {
        await tx.run("UPDATE accounts SET name = '改名' WHERE id = 'acc_wallet'");
        await tx.run(
          `INSERT INTO quick_templates (id, name, type, amount_cents, category_id, account_id, created_at, updated_at)
           VALUES ('t', 't', 'expense', 1, 'missing', 'acc_wallet', 'x', 'x')`
        );
      })
    ).rejects.toThrow('FOREIGN KEY');
    expect(await db.getFirst('SELECT name FROM accounts WHERE id = ?', ['acc_wallet'])).toEqual({
      name: '钱包',
    });
  });

  it('并发事务与普通写入串行执行，互不争锁', async () => {
    await Promise.all([
      ...Array.from({ length: 5 }, () =>
        db.withTransaction(async (tx) => {
          await tx.run('UPDATE accounts SET balance_cents = balance_cents + 1');
          await new Promise((resolve) => setTimeout(resolve, 5));
          await tx.run('UPDATE accounts SET balance_cents = balance_cents + 1');
        })
      ),
      db.run('UPDATE accounts SET balance_cents = balance_cents + 100'),
    ]);
    expect(await db.getFirst('SELECT balance_cents FROM accounts')).toEqual({ balance_cents: 110 });
  });

  it('一个事务失败不影响后续事务', async () => {
    await expect(
      db.withTransaction(async () => {
        throw new Error('中断');
      })
    ).rejects.toThrow('中断');
    await db.withTransaction(async (tx) => {
      await tx.run('UPDATE accounts SET balance_cents = 7');
    });
    expect(await db.getFirst('SELECT balance_cents FROM accounts')).toEqual({ balance_cents: 7 });
  });
});
