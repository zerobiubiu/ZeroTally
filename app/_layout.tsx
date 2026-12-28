import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { DatabaseProvider, useDatabaseContext } from '../src/db/database-context';
import { CurrencyProvider } from '../src/features/currency';
import {
  getAutoBackupGeneration,
  hasAutoBackupPending,
  markAutoBackupPending,
  runAutoCloudBackupIfNeeded,
} from '../src/features/cloud-backup/service';
import { AppUpdateProvider } from '../src/features/app-update';
import { processAutoDueRecurringPlans } from '../src/features/recurring/service';
import { subscribeReminderNotificationTap } from '../src/features/reminders/native-reminder';
import { AppLockOverlay } from '../src/features/security/components/AppLockOverlay';
import { SecurityProvider, useSecurity } from '../src/features/security/security-context';
import {
  getHapticsEnabledSetting,
  getThemePreferenceSetting,
} from '../src/features/settings';
import { flushDiagnosticLogsSync, logError } from '../src/shared/diagnostics/logger';
import { setHapticsEnabled } from '../src/shared/haptics/haptics';
import { AppErrorBoundary } from '../src/shared/ui/AppErrorBoundary';
import { ToastBanner, ToastProvider } from '../src/shared/ui/ToastProvider';
import { ThemeProvider, useTheme } from '../src/theme/theme-context';

/** 账本变动后防抖触发自动云备份的延迟毫秒数 */
const AUTO_CLOUD_BACKUP_DEBOUNCE_MS = 15_000;

interface GlobalErrorUtilsLike {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
}

let globalErrorHookInstalled = false;

function installGlobalDiagnosticErrorHandler(): void {
  if (globalErrorHookInstalled) {
    return;
  }
  const errorUtils = (globalThis as { ErrorUtils?: GlobalErrorUtilsLike }).ErrorUtils;
  if (!errorUtils?.getGlobalHandler || !errorUtils?.setGlobalHandler) {
    return;
  }
  globalErrorHookInstalled = true;
  const previousHandler = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    const errObj = error instanceof Error ? error : null;
    logError('app', 'global_unhandled_error', errObj?.message ?? String(error), {
      name: errObj?.name ?? 'UnknownError',
      isFatal: Boolean(isFatal),
      stack: errObj?.stack ?? null,
    });
    flushDiagnosticLogsSync();
    previousHandler?.(error, isFatal);
  });
}

function RootNavigator(): React.JSX.Element {
  const router = useRouter();
  const { theme, setPreference } = useTheme();
  const { db, isReady, error, revision, autoBackupRevision, notifyChange } = useDatabaseContext();
  const { ready: securityReady, isLocked } = useSecurity();
  const isLockedRef = useRef(isLocked);
  const pendingReminderRouteRef = useRef<'/record' | '/assets' | null>(null);
  const lastObservedAutoBackupRevisionRef = useRef(0);
  const autoRecurringCheckedRef = useRef(false);
  const autoBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    isLockedRef.current = isLocked;
    if (!isLocked && securityReady && pendingReminderRouteRef.current) {
      const target = pendingReminderRouteRef.current;
      pendingReminderRouteRef.current = null;
      router.push(target);
    }
  }, [isLocked, router, securityReady]);

  useEffect(() => {
    installGlobalDiagnosticErrorHandler();
  }, []);

  // 点击本地通知直达对应页（锁定态暂存，待解锁后再跳，杜绝穿透应用锁）
  useEffect(() => {
    return subscribeReminderNotificationTap((route) => {
      if (route === '/record' || route === '/assets') {
        if (isLockedRef.current) {
          pendingReminderRouteRef.current = route;
        } else {
          router.push(route);
        }
      }
    });
  }, [router]);

  // 启动时静默检查到期且开启自动入账的周期计划（幂等防重，零打扰未配置用户）
  useEffect(() => {
    if (!isReady || !db || autoRecurringCheckedRef.current) {
      return;
    }
    autoRecurringCheckedRef.current = true;
    void processAutoDueRecurringPlans(db)
      .then((res) => {
        if (res.postedCount > 0) {
          notifyChange();
        }
      })
      .catch(() => {});
  }, [db, isReady, notifyChange]);

  // 启动及导入全量备份后，从本地 SQLite 同步持久化的外观主题偏好
  useEffect(() => {
    if (!isReady || !db) {
      return;
    }
    let active = true;
    void (async () => {
      const [savedPref, hapticsEnabled] = await Promise.all([
        getThemePreferenceSetting(db),
        getHapticsEnabledSetting(db),
      ]);
      if (active) {
        setPreference(savedPref);
        setHapticsEnabled(hapticsEnabled);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, isReady, revision, setPreference]);

  /** 安排一次自动备份；定时任务携带代际，恢复/清空或更新的变更会让旧任务自动失效 */
  const scheduleAutoBackup = useCallback(
    (delayMs: number, options?: { bypassCooldown?: boolean }) => {
      if (!db) {
        return;
      }
      const arm = (ms: number, bypassCooldown: boolean, generation: number): void => {
        clearTimeout(autoBackupTimerRef.current ?? undefined);
        autoBackupTimerRef.current = setTimeout(() => {
          autoBackupTimerRef.current = null;
          void runAutoCloudBackupIfNeeded(db, { bypassCooldown, generation }).then((outcome) => {
            if (
              outcome.retryAfterMs !== null &&
              autoBackupTimerRef.current === null &&
              getAutoBackupGeneration() === generation
            ) {
              arm(outcome.retryAfterMs, false, generation);
            }
          });
        }, ms);
      };
      arm(delayMs, Boolean(options?.bypassCooldown), getAutoBackupGeneration());
    },
    [db]
  );

  // 账本真实变更后防抖静默触发自动云备份（导入/清空通过 skipAutoBackup 仅刷界面，不吞随后的真实新修改）
  useEffect(() => {
    if (
      !isReady ||
      !db ||
      autoBackupRevision === 0 ||
      autoBackupRevision === lastObservedAutoBackupRevisionRef.current
    ) {
      return;
    }
    lastObservedAutoBackupRevisionRef.current = autoBackupRevision;
    void markAutoBackupPending(db)
      .then(() => {
        scheduleAutoBackup(AUTO_CLOUD_BACKUP_DEBOUNCE_MS);
      })
      .catch(() => {});
  }, [autoBackupRevision, db, isReady, scheduleAutoBackup]);

  // 启动与回前台时补传未完成的自动备份；退到后台时立即尝试并绕过冷却
  useEffect(() => {
    if (!isReady || !db) {
      return;
    }
    const triggerIfPending = (): void => {
      void hasAutoBackupPending(db).then((pending) => {
        if (pending && autoBackupTimerRef.current === null) {
          scheduleAutoBackup(AUTO_CLOUD_BACKUP_DEBOUNCE_MS);
        }
      });
    };
    triggerIfPending();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        flushDiagnosticLogsSync();
        if (autoBackupTimerRef.current !== null) {
          scheduleAutoBackup(0, { bypassCooldown: true });
        }
      } else if (state === 'active') {
        triggerIfPending();
      }
    });
    return () => {
      sub.remove();
      if (autoBackupTimerRef.current !== null) {
        clearTimeout(autoBackupTimerRef.current);
        autoBackupTimerRef.current = null;
      }
    };
  }, [db, isReady, scheduleAutoBackup]);

  if (error) {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.surface }]}>
        <Text
          style={{
            color: theme.colors.expense,
            fontSize: theme.fontSize.lg,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          数据库初始化失败
        </Text>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.sm,
            marginTop: theme.spacing.sm,
            textAlign: 'center',
          }}
        >
          {error}
        </Text>
      </View>
    );
  }

  if (!isReady || !securityReady) {
    return (
      <View style={[styles.center, { backgroundColor: theme.colors.surface }]}>
        <ActivityIndicator size="large" color={theme.colors.action} />
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.sm,
            marginTop: theme.spacing.md,
          }}
        >
          加载中
        </Text>
      </View>
    );
  }

  return (
    <>
      <ToastProvider>
        <AppUpdateProvider>
        <StatusBar style={theme.mode === 'dark' ? 'light' : 'dark'} />
        <Stack
        screenLayout={RootStackScreenLayout}
        screenOptions={{
          headerStyle: { backgroundColor: theme.colors.surfaceRaised },
          headerTintColor: theme.colors.text,
          headerTitleStyle: {
            fontSize: theme.fontSize.lg,
            fontWeight: theme.fontWeight.semibold,
          },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: theme.colors.surface },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="record"
          options={{
            title: '记一笔',
            presentation: 'transparentModal',
            animation: 'slide_from_bottom',
            headerShown: false,
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen
          name="repayment"
          options={{
            title: '负债还款',
            presentation: 'transparentModal',
            animation: 'slide_from_bottom',
            headerShown: false,
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
        <Stack.Screen
          name="analytics"
          options={{
            title: '账务分析',
          }}
        />
        <Stack.Screen
          name="asset-trend"
          options={{
            title: '资产变化趋势',
          }}
        />
        <Stack.Screen
          name="search"
          options={{
            title: '搜索账单',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="account-form"
          options={{
            title: '账户',
            presentation: 'modal',
          }}
        />
        <Stack.Screen
          name="account-detail"
          options={{
            title: '账户详情',
          }}
        />
        <Stack.Screen
          name="account-info"
          options={{
            title: '账户信息',
          }}
        />
        <Stack.Screen
          name="credit-cycle-detail"
          options={{
            title: '账期详情',
          }}
        />
        <Stack.Screen
          name="account-dashboard"
          options={{
            title: '账户看板',
          }}
        />
        <Stack.Screen
          name="archived-accounts"
          options={{
            title: '已归档账户',
          }}
        />
        <Stack.Screen
          name="categories"
          options={{
            title: '分类管理',
          }}
        />
        <Stack.Screen
          name="cloud-backup"
          options={{
            title: '云备份',
          }}
        />
        <Stack.Screen
          name="backup-protection"
          options={{
            title: '备份保护',
          }}
        />
        <Stack.Screen
          name="statement-import"
          options={{
            title: '账单导入',
          }}
        />
        <Stack.Screen
          name="reconciliation"
          options={{
            title: '账户对账',
          }}
        />
        <Stack.Screen
          name="cashflow"
          options={{
            title: '现金流与订阅',
          }}
        />
        <Stack.Screen
          name="security"
          options={{
            title: '隐私与安全',
          }}
        />
        <Stack.Screen
          name="budgets"
          options={{
            title: '预算管理',
          }}
        />
        <Stack.Screen
          name="reimbursements"
          options={{
            title: '报销追踪',
          }}
        />
        <Stack.Screen
          name="recurring"
          options={{
            title: '周期账单',
          }}
        />
        <Stack.Screen
          name="mortgage-schedule"
          options={{
            title: '还款计划',
          }}
        />
        <Stack.Screen
          name="batch-record"
          options={{
            title: '快捷批量记账',
          }}
        />
        <Stack.Screen
          name="gestures-guide"
          options={{
            title: '手势与快捷技巧',
          }}
        />
        <Stack.Screen
          name="reminders"
          options={{
            title: '提醒与小组件',
          }}
        />
        <Stack.Screen
          name="about"
          options={{
            title: '关于',
          }}
        />
        <Stack.Screen
          name="privacy"
          options={{
            title: '隐私说明',
          }}
        />
        <Stack.Screen
          name="advanced-settings"
          options={{
            title: '高级设置',
          }}
        />
        <Stack.Screen
          name="currency-settings"
          options={{
            title: '货币与汇率',
          }}
        />
        <Stack.Screen
          name="diagnostics"
          options={{
            title: '诊断日志',
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            title: '设置',
          }}
        />
        </Stack>
        </AppUpdateProvider>
      </ToastProvider>
      <AppLockOverlay />
    </>
  );
}

export default function RootLayout(): React.JSX.Element {
  return (
    <AppErrorBoundary>
      <GestureHandlerRootView style={styles.root}>
        <SafeAreaProvider initialMetrics={initialWindowMetrics}>
          <ThemeProvider>
            <DatabaseProvider>
              <CurrencyProvider>
                <SecurityProvider>
                  <RootNavigator />
                </SecurityProvider>
              </CurrencyProvider>
            </DatabaseProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </AppErrorBoundary>
  );
}

function RootStackScreenLayout({
  route,
  children,
}: {
  route: { key: string; name: string };
  children: React.ReactElement;
}): React.ReactElement {
  if (route.name === '(tabs)') {
    return children;
  }
  return (
    <View style={styles.stackFrame}>
      <View style={styles.stackFrame}>{children}</View>
      <ToastBanner ownerName={route.name} includeBottomInset />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  stackFrame: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
});
