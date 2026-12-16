import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { AnalyticsKind, CategoryBreakdownItem } from '../types';
import { analyticsStyles as styles } from './AnalyticsStyles';

interface AnalyticsCategoryRankCardProps {
  kind: AnalyticsKind;
  periodTitle: string;
  emptyCategoryTitle: string;
  categoryList: readonly CategoryBreakdownItem[];
  expandedCategoryIds: Readonly<Record<string, boolean>>;
  amountsHidden: boolean;
  onToggleCategoryExpand: (categoryId: string) => void;
  onDrillDownCategory: (categoryId: string, title: string) => void;
}

/**
 * 分类占比排行卡片（支持一级分类原地展开二级子分类拆解，以及一键下钻原始明细）。
 */
export function AnalyticsCategoryRankCard({
  kind,
  periodTitle,
  emptyCategoryTitle,
  categoryList,
  expandedCategoryIds,
  amountsHidden,
  onToggleCategoryExpand,
  onDrillDownCategory,
}: AnalyticsCategoryRankCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const money = (cents: number): string =>
    maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);
  const barFillColor = kind === 'expense' ? theme.colors.expense : theme.colors.income;
  const badgeBg = kind === 'expense' ? theme.colors.expenseSubtle : theme.colors.incomeSubtle;
  const badgeFg =
    kind === 'expense' ? theme.colors.expenseTextOnSubtle : theme.colors.incomeTextOnSubtle;

  return (
    <View style={{ marginTop: theme.spacing.lg }}>
      <View style={[styles.sectionHeader, { marginBottom: 8 }]}>
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          分类排行
        </Text>
        {categoryList.length > 0 ? (
          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            点按展开二级或查明细
          </Text>
        ) : null}
      </View>

      {categoryList.length === 0 ? (
        <EmptyState icon="pie-chart-outline" title={emptyCategoryTitle} />
      ) : (
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surfaceRaised,
              borderRadius: 16,
              paddingHorizontal: theme.spacing.lg,
              paddingVertical: theme.spacing.xs,
            },
          ]}
        >
          {categoryList.map((item, idx) => {
            const hasChildren = item.children.length > 0;
            const expanded = Boolean(expandedCategoryIds[item.categoryId]);

            return (
              <View
                key={item.categoryId}
                style={{
                  borderBottomColor: theme.colors.divider,
                  borderBottomWidth: idx < categoryList.length - 1 ? StyleSheet.hairlineWidth : 0,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}，${money(item.totalCents)}，占比 ${item.percentage.toFixed(1)}%`}
                  onPress={() => {
                    if (hasChildren) {
                      onToggleCategoryExpand(item.categoryId);
                    } else {
                      onDrillDownCategory(item.categoryId, `${periodTitle} · ${item.name}`);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.rankRow,
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <View
                    style={[
                      styles.catBadge,
                      {
                        backgroundColor: badgeBg,
                        borderRadius: 10,
                      },
                    ]}
                  >
                    <AppIcon name={item.icon} size={18} color={badgeFg} />
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={styles.rankTop}>
                      <View style={styles.rankTitleGroup}>
                        <Text
                          numberOfLines={1}
                          style={{
                            flexShrink: 1,
                            color: theme.colors.text,
                            fontSize: theme.fontSize.sm,
                            fontWeight: theme.fontWeight.semibold,
                          }}
                        >
                          {item.name}
                        </Text>
                        <Text
                          style={{
                            color: theme.colors.textMuted,
                            fontSize: theme.fontSize.xs,
                            marginLeft: theme.spacing.xs,
                          }}
                        >
                          {item.count} 笔
                        </Text>
                      </View>

                      <View style={styles.rankValueGroup}>
                        <Text
                          style={[
                            styles.tabular,
                            {
                              color: theme.colors.text,
                              fontSize: theme.fontSize.sm,
                              fontWeight: theme.fontWeight.semibold,
                            },
                          ]}
                        >
                          {money(item.totalCents)}
                        </Text>
                        <Text
                          style={[
                            styles.tabular,
                            {
                              color: theme.colors.textMuted,
                              fontSize: theme.fontSize.xs,
                              marginLeft: theme.spacing.sm,
                              minWidth: 42,
                              textAlign: 'right',
                            },
                          ]}
                        >
                          {item.percentage.toFixed(1)}%
                        </Text>
                        <View style={{ marginLeft: 4 }}>
                          <AppIcon
                            name={
                              hasChildren
                                ? expanded
                                  ? 'chevron-up'
                                  : 'chevron-down'
                                : 'chevron-forward'
                            }
                            size={14}
                            color={theme.colors.textMuted}
                          />
                        </View>
                      </View>
                    </View>

                    <View
                      style={[
                        styles.progressTrack,
                        {
                          backgroundColor: theme.colors.surfaceGrouped,
                          borderRadius: theme.radius.full,
                          marginTop: theme.spacing.sm,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            width: `${Math.max(2, Math.min(100, item.percentage))}%`,
                            backgroundColor: barFillColor,
                            borderRadius: theme.radius.full,
                          },
                        ]}
                      />
                    </View>
                  </View>
                </Pressable>

                {/* 展开的二级子分类拆解 + 查看全大类明细入口 */}
                {hasChildren && expanded ? (
                  <View
                    style={[
                      styles.subListWrap,
                      {
                        backgroundColor: theme.colors.surfaceGrouped,
                        borderRadius: 10,
                        marginBottom: 12,
                      },
                    ]}
                  >
                    {item.children.map((sub, subIdx) => (
                      <Pressable
                        key={`${item.categoryId}:${sub.categoryId}:${sub.isDirectParent ? 'direct' : 'child'}`}
                        accessibilityRole="button"
                        accessibilityLabel={`查看 ${sub.name} 明细`}
                        onPress={() =>
                          onDrillDownCategory(
                            sub.categoryId,
                            sub.isDirectParent
                              ? `${periodTitle} · ${item.name}`
                              : `${periodTitle} · ${sub.name}`
                          )
                        }
                        style={({ pressed }) => [
                          styles.subCatRow,
                          subIdx < item.children.length - 1 && {
                            borderBottomWidth: StyleSheet.hairlineWidth,
                            borderBottomColor: theme.colors.divider,
                          },
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <View style={[styles.rankTitleGroup, { gap: 6 }]}>
                          <AppIcon name={sub.icon} size={14} color={theme.colors.textMuted} />
                          <Text
                            numberOfLines={1}
                            style={{
                              flexShrink: 1,
                              color: theme.colors.textSecondary,
                              fontSize: theme.fontSize.xs,
                              fontWeight: theme.fontWeight.regular,
                            }}
                          >
                            {sub.name}
                          </Text>
                          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
                            {sub.count} 笔
                          </Text>
                        </View>
                        <View style={styles.rankValueGroup}>
                          <Text
                            style={[
                              styles.tabular,
                              {
                                color: theme.colors.text,
                                fontSize: theme.fontSize.xs,
                                fontWeight: theme.fontWeight.semibold,
                              },
                            ]}
                          >
                            {money(sub.totalCents)}
                          </Text>
                          <Text
                            style={[
                              styles.tabular,
                              {
                                color: theme.colors.textMuted,
                                fontSize: 12,
                                marginLeft: 8,
                                minWidth: 38,
                                textAlign: 'right',
                              },
                            ]}
                          >
                            {sub.percentage.toFixed(1)}%
                          </Text>
                          <View style={{ marginLeft: 3 }}>
                            <AppIcon
                              name="chevron-forward"
                              size={12}
                              color={theme.colors.textMuted}
                            />
                          </View>
                        </View>
                      </Pressable>
                    ))}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        onDrillDownCategory(item.categoryId, `${periodTitle} · ${item.name}`)
                      }
                      style={({ pressed }) => [
                        styles.viewAllSubBtn,
                        {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: theme.colors.divider,
                        },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <Text
                        style={{
                          color: theme.colors.action,
                          fontSize: 12,
                          fontWeight: theme.fontWeight.semibold,
                        }}
                      >
                        查看「{item.name}」全部明细
                      </Text>
                      <AppIcon name="chevron-forward" size={13} color={theme.colors.action} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
