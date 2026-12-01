import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  hydrateDiagnosticLogs,
  logError,
  logInfo,
  setDiagnosticRuntimeOptions,
} from '../shared/diagnostics/logger';
import { syncAccountDueReminders } from '../features/reminders/native-reminder';
import { normalizeDiagnosticConfig, type DiagnosticConfig } from '../shared/diagnostics/types';
import { getExpoDatabase } from './expo-client';
import { initializeSchema } from './schema';
import { seedDefaultData } from './seed';
import type { SqlExecutor } from './types';

export interface NotifyChangeOptions {
  /** 仅刷新界面不触发自动云备份（用于导入/清空账本自身，避免覆写云端且不吞掉随后的新修改） */
  skipAutoBackup?: boolean;
}

interface DatabaseContextValue {
  db: SqlExecutor | null;
  isReady: boolean;
  error: string | null;
  /** 每次数据发生写入变更后递增，供页面订阅刷新 */
  revision: number;
  /** 仅在需要触发自动云备份的真实写入后递增 */
  autoBackupRevision: number;
  notifyChange: (options?: NotifyChangeOptions) => void;
}

const DatabaseContext = createContext<DatabaseContextValue | null>(null);

/** 读取并应用诊断日志配置；无配置或配置损坏时应用默认策略（同时宣告清理策略就绪） */
async function applyDiagnosticConfig(database: SqlExecutor): Promise<void> {
  const row = await database.getFirst<{ value: string }>(
    'SELECT value FROM app_settings WHERE key = ?',
    ['diagnostics_config']
  );
  let parsed: Partial<DiagnosticConfig> | null = null;
  if (row?.value) {
    try {
      parsed = JSON.parse(row.value) as Partial<DiagnosticConfig>;
    } catch {
      // 损坏配置沿用默认值
    }
  }
  setDiagnosticRuntimeOptions(normalizeDiagnosticConfig(parsed));
}

export function DatabaseProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [db, setDb] = useState<SqlExecutor | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [autoBackupRevision, setAutoBackupRevision] = useState(0);

  useEffect(() => {
    let active = true;

    async function bootstrap(): Promise<void> {
      try {
        logInfo('app', 'db_bootstrap_start', '开始初始化本地数据库');
        const database = await getExpoDatabase();
        await initializeSchema(database);
        // 先读取诊断日志运行时开关与清理策略，确保随后的历史日志水合按用户配置裁剪
        await applyDiagnosticConfig(database);
        await hydrateDiagnosticLogs();
        await seedDefaultData(database);
        logInfo('app', 'db_bootstrap_ready', '本地数据库就绪');
        if (active) {
          setDb(database);
          setIsReady(true);
        }
      } catch (err) {
        logError('app', 'db_bootstrap_error', '初始化本地数据库失败', {
          error: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? (err.stack ?? null) : null,
        });
        if (active) {
          const message = err instanceof Error ? err.message : '初始化本地数据库失败';
          setError(message);
        }
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // 导入 / 恢复备份会直接改写配置表：随账本变动重新应用日志配置，无需重启即生效
  useEffect(() => {
    if (!db || revision === 0) {
      return;
    }
    void applyDiagnosticConfig(db);
  }, [db, revision]);

  // 账户到期提醒：启动与每次账本变动后重排未来提醒日的系统定时通知（未授权不排程）
  useEffect(() => {
    if (!db) {
      return;
    }
    void syncAccountDueReminders(db).catch((err: unknown) => {
      // 通知调度失败不影响账本功能，但须留痕
      logError('reminders', 'account_due_schedule_failed', '重排账户到期提醒失败', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, [db, revision]);

  const notifyChange = useCallback((options?: NotifyChangeOptions) => {
    setRevision((prev) => prev + 1);
    if (!options?.skipAutoBackup) {
      setAutoBackupRevision((prev) => prev + 1);
    }
  }, []);

  const value = useMemo<DatabaseContextValue>(
    () => ({ db, isReady, error, revision, autoBackupRevision, notifyChange }),
    [db, isReady, error, revision, autoBackupRevision, notifyChange]
  );

  return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
}

export function useDatabaseContext(): DatabaseContextValue {
  const ctx = useContext(DatabaseContext);
  if (!ctx) {
    throw new Error('useDatabaseContext 必须在 DatabaseProvider 内部使用');
  }
  return ctx;
}

/**
 * 获取已就绪的数据库实例；仅在根布局确认 isReady 后渲染的业务页面中调用。
 */
export function useDatabase(): {
  db: SqlExecutor;
  revision: number;
  autoBackupRevision: number;
  notifyChange: (options?: NotifyChangeOptions) => void;
} {
  const { db, revision, autoBackupRevision, notifyChange } = useDatabaseContext();
  if (!db) {
    throw new Error('数据库尚未初始化完成');
  }
  return { db, revision, autoBackupRevision, notifyChange };
}
