/**
 * 快捷记账「常用推荐 / 推荐模板」紧凑列表区：
 * - 有历史高频时展示未被自定义模板覆盖的常用推荐；冷启动无高频时展示推荐模板（最多 2 行）
 * - 支持一秒入账、3 秒圆环撤销与一键「常驻」
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { CountdownRing } from '../../../shared/ui/CountdownRing';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import type { QuickRecordButtonItem } from '../types';
import { QUICK_UNDO_DURATION_MS, type QuickCardUndoState } from './QuickRecordTile';

export interface QuickRecordRecommendationsProps {
  recommendations: readonly QuickRecordButtonItem[];
  undoCards: Readonly<Record<string, QuickCardUndoState>>;
  recordingId: string | null;
  promotingId: string | null;
  onQuickTap: (item: QuickRecordButtonItem) => void;
  onUndoTap: (item: QuickRecordButtonItem, txId: string) => void;
  onPromote: (item: QuickRecordButtonItem) => void;
}

export function QuickRecordRecommendations({
  recommendations,
  undoCards,
  recordingId,
  promotingId,
  onQuickTap,
  onUndoTap,
  onPromote,
}: QuickRecordRecommendationsProps): React.JSX.Element | null {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();

  if (recommendations.length === 0) {
    return null;
  }

  const isStarter = recommendations.every((rec) => rec.source === 'suggested');

  return (
    <View
      style={[
        styles.recSection,
        {
          paddingHorizontal: theme.spacing.lg,
          paddingTop: theme.spacing.sm,
          borderTopColor: theme.colors.border,
          borderTopWidth: theme.borderWidth.hairline,
        },
      ]}
    >
      <Text
        style={{
          color: theme.colors.textMuted,
          fontSize: theme.fontSize.xs,
          fontWeight: theme.fontWeight.semibold,
          marginBottom: 6,
        }}
      >
        {isStarter ? '推荐模板' : '常用推荐'}
      </Text>
      {recommendations.slice(0, 2).map((rec) => {
        const undo = undoCards[rec.id];
        const sign = rec.type === 'expense' ? '-' : '+';
        const formattedAmount = maskSensitiveAmount(
          `${sign}${formatCentsToYuan(rec.amountCents, normalizeCurrencyCode(rec.currency))}`,
          amountsHidden
        );
        return (
          <View
            key={rec.id}
            style={[
              styles.recRow,
              {
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
              },
            ]}
          >
            <GesturePressable
              accessibilityRole="button"
              accessibilityLabel={
                undo ? `撤销 ${rec.name} ${formattedAmount}` : `记一笔 ${rec.name} ${formattedAmount}`
              }
              disabled={Boolean(recordingId)}
              onPress={() => (undo ? onUndoTap(rec, undo.txId) : onQuickTap(rec))}
              style={({ pressed }) => [
                styles.recMain,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              {undo ? (
                <CountdownRing
                  key={undo.txId}
                  size={24}
                  strokeWidth={2}
                  durationMs={QUICK_UNDO_DURATION_MS}
                  activeColor={theme.colors.warningTextOnSubtle}
                  trackColor={theme.colors.border}
                >
                  <AppIcon
                    name="arrow-undo"
                    size={12}
                    color={theme.colors.warningTextOnSubtle}
                  />
                </CountdownRing>
              ) : (
                <AppIcon
                  name={toCategoryLineIcon(rec.categoryIcon)}
                  size={18}
                  color={rec.categoryColor}
                />
              )}
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  color: undo ? theme.colors.textMuted : theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: 8,
                }}
              >
                {undo ? '再点一次撤销' : rec.name}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.tabular,
                  {
                    color: undo ? theme.colors.textMuted : theme.colors.textSecondary,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {formattedAmount}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.textMuted,
                  fontSize: 12,
                  marginLeft: 6,
                  maxWidth: 72,
                }}
              >
                {rec.accountName}
              </Text>
            </GesturePressable>
            <GesturePressable
              accessibilityRole="button"
              accessibilityLabel={`把 ${rec.name} 转为常驻快捷项`}
              disabled={Boolean(recordingId) || promotingId !== null}
              onPress={() => onPromote(rec)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.recPromoteBtn,
                {
                  backgroundColor: theme.colors.actionSubtle,
                  borderRadius: theme.radius.full,
                },
                (pressed || promotingId === rec.id) && {
                  opacity: theme.opacity.pressed,
                },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.actionTextOnSubtle,
                  fontSize: 12,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                常驻
              </Text>
            </GesturePressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  recSection: {
    flexShrink: 0,
    gap: 6,
  },
  recRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    paddingLeft: 12,
    paddingRight: 6,
  },
  recMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
    minWidth: 0,
  },
  recPromoteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginLeft: 8,
    flexShrink: 0,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
