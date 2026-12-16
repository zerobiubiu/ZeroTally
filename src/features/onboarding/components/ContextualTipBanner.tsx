import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { SqlExecutor } from '../../../db/types';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { useTheme } from '../../../theme/theme-context';
import { isContextualTipSeen, markContextualTipSeen } from '../repository';

export interface ContextualTipBannerProps {
  db: SqlExecutor;
  tipId: string;
  /** 触发条件成立时为 true（如记满 3 笔 / 账户数 >= 3）；未成立不查询也不展示 */
  enabled: boolean;
  message: string;
  revision?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * 情景式轻量提示条：在真实使用时刻原地出现，每条全局仅展示一次；点关闭后持久化已读。
 */
export function ContextualTipBanner({
  db,
  tipId,
  enabled,
  message,
  revision = 0,
  style,
}: ContextualTipBannerProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const [seen, setSeen] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    if (!enabled) {
      return () => {
        active = false;
      };
    }
    void isContextualTipSeen(db, tipId)
      .then((value) => {
        if (active) setSeen(value);
      })
      .catch(() => {
        if (active) setSeen(true);
      });
    return () => {
      active = false;
    };
  }, [db, enabled, revision, tipId]);

  if (!enabled || seen !== false) {
    return null;
  }

  const dismiss = () => {
    setSeen(true);
    void markContextualTipSeen(db, tipId).catch(() => {});
  };

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        {
          backgroundColor: theme.colors.actionSurface,
          borderRadius: theme.radius.md,
          paddingLeft: theme.spacing.md,
        },
        style,
      ]}
    >
      <AppIcon name="bulb-outline" size={17} color={theme.colors.action} />
      <Text
        style={{
          flex: 1,
          color: theme.colors.actionTextOnSubtle,
          fontSize: theme.fontSize.xs,
          lineHeight: 18,
          marginHorizontal: theme.spacing.sm,
        }}
      >
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="关闭这条提示"
        hitSlop={4}
        onPress={dismiss}
        style={({ pressed }) => [
          styles.closeBtn,
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <AppIcon name="close" size={16} color={theme.colors.actionTextOnSubtle} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  closeBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
