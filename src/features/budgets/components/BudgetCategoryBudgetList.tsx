import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { toCategoryLineIcon } from '../../../shared/ui/brand-icons';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import { useSecurity } from '../../security/security-context';
import type { Category } from '../../categories/types';
import { computeBudgetProgress } from '../rules';

interface BudgetCategoryBudgetListProps {
  roots: readonly Category[];
  childrenByRoot: Readonly<Record<string, Category[]>>;
  categoryBudgetsCents: Readonly<Record<string, number>>;
  subCategoryBudgetsCents: Readonly<Record<string, number>>;
  rootSpentMap: Readonly<Record<string, number>>;
  childSpentMap: Readonly<Record<string, number>>;
  warningPercent: number;
  onEditBudget: (category: Category, kind: 'category' | 'sub') => void;
}

/** 一级分类预算行 + 可展开的二级预算列表，避免主页面堆叠全部分类子树。 */
export function BudgetCategoryBudgetList({
  roots,
  childrenByRoot,
  categoryBudgetsCents,
  subCategoryBudgetsCents,
  rootSpentMap,
  childSpentMap,
  warningPercent,
  onEditBudget,
}: BudgetCategoryBudgetListProps): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());

  const toggleRoot = (rootId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rootId)) next.delete(rootId);
      else next.add(rootId);
      return next;
    });
  };

  const statusColor = (status: 'safe' | 'warning' | 'exceeded') =>
    status === 'exceeded'
      ? theme.colors.expense
      : status === 'warning'
        ? theme.colors.warning
        : theme.colors.action;

  return (
    <>
      {roots.map((cat, idx) => {
        const budgetCents = categoryBudgetsCents[cat.id] ?? 0;
        const spentCents = rootSpentMap[cat.id] ?? 0;
        const progress = computeBudgetProgress({ budgetCents, spentCents, warningPercent });
        const children = childrenByRoot[cat.id] ?? [];
        const isExpanded = expanded.has(cat.id);
        const configuredChildCount = children.filter(
          (child) => (subCategoryBudgetsCents[child.id] ?? 0) > 0
        ).length;

        return (
          <View key={cat.id}>
            <View style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`设置${cat.name}一级预算`}
                onPress={() => onEditBudget(cat, 'category')}
                style={({ pressed }) => [
                  styles.mainArea,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    { backgroundColor: theme.colors.chipInactive, borderRadius: 10 },
                  ]}
                >
                  <AppIcon name={toCategoryLineIcon(cat.icon)} size={17} color={cat.color} />
                </View>
                <View style={styles.flex}>
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: 14,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {cat.name}
                  </Text>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: 12, marginTop: 1 },
                    ]}
                  >
                    已用 {maskSensitiveAmount(formatCentsToYuan(spentCents), amountsHidden)}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`设置${cat.name}预算`}
                hitSlop={8}
                onPress={() => onEditBudget(cat, 'category')}
                style={styles.budgetArea}
              >
                <Text
                  style={[
                    styles.tabular,
                    {
                      color: budgetCents > 0 ? theme.colors.text : theme.colors.placeholder,
                      fontSize: 14,
                      fontWeight:
                        budgetCents > 0
                          ? theme.fontWeight.semibold
                          : theme.fontWeight.regular,
                    },
                  ]}
                >
                  {budgetCents > 0
                    ? maskSensitiveAmount(formatCentsToYuan(budgetCents), amountsHidden)
                    : '未设置'}
                </Text>
              </Pressable>

              {children.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${isExpanded ? '收起' : '展开'}${cat.name}二级分类预算`}
                  accessibilityState={{ expanded: isExpanded }}
                  hitSlop={10}
                  onPress={() => toggleRoot(cat.id)}
                  style={styles.expandBtn}
                >
                  <AppIcon
                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={
                      configuredChildCount > 0
                        ? theme.colors.action
                        : theme.colors.placeholder
                    }
                  />
                </Pressable>
              ) : null}
            </View>

            {progress ? (
              <View style={[styles.progressWrap, { paddingHorizontal: 16 }]}>
                <View
                  style={[styles.track, { backgroundColor: theme.colors.chipInactive }]}
                >
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.min(100, progress.usedPercent)}%`,
                        backgroundColor: statusColor(progress.status),
                      },
                    ]}
                  />
                </View>
              </View>
            ) : null}

            {isExpanded ? (
              <View
                style={[
                  styles.childrenWrap,
                  { backgroundColor: theme.colors.surfaceGrouped, borderRadius: 10, marginHorizontal: 12 },
                ]}
              >
                {children.map((child, childIdx) => {
                  const childBudget = subCategoryBudgetsCents[child.id] ?? 0;
                  const childSpent = childSpentMap[child.id] ?? 0;
                  const childProgress = computeBudgetProgress({
                    budgetCents: childBudget,
                    spentCents: childSpent,
                    warningPercent,
                  });
                  return (
                    <View key={child.id}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`设置${child.name}二级预算`}
                        onPress={() => onEditBudget(child, 'sub')}
                        style={({ pressed }) => [
                          styles.childRow,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <View style={styles.flex}>
                          <Text
                            numberOfLines={1}
                            style={{
                              color: theme.colors.text,
                              fontSize: 14,
                              fontWeight: theme.fontWeight.semibold,
                            }}
                          >
                            {child.name}
                          </Text>
                          <Text
                            style={[
                              styles.tabular,
                              { color: theme.colors.textMuted, fontSize: 12, marginTop: 1 },
                            ]}
                          >
                            已用 {maskSensitiveAmount(formatCentsToYuan(childSpent), amountsHidden)}
                            {childProgress
                              ? ` · ${childProgress.usedPercent}%`
                              : ''}
                          </Text>
                        </View>
                        <View style={styles.childRight}>
                          <Text
                            style={[
                              styles.tabular,
                              {
                                color:
                                  childBudget > 0 ? theme.colors.text : theme.colors.placeholder,
                                fontSize: 14,
                                fontWeight:
                                  childBudget > 0
                                    ? theme.fontWeight.semibold
                                    : theme.fontWeight.regular,
                              },
                            ]}
                          >
                            {childBudget > 0
                              ? maskSensitiveAmount(
                                  formatCentsToYuan(childBudget),
                                  amountsHidden
                                )
                              : '未设置'}
                          </Text>
                          <AppIcon
                            name="chevron-forward"
                            size={14}
                            color={theme.colors.placeholder}
                          />
                        </View>
                      </Pressable>
                      {childIdx < children.length - 1 ? <InsetDivider /> : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
            {idx < roots.length - 1 ? <InsetDivider /> : null}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  mainArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  budgetArea: {
    minHeight: 36,
    justifyContent: 'center',
  },
  expandBtn: {
    minWidth: 30,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressWrap: { paddingBottom: 10 },
  track: {
    height: 5,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 9999,
  },
  childrenWrap: {
    marginBottom: 8,
    overflow: 'hidden',
  },
  childRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  childRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
