/**
 * 本地每日记账提醒系统通知适配层（基于 expo-notifications，100% 本地定时触发、零远端推送依赖）。
 */
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';
import { getTodayIsoDate } from '../../shared/date/date';
import type { SqlExecutor } from '../../db/types';
import { collectDueRemindersForToday, formatDueReminderMessage } from '../accounts/due-reminder-rules';
import { findAllAccounts } from '../accounts/repository';
import {
  DAILY_REMINDER_CHANNEL_ID,
  DAILY_REMINDER_NOTIFICATION_ID,
} from './rules';
import type { DailyReminderConfig } from './types';

let handlerConfigured = false;

export function ensureNotificationHandlerConfigured(): void {
  if (handlerConfigured || Platform.OS === 'web') {
    return;
  }
  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  await setNotificationChannelAsync(DAILY_REMINDER_CHANNEL_ID, {
    name: '每日记账提醒',
    importance: AndroidImportance.DEFAULT,
    vibrationPattern: [0, 180],
    lightColor: '#017853',
  });
}

async function requestNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  const current = await getPermissionsAsync();
  if (current.granted) {
    return true;
  }
  const requested = await requestPermissionsAsync();
  return requested.granted;
}

/**
 * 幂等同步系统每日本地定时提醒：先取消旧计划再按需重建，保证同一时刻最多只存在 1 条每日提醒。
 */
export async function syncDailyReminderSchedule(
  config: DailyReminderConfig
): Promise<{ scheduled: boolean; permissionDenied: boolean }> {
  if (Platform.OS === 'web') {
    return { scheduled: false, permissionDenied: false };
  }

  ensureNotificationHandlerConfigured();

  try {
    await cancelScheduledNotificationAsync(DAILY_REMINDER_NOTIFICATION_ID);
  } catch {
    // 若此前未注册该标识，安全忽略
  }

  if (!config.enabled) {
    return { scheduled: false, permissionDenied: false };
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    return { scheduled: false, permissionDenied: true };
  }

  await ensureAndroidChannel();

  await scheduleNotificationAsync({
    identifier: DAILY_REMINDER_NOTIFICATION_ID,
    content: {
      title: 'ZeroTally 记账提醒',
      body: config.message,
      sound: 'default',
      data: { route: '/record' },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DAILY,
      channelId: DAILY_REMINDER_CHANNEL_ID,
      hour: config.hour,
      minute: config.minute,
    },
  });

  return { scheduled: true, permissionDenied: false };
}

/**
 * 监听用户点击本地提醒通知进入应用，回调通知载荷中的目标路由（默认 '/record'）。
 */
export function subscribeReminderNotificationTap(
  onNavigate: (route: string) => void
): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }
  ensureNotificationHandlerConfigured();
  const sub = addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as { route?: unknown } | undefined;
    if (typeof data?.route === 'string' && data.route.startsWith('/')) {
      onNavigate(data.route);
    }
  });
  return () => {
    sub.remove();
  };
}

/** 账户到期提醒通知标识（同日聚合单条，重复调度直接覆盖） */
export const ACCOUNT_DUE_REMINDER_NOTIFICATION_ID = 'zerotally_account_due_reminder_v1';

/**
 * 账户到期提醒（还款日 / 收款日提前 N 天）：扫描配置了提醒的未归档账户，
 * 命中当日则聚合为一条本地通知（复用每日提醒渠道，不新增权限请求）。
 * - 仅在用户已授予通知权限时调度；未授权静默跳过（返回 skipped_permission）；
 * - 每次启动 / 账本变动后调用，先取消旧计划再按当日命中重建，天然幂等；
 * - 不做后台常驻定时器：App 未打开的当天不保证送达（与每日提醒的 DAILY 触发器互补，文档已写明）。
 */
export async function syncAccountDueReminders(
  db: SqlExecutor
): Promise<{ scheduled: boolean; hitCount: number; skippedPermission: boolean }> {
  if (Platform.OS === 'web') {
    return { scheduled: false, hitCount: 0, skippedPermission: false };
  }
  ensureNotificationHandlerConfigured();

  try {
    await cancelScheduledNotificationAsync(ACCOUNT_DUE_REMINDER_NOTIFICATION_ID);
  } catch {
    // 此前未注册该标识，安全忽略
  }

  const accounts = await findAllAccounts(db, false);
  const hits = collectDueRemindersForToday(accounts, getTodayIsoDate());
  if (hits.length === 0) {
    return { scheduled: false, hitCount: 0, skippedPermission: false };
  }

  const permission = await getPermissionsAsync();
  if (!permission.granted) {
    return { scheduled: false, hitCount: hits.length, skippedPermission: true };
  }

  await ensureAndroidChannel();
  await scheduleNotificationAsync({
    identifier: ACCOUNT_DUE_REMINDER_NOTIFICATION_ID,
    content: {
      title: 'ZeroTally 到期提醒',
      body: formatDueReminderMessage(hits),
      sound: 'default',
      data: { route: '/(tabs)/assets' },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.TIME_INTERVAL,
      channelId: DAILY_REMINDER_CHANNEL_ID,
      seconds: 1,
    },
  });
  return { scheduled: true, hitCount: hits.length, skippedPermission: false };
}
