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

interface DatabaseContextValue {
  db: SqlExecutor | null;
  isReady: boolean;
  error: string | null;
  /** 每次数据发生写入变更后递增，供页面订阅刷新 */
  revision: number;
  notifyChange: () => void;
}

const DatabaseContext = createContext<DatabaseContextValue | null>(null);

export function DatabaseProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [db, setDb] = useState<SqlExecutor | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;

    async function bootstrap(): Promise<void> {
      try {
        logInfo('app', 'db_bootstrap_start', '开始初始化本地数据库');
        const database = await getExpoDatabase();
        await initializeSchema(database);
        // 先读取诊断日志运行时开关与清理策略，确保随后的历史日志水合按用户配置裁剪
        const diagRow = await database.getFirst<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          ['diagnostics_config']
        );
        if (diagRow?.value) {
          try {
            const parsed = JSON.parse(diagRow.value) as Partial<DiagnosticConfig>;
            const normalized = normalizeDiagnosticConfig(parsed);
            setDiagnosticRuntimeOptions(normalized);
          } catch {
            // 忽略损坏配置，沿用默认值
          }
        }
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

  // 账户到期提醒：启动与每次账本变动后扫描当日命中账户，聚合单条本地通知（未授权静默跳过）
  useEffect(() => {
    if (!db) {
      return;
    }
    void syncAccountDueReminders(db).catch(() => {
      // 通知调度失败不影响账本功能
    });
  }, [db, revision]);

  const notifyChange = useCallback(() => {
    setRevision((prev) => prev + 1);
  }, []);

  const value = useMemo<DatabaseContextValue>(
    () => ({ db, isReady, error, revision, notifyChange }),
    [db, isReady, error, revision, notifyChange]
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
  notifyChange: () => void;
} {
  const { db, revision, notifyChange } = useDatabaseContext();
  if (!db) {
    throw new Error('数据库尚未初始化完成');
  }
  return { db, revision, notifyChange };
}
