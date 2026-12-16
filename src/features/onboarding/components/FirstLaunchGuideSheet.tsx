/**
 * 首次启动极轻量引导弹层：
 * - 仅在全新安装或首次见到时展示一次，关闭后持久化标记不再打扰
 * - 只保留 3 张认知卡片（本地数据、开始记账、账单导入），手势技巧改由情景提示按需出现
 */
import React, { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { FIRST_LAUNCH_CARDS } from '../rules';

export interface FirstLaunchGuideSheetProps {
  visible: boolean;
  onDismiss: () => void;
  onOpenFullGuide: () => void;
}

export function FirstLaunchGuideSheet({
  visible,
  onDismiss,
  onOpenFullGuide,
}: FirstLaunchGuideSheetProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const tips = useMemo(() => FIRST_LAUNCH_CARDS, []);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭新手手势提示"
          onPress={onDismiss}
          style={[styles.backdrop, { backgroundColor: theme.colors.scrim }]}
        />

        <View
          style={[
            styles.card,
            theme.elevation.floating,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: 16,
              marginBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={styles.header}>
            <View
              style={[
                styles.brandBadge,
                { backgroundColor: theme.colors.actionSurface, borderRadius: 12 },
              ]}
            >
              <AppIcon name="sparkles-outline" size={20} color={theme.colors.action} />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                欢迎使用 ZeroTally
              </Text>
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  marginTop: 2,
                }}
              >
                先了解这 {tips.length} 件事，其余随时可在设置中查阅
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 12 }}>
            {tips.map((tip, idx) => (
              <View
                key={tip.id}
                style={[
                  styles.tipRow,
                  idx < tips.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth,
                    borderBottomColor: theme.colors.divider,
                  },
                ]}
              >
                <View
                  style={[
                    styles.tipIcon,
                    { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10 },
                  ]}
                >
                  <AppIcon name={tip.icon} size={17} color={theme.colors.action} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {tip.title}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.textMuted,
                      fontSize: 12,
                      lineHeight: 17,
                      marginTop: 3,
                    }}
                  >
                    {tip.summary}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.footer}>
            <Button label="开始记账" onPress={onDismiss} />
            <Pressable
              accessibilityRole="button"
              onPress={onOpenFullGuide}
              style={({ pressed }) => [
                styles.moreBtn,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.textMuted,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                查看全部手势技巧（可在设置随时查阅）
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  card: {
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandBadge: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
  },
  tipIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  tipTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  gesturePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  footer: {
    marginTop: 14,
    gap: 8,
  },
  moreBtn: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
