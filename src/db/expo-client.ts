import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { SqlBindValue, SqlExecutor, SqlRunResult } from './types';

const DATABASE_NAME = 'keep_accounts.db';

let savepointCounter = 0;

interface ExpoQueryLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlBindValue[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getFirstAsync<T>(source: string, params: SqlBindValue[]): Promise<T | null>;
  getAllAsync<T>(source: string, params: SqlBindValue[]): Promise<T[]>;
}

function wrapTransactionExecutor(txn: ExpoQueryLike): SqlExecutor {
  const executor: SqlExecutor = {
    async exec(sql: string): Promise<void> {
      await txn.execAsync(sql);
    },
    async run(sql: string, params: readonly SqlBindValue[] = []): Promise<SqlRunResult> {
      const res = await txn.runAsync(sql, [...params]);
      return {
        changes: res.changes,
        lastInsertRowId: res.lastInsertRowId,
      };
    },
    async getFirst<T>(sql: string, params: readonly SqlBindValue[] = []): Promise<T | null> {
      return txn.getFirstAsync<T>(sql, [...params]);
    },
    async getAll<T>(sql: string, params: readonly SqlBindValue[] = []): Promise<T[]> {
      return txn.getAllAsync<T>(sql, [...params]);
    },
    async withTransaction<T>(task: (nestedTx: SqlExecutor) => Promise<T>): Promise<T> {
      savepointCounter += 1;
      const spName = `sp_nested_${savepointCounter}`;
      await txn.execAsync(`SAVEPOINT ${spName}`);
      try {
        const result = await task(executor);
        await txn.execAsync(`RELEASE SAVEPOINT ${spName}`);
        return result;
      } catch (error) {
        await txn.execAsync(`ROLLBACK TO SAVEPOINT ${spName}`);
        await txn.execAsync(`RELEASE SAVEPOINT ${spName}`);
        throw error;
      }
    },
  };
  return executor;
}

/** 连接级约束必须逐连接设置：新连接默认不启用外键，等待锁而不是立刻报 database is locked */
async function configureConnection(conn: SQLiteDatabase): Promise<void> {
  await conn.execAsync('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
}

const CONNECTION_PRAGMA_RE = /^\s*PRAGMA\s+foreign_keys\b/i;

/**
 * 主连接负责常规读写，独立的事务连接负责串行事务。
 * 不使用 withExclusiveTransactionAsync：它每次新开连接且不继承 foreign_keys，事务内外键约束会失效。
 */
export function wrapDatabaseExecutor(db: SQLiteDatabase, txDb: SQLiteDatabase): SqlExecutor {
  // 写操作统一排队：两条连接不会互相争写锁；事务内只能使用传入的 tx，不可回头调用外层执行器
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const current = queue.then(task, task);
    queue = current.catch(() => undefined);
    return current;
  };
  const txExecutor = wrapTransactionExecutor(txDb);

  return {
    async exec(sql: string): Promise<void> {
      await enqueue(async () => {
        await db.execAsync(sql);
        // 迁移重建表会临时开关外键，须同步到事务连接
        if (CONNECTION_PRAGMA_RE.test(sql)) {
          await txDb.execAsync(sql);
        }
      });
    },
    async run(sql: string, params: readonly SqlBindValue[] = []): Promise<SqlRunResult> {
      const res = await enqueue(() => db.runAsync(sql, [...params]));
      return {
        changes: res.changes,
        lastInsertRowId: res.lastInsertRowId,
      };
    },
    async getFirst<T>(sql: string, params: readonly SqlBindValue[] = []): Promise<T | null> {
      return db.getFirstAsync<T>(sql, [...params]);
    },
    async getAll<T>(sql: string, params: readonly SqlBindValue[] = []): Promise<T[]> {
      return db.getAllAsync<T>(sql, [...params]);
    },
    withTransaction<T>(task: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return enqueue(async () => {
        await txDb.execAsync('BEGIN IMMEDIATE');
        try {
          const result = await task(txExecutor);
          await txDb.execAsync('COMMIT');
          return result;
        } catch (error) {
          try {
            await txDb.execAsync('ROLLBACK');
          } catch {
            // SQLite 可能已自动回滚，保留原始错误
          }
          throw error;
        }
      });
    },
  };
}

async function openDatabase(): Promise<SqlExecutor> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  const txDb = await SQLite.openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
  await configureConnection(db);
  await configureConnection(txDb);
  return wrapDatabaseExecutor(db, txDb);
}

let cachedExecutorPromise: Promise<SqlExecutor> | null = null;

/**
 * 打开或复用 Android/移动端本地 SQLite 数据库连接
 */
export function getExpoDatabase(): Promise<SqlExecutor> {
  if (!cachedExecutorPromise) {
    cachedExecutorPromise = openDatabase().catch((error: unknown) => {
      cachedExecutorPromise = null;
      throw error;
    });
  }
  return cachedExecutorPromise;
}
