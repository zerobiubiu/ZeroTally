/**
 * 本地每日记账提醒系统通知适配层（基于 expo-notifications，100% 本地定时触发、零远端推送依赖）。
 */
import {
  addNotificationResponseReceivedListener,
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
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
import { collectUpcomingDueReminders, formatDueReminderMessage } from '../accounts/rules/due-reminder-rules';
import { logInfo, logWarn } from '../../shared/diagnostics/logger';
import { getAppSetting, setAppSetting } from '../settings/repository';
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
    logInfo('reminders', 'daily_reminder_cancelled', '已取消每日记账系统通知', {
      enabled: false,
    });
    return { scheduled: false, permissionDenied: false };
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    logWarn('reminders', 'daily_reminder_permission_denied', '每日记账提醒未获系统通知权限，已降级关闭', {
      hour: config.hour,
      minute: config.minute,
    });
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

  logInfo('reminders', 'daily_reminder_scheduled', '已排程每日记账系统通知', {
    enabled: true,
    hour: config.hour,
    minute: config.minute,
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

/** 账户到期提醒通知标识前缀（按提醒日聚合，一天一条） */
export const ACCOUNT_DUE_REMINDER_PREFIX = 'zerotally_account_due_';
/** 旧版单条即时提醒标识，升级后统一清除 */
const LEGACY_ACCOUNT_DUE_REMINDER_ID = 'zerotally_account_due_reminder_v1';
/** 已排程提醒的指纹（本机运行状态，不进备份）：避免每次账本变动重排与当天重复提醒 */
const ACCOUNT_DUE_SCHEDULE_KEY = 'account_due_schedule_v1';
const DUE_REMINDER_HOUR = 9;

/** 为账户到期提醒申请通知权限；返回是否已获授权 */
export async function requestDueReminderPermission(): Promise<boolean> {
  return requestNotificationPermission();
}

/**
 * 账户到期提醒（还款日 / 收款日提前 N 天）：预排未来数月，每个提醒日 09:00 一条系统定时通知，
 * 不打开 App 也能送达。启动与账本变动后调用，内容未变则跳过，不会重复弹出。
 * 今天的提醒若已过 09:00 且此前未排过（如刚设置），补一条 1 分钟后的通知。
 */
export async function syncAccountDueReminders(db: SqlExecutor): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  const todayIso = getTodayIsoDate();
  const groups = collectUpcomingDueReminders(await findAllAccounts(db, false), todayIso);
  const permission = await getPermissionsAsync();
  const planned: Record<string, string> = {};
  if (permission.granted) {
    for (const group of groups) {
      planned[group.remindDate] = formatDueReminderMessage(group.hits);
    }
  }
  const previous = parseDueSchedule(await getAppSetting(db, ACCOUNT_DUE_SCHEDULE_KEY));
  if (JSON.stringify(previous) === JSON.stringify(planned)) {
    return;
  }

  ensureNotificationHandlerConfigured();
  for (const item of await getAllScheduledNotificationsAsync()) {
    if (
      item.identifier.startsWith(ACCOUNT_DUE_REMINDER_PREFIX) ||
      item.identifier === LEGACY_ACCOUNT_DUE_REMINDER_ID
    ) {
      await cancelScheduledNotificationAsync(item.identifier);
    }
  }
  if (Object.keys(planned).length > 0) {
    await ensureAndroidChannel();
  }
  for (const [remindDate, body] of Object.entries(planned)) {
    const [y, m, d] = remindDate.split('-').map(Number);
    const at = new Date(y!, m! - 1, d!, DUE_REMINDER_HOUR, 0, 0, 0);
    const overdueToday = at.getTime() <= Date.now();
    if (overdueToday && previous[remindDate] === body) {
      continue;
    }
    await scheduleNotificationAsync({
      identifier: `${ACCOUNT_DUE_REMINDER_PREFIX}${remindDate}`,
      content: {
        title: 'ZeroTally 到期提醒',
        body,
        sound: 'default',
        data: { route: '/assets' },
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DATE,
        channelId: DAILY_REMINDER_CHANNEL_ID,
        date: overdueToday ? new Date(Date.now() + 60_000) : at,
      },
    });
  }
  await setAppSetting(db, ACCOUNT_DUE_SCHEDULE_KEY, JSON.stringify(planned), undefined, {
    silent: true,
  });
  logInfo('reminders', 'account_due_scheduled', '重排账户到期提醒', {
    before: previous,
    after: planned,
    permissionGranted: permission.granted,
    matchedDays: groups.length,
  });
}

function parseDueSchedule(raw: string | null): Record<string, string> {
  if (!raw) {
    return {};
  }
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}
