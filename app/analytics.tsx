/**
 * 约束简报（Workflow B / C）：
 * - 信息层级：主（顶部「按月 / 按年 / 全部」范围切换 + 周期核心指标卡含环比/同比增幅与节奏洞察）、次（「支出 / 收入」统一维度切换 + 按月全月单日交互柱图与当日拆解 / 按年与全部可下钻趋势柱图 + 可展开二级分类排行 + 大额单笔 Top 5）、弱（可下钻账户分布）
 * - 交互意图：
 *   1. 按月模式：全月 1..末日单日柱图一屏览尽消费峰谷并叠绘日均参考线，点按任意柱查看当日支出/收入/结余与笔数，并支持一键下钻 `/search` 查看当日原始明细；点按顶部峰值提示直跳峰值日；
 *   2. 按年/全部模式：点趋势柱逐级下钻月份/年份；
 *   3. 点击含二级子类的分类行原地展开二级占比拆分，点击任意分类/二级/账户行下钻 `/search`；点击大额排行条目弹出下半屏 `TransactionDetailSheet`。
 * - 视觉规范：柔和浅灰画布（`surfaceGrouped`）+ 纯白无外描边 14px 卡片（`surfaceRaised`）+ 缩进细分割线（`divider`），数字强制 `tabular-nums`，全量接入隐私金额脱敏。
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { AnalyticsCategoryRankCard } from '../src/features/analytics/components/AnalyticsCategoryRankCard';
import { AnalyticsSummaryCard } from '../src/features/analytics/components/AnalyticsSummaryCard';
import { AnalyticsTopAndAccountCards } from '../src/features/analytics/components/AnalyticsTopAndAccountCards';
import { AnalyticsTrendSection } from '../src/features/analytics/components/AnalyticsTrendSection';
import { pickDefaultSelectedDayKey } from '../src/features/analytics/rules';
import { getScopedAnalytics } from '../src/features/analytics/service';
import type {
  AnalyticsKind,
  AnalyticsScope,
  ScopedAnalyticsReport,
} from '../src/features/analytics/types';
import { useSecurity } from '../src/features/security/security-context';
import { PeriodPickerSheet } from '../src/features/transactions/components/PeriodPickerSheet';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import {
  formatMonthTitle,
  getCurrentMonthKey,
  getCurrentYear,
  getMonthDateRange,
  getTodayIsoDate,
  getYearDateRange,
  isValidMonthKey,
  shiftMonthKey,
} from '../src/shared/date/date';
import { hapticLight } from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SlidingSegmentedControl } from '../src/shared/ui/SlidingSegmentedControl';
import { useTheme } from '../src/theme/theme-context';

const SCOPE_OPTIONS: readonly { value: AnalyticsScope; label: string }[] = [
  { value: 'month', label: '按月' },
  { value: 'year', label: '按年' },
  { value: 'all', label: '全部' },
];

const KIND_OPTIONS: readonly { value: AnalyticsKind; label: string }[] = [
  { value: 'expense', label: '支出分析' },
  { value: 'income', label: '收入分析' },
];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AnalyticsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const { amountsHidden } = useSecurity();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, revision } = useDatabase();
  const interactions = useTransactionListInteractions();

  const params = useLocalSearchParams<{
    scope?: string | string[];
    month?: string | string[];
    year?: string | string[];
  }>();
  const initialScopeParam = firstParam(params.scope);
  const initialMonth = firstParam(params.month);
  const initialYearParam = Number(firstParam(params.year));

  const [scope, setScope] = useState<AnalyticsScope>(() =>
    initialScopeParam === 'year' || initialScopeParam === 'all' ? initialScopeParam : 'month'
  );
  const [monthKey, setMonthKey] = useState<string>(() =>
    initialMonth && isValidMonthKey(initialMonth) ? initialMonth : getCurrentMonthKey()
  );
  const [year, setYear] = useState<number>(() =>
    Number.isInteger(initialYearParam) && initialYearParam >= 1970 && initialYearParam <= 2100
      ? initialYearParam
      : initialMonth && isValidMonthKey(initialMonth)
        ? Number(initialMonth.slice(0, 4))
        : getCurrentYear()
  );
  const [kind, setKind] = useState<AnalyticsKind>('expense');
  const [periodPickerOpen, setPeriodPickerOpen] = useState(false);
  const [report, setReport] = useState<ScopedAnalyticsReport | null>(null);
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Record<string, boolean>>({});
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await getScopedAnalytics(db, { scope, monthKey, year });
      if (active) {
        setReport(data);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, scope, monthKey, year, revision]);

  const todayIso = getTodayIsoDate();

  // 切月或切支出/收入维度时重置默认高亮日
  const defaultDayKey = useMemo(() => {
    if (!report || report.trendGranularity !== 'day') {
      return null;
    }
    return pickDefaultSelectedDayKey(report.trendPoints, kind, todayIso);
  }, [kind, report, todayIso]);

  const effectiveSelectedDayKey = useMemo(() => {
    if (!report || report.trendGranularity !== 'day') {
      return null;
    }
    if (selectedDayKey && report.trendPoints.some((pt) => pt.key === selectedDayKey)) {
      return selectedDayKey;
    }
    return defaultDayKey;
  }, [defaultDayKey, report, selectedDayKey]);

  const selectedDayPoint = useMemo(() => {
    if (!report || report.trendGranularity !== 'day' || !effectiveSelectedDayKey) {
      return null;
    }
    return report.trendPoints.find((pt) => pt.key === effectiveSelectedDayKey) ?? null;
  }, [effectiveSelectedDayKey, report]);

  const activeDateRange = useMemo(() => {
    if (scope === 'month') {
      return getMonthDateRange(monthKey);
    }
    if (scope === 'year') {
      return getYearDateRange(year);
    }
    return null;
  }, [scope, monthKey, year]);

  const handleSwitchScope = (nextScope: AnalyticsScope) => {
    if (nextScope === scope) {
      return;
    }
    if (nextScope === 'year' && scope === 'month') {
      setYear(Number(monthKey.slice(0, 4)));
    } else if (nextScope === 'month' && scope === 'year') {
      setMonthKey(`${year}-${monthKey.slice(5, 7)}`);
    }
    setExpandedCategoryIds({});
    setSelectedDayKey(null);
    setScope(nextScope);
  };

  const handleSwitchKind = (nextKind: AnalyticsKind) => {
    if (nextKind === kind) {
      return;
    }
    setExpandedCategoryIds({});
    setSelectedDayKey(null);
    setKind(nextKind);
  };

  const handleShiftPeriod = (delta: -1 | 1) => {
    setSelectedDayKey(null);
    if (scope === 'month') {
      setMonthKey((prev) => shiftMonthKey(prev, delta));
    } else {
      setYear((prev) => prev + delta);
    }
  };

  const drillDownToSearch = (target: {
    categoryId?: string;
    accountId?: string;
    startDate?: string;
    endDate?: string;
    includeAllTypes?: boolean;
    title: string;
  }) => {
    hapticLight();
    const startDate = target.startDate ?? activeDateRange?.start;
    const endDate = target.endDate ?? activeDateRange?.end;
    router.push({
      pathname: '/search',
      params: {
        ...(target.includeAllTypes ? {} : { type: kind }),
        ...(target.categoryId ? { categoryId: target.categoryId } : {}),
        ...(target.accountId ? { accountId: target.accountId } : {}),
        ...(startDate && endDate ? { startDate, endDate } : {}),
        title: target.title,
      },
    });
  };

  const toggleCategoryExpand = (categoryId: string) => {
    hapticLight();
    setExpandedCategoryIds((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  };

  const categoryList = report
    ? kind === 'expense'
      ? report.expenseByCategory
      : report.incomeByCategory
    : [];
  const accountList = report
    ? kind === 'expense'
      ? report.expenseByAccount
      : report.incomeByAccount
    : [];
  const topList = report ? (kind === 'expense' ? report.topExpenses : report.topIncomes) : [];

  const isDailyTrend = report?.trendGranularity === 'day';
  const periodTitle =
    scope === 'month' ? formatMonthTitle(monthKey) : scope === 'year' ? `${year}年` : '全部时间';

  const emptyCategoryTitle =
    scope === 'month'
      ? kind === 'expense'
        ? '本月暂无支出'
        : '本月暂无收入'
      : scope === 'year'
        ? kind === 'expense'
          ? `${year}年暂无支出`
          : `${year}年暂无收入`
        : kind === 'expense'
          ? '暂无支出记录'
          : '暂无收入记录';

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen options={{ title: '账务分析' }} />

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          contentContainerLayoutStyle(contentLayout),
          {
            padding: theme.spacing.lg,
            paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.xl,
          },
        ]}
      >
        {/* 周期范围切换：按月 / 按年 / 全部 */}
        <SlidingSegmentedControl
          options={SCOPE_OPTIONS}
          value={scope}
          onChange={handleSwitchScope}
          fullWidth
          height={42}
          shape="rounded"
          trackTone="surfaceRaised"
          textSize="sm"
          style={{ marginBottom: theme.spacing.md }}
        />

        <AnalyticsSummaryCard
          scope={scope}
          periodTitle={periodTitle}
          report={report}
          amountsHidden={amountsHidden}
          isDailyTrend={isDailyTrend}
          onShiftPeriod={handleShiftPeriod}
          onOpenPeriodPicker={() => setPeriodPickerOpen(true)}
          onJumpToPeakDay={(occurredOn) => {
            setKind('expense');
            setSelectedDayKey(occurredOn);
          }}
        />

        {/* 支出 / 收入统一分析维度切换：同步驱动单日分析、分类排行、大额排行与账户分布 */}
        <SlidingSegmentedControl
          options={KIND_OPTIONS}
          value={kind}
          onChange={handleSwitchKind}
          fullWidth
          height={42}
          shape="rounded"
          trackTone="surfaceRaised"
          textSize="sm"
          style={{ marginTop: theme.spacing.lg }}
        />

        <AnalyticsTrendSection
          scope={scope}
          kind={kind}
          report={report}
          amountsHidden={amountsHidden}
          todayIso={todayIso}
          effectiveSelectedDayKey={effectiveSelectedDayKey}
          selectedDayPoint={selectedDayPoint}
          onSelectDay={setSelectedDayKey}
          onDrillDownDay={(dayKey) =>
            drillDownToSearch({
              startDate: dayKey,
              endDate: dayKey,
              includeAllTypes: true,
              title: `${dayKey} 明细`,
            })
          }
          onDrillDownTrendPoint={(pointKey) => {
            if (scope === 'year') {
              setMonthKey(pointKey);
              setSelectedDayKey(null);
              setScope('month');
            } else {
              const targetYear = Number(pointKey);
              if (Number.isInteger(targetYear)) {
                setYear(targetYear);
                setScope('year');
              }
            }
          }}
        />

        <AnalyticsCategoryRankCard
          kind={kind}
          periodTitle={periodTitle}
          emptyCategoryTitle={emptyCategoryTitle}
          categoryList={categoryList}
          expandedCategoryIds={expandedCategoryIds}
          amountsHidden={amountsHidden}
          onToggleCategoryExpand={toggleCategoryExpand}
          onDrillDownCategory={(categoryId, title) =>
            drillDownToSearch({ categoryId, title })
          }
        />

        <AnalyticsTopAndAccountCards
          kind={kind}
          periodTitle={periodTitle}
          topList={topList}
          accountList={accountList}
          amountsHidden={amountsHidden}
          onInspectTransaction={interactions.handleInspect}
          onDrillDownAccount={(accountId, title) => drillDownToSearch({ accountId, title })}
        />
      </ScrollView>

      {scope !== 'all' ? (
        <PeriodPickerSheet
          visible={periodPickerOpen}
          mode={scope}
          selectedMonthKey={monthKey}
          selectedYear={year}
          onSelectMonth={(nextMonth) => {
            setSelectedDayKey(null);
            setMonthKey(nextMonth);
            setYear(Number(nextMonth.slice(0, 4)));
          }}
          onSelectYear={(nextYear) => {
            setYear(nextYear);
          }}
          onClose={() => setPeriodPickerOpen(false)}
        />
      ) : null}

      {interactions.overlays}
    </SafeScreen>
  );
}
