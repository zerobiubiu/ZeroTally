import React, { useEffect, useState } from 'react';
import {
  Animated,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from '../motion/use-reduced-motion';
import { useTheme } from '../../theme/theme-context';

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * 轻脉冲骨架占位块：默认遵循 Reduce Motion（开启时退化为静态柔和底块）。
 */
export function Skeleton({
  width = '100%',
  height = 12,
  radius,
  style,
}: SkeletonProps): React.JSX.Element {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0.65));

  useEffect(() => {
    if (reducedMotion) {
      opacity.setValue(0.7);
      return;
    }
    opacity.setValue(0.55);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 650,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.55,
          duration: 650,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [opacity, reducedMotion]);

  return (
    <Animated.View
      style={[
        styles.block,
        {
          width,
          height,
          borderRadius: radius ?? theme.radius.sm,
          backgroundColor: theme.colors.skeleton,
          opacity,
        },
        style,
      ]}
    />
  );
}

function SkeletonRow({ height = 60 }: { height?: number }): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View style={[styles.row, { paddingHorizontal: theme.spacing.lg, minHeight: height }]}>
      <Skeleton width={38} height={38} radius={theme.radius.full} />
      <View style={styles.rowBody}>
        <Skeleton width="55%" height={14} />
        <Skeleton width="38%" height={11} />
      </View>
      <View style={styles.rowRight}>
        <Skeleton width={64} height={14} />
        <Skeleton width={44} height={11} />
      </View>
    </View>
  );
}

/** 明细页首屏同构骨架：总览卡 + 日分组与账单行占位 */
export function LedgerSkeleton(): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel="正在加载账目" style={{ gap: theme.spacing.xl }}>
      <Skeleton height={186} radius={theme.radius.lg} />
      <View style={{ gap: theme.spacing.sm }}>
        <View style={[styles.sectionHead, { paddingHorizontal: 4 }]}>
          <Skeleton width={72} height={12} />
          <Skeleton width={96} height={12} />
        </View>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.lg },
          ]}
        >
          <SkeletonRow />
          <SkeletonRow />
          <SkeletonRow />
        </View>
      </View>
      <View style={{ gap: theme.spacing.sm }}>
        <View style={[styles.sectionHead, { paddingHorizontal: 4 }]}>
          <Skeleton width={64} height={12} />
        </View>
        <View
          style={[
            styles.card,
            { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.lg },
          ]}
        >
          <SkeletonRow />
          <SkeletonRow />
        </View>
      </View>
    </View>
  );
}

/** 资产页首屏同构骨架：净资产卡 + 分组账户列表占位 */
export function AssetsSkeleton(): React.JSX.Element {
  const { theme } = useTheme();
  return (
    <View accessible accessibilityLabel="正在加载资产" style={{ gap: theme.spacing.xl }}>
      <Skeleton height={176} radius={theme.radius.lg} />
      {[0, 1].map((group) => (
        <View key={group} style={{ gap: theme.spacing.sm }}>
          <View style={[styles.sectionHead, { paddingHorizontal: 4 }]}>
            <Skeleton width={80} height={12} />
          </View>
          <View
            style={[
              styles.card,
              { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.lg },
            ]}
          >
            <SkeletonRow height={72} />
            <SkeletonRow height={72} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    overflow: 'hidden',
  },
  card: {
    overflow: 'hidden',
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  rowBody: {
    flex: 1,
    gap: 8,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 8,
  },
});
