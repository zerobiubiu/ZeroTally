/**
 * 全应用马达震动反馈统一封装：
 * - Android 优先走 Expo 官方推荐的 performAndroidHapticsAsync（系统原生线性马达 HapticFeedbackConstants），
 *   按设备 SDK 自动逐级回退，彻底告别 Vibrator.createWaveform(50ms, amp=30) 的软绵绵弱震感；
 * - iOS 直接映射到 UIFeedbackGenerator；
 * - 按交互语义分层：selection / light / medium / pickup / drop / toggle / longAlert / success / warning，
 *   并全局尊重设置里的「触感反馈」开关。
 */
import * as Haptics from 'expo-haptics';
import { Platform, Vibration } from 'react-native';

/** 全局触感反馈开关（默认开启；由应用设置中的「触感反馈」偏好同步） */
let hapticsEnabled = true;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
}

export function isHapticsEnabled(): boolean {
  return hapticsEnabled;
}

/** 在 Android 上按 SDK 支持度顺序尝试原生线性马达反馈，全部不支持时再落到 fallback */
async function playAndroidChain(
  types: readonly Haptics.AndroidHaptics[],
  fallback: () => Promise<void>
): Promise<void> {
  for (const type of types) {
    try {
      await Haptics.performAndroidHapticsAsync(type);
      return;
    } catch {
      // 低版本 SDK 不支持该常量时继续尝试下一档
    }
  }
  try {
    await fallback();
  } catch {
    // 忽略无震动硬件或模拟器异常
  }
}

export function hapticSelection(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      [Haptics.AndroidHaptics.Segment_Tick, Haptics.AndroidHaptics.Clock_Tick],
      () => Haptics.selectionAsync()
    );
    return;
  }
  void Haptics.selectionAsync().catch(() => {});
}

export function hapticLight(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      [Haptics.AndroidHaptics.Virtual_Key, Haptics.AndroidHaptics.Clock_Tick],
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    );
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

export function hapticMedium(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      [
        Haptics.AndroidHaptics.Drag_Start,
        Haptics.AndroidHaptics.Gesture_Start,
        Haptics.AndroidHaptics.Context_Click,
      ],
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    );
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

/** 按下抓取卡片/准备拖动时的利落浮起触感（类似 iOS 抓起桌面 App） */
export function hapticPickup(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      [
        Haptics.AndroidHaptics.Drag_Start,
        Haptics.AndroidHaptics.Long_Press,
        Haptics.AndroidHaptics.Context_Click,
      ],
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    );
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

/** 松手吸附落座时的短促清脆触感 */
export function hapticDrop(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      [
        Haptics.AndroidHaptics.Gesture_End,
        Haptics.AndroidHaptics.Virtual_Key_Release,
        Haptics.AndroidHaptics.Clock_Tick,
      ],
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid)
    );
    return;
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid).catch(() => {});
}

/** 进入/退出编辑模式等明确开关切换触感 */
export function hapticToggle(on: boolean): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain(
      on
        ? [
            Haptics.AndroidHaptics.Toggle_On,
            Haptics.AndroidHaptics.Confirm,
            Haptics.AndroidHaptics.Context_Click,
          ]
        : [
            Haptics.AndroidHaptics.Toggle_Off,
            Haptics.AndroidHaptics.Gesture_End,
            Haptics.AndroidHaptics.Clock_Tick,
          ],
      () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    );
    return;
  }
  void Haptics.impactAsync(
    on ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light
  ).catch(() => {});
}

export function hapticSuccess(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain([Haptics.AndroidHaptics.Confirm], () =>
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    );
    return;
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}

export function hapticWarning(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    void playAndroidChain([Haptics.AndroidHaptics.Reject], () =>
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
    );
    return;
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
}

/**
 * 撤回等强感知操作的长震动提醒（Android 使用 140ms 持续震动，与轻震动形成鲜明触感区分）。
 */
export function hapticLongAlert(): void {
  if (!hapticsEnabled) return;
  if (Platform.OS === 'android') {
    try {
      Vibration.vibrate(140);
      return;
    } catch {
      // 回退到 Expo Haptics
    }
  }
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  setTimeout(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  }, 75);
}
