/**
 * 约束简报（Workflow B / C）：
 * - 极简零破坏搜索页：顶部搜索栏 + 快捷类型胶囊 + 多维筛选抽屉 + 命中结果按日分组 FlatList 懒加载
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Keyboard, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { useCurrency } from '../src/features/currency';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { useLedgerRowNoteSetting } from '../src/features/settings';
import {
  SearchFilterSheet,
  type SearchFilterValues,
} from '../src/features/transactions/components/SearchFilterSheet';
import {
  SearchHeaderBar,
  type SearchActiveTag,
} from '../src/features/transactions/components/SearchHeaderBar';
import { TransactionRow } from '../src/features/transactions/components/TransactionRow';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import {
  countActiveAdvancedFilters,
  DEFAULT_SEARCH_PAGE_SIZE,
  findMatchedNoteSnippet,
  hasAnySearchCondition,
} from '../src/features/transactions/search-rules';
import { searchTransactions } from '../src/features/transactions/service';
import type {
  TransactionListItem,
  TransactionSearchFilter,
  TransactionType,
} from '../src/features/transactions/types';
import { formatDaySectionTitle, getTodayIsoDate, isValidIsoDate } from '../src/shared/date/date';
import { hapticLight } from '../src/shared/haptics/haptics';
import { formatCentsToYuan, parseYuanToCents } from '../src/shared/money/money';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

type SearchFlatRow =
  | { kind: 'header'; key: string; occurredOn: string }
  | { kind: 'item'; key: string; item: TransactionListItem; isFirstInDay: boolean; isLastInDay: boolean };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseTypeParam(raw: string | undefined): TransactionType | 'all' {
  if (
    raw === 'expense' ||
    raw === 'income' ||
    raw === 'transfer' ||
    raw === 'refund' ||
    raw === 'repayment' ||
    raw === 'adjustment'
  ) {
    return raw;
  }
  return 'all';
}

export default function SearchTransactionsScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision } = useDatabase();
  const { baseCurrency } = useCurrency();

  const params = useLocalSearchParams<{
    keyword?: string | string[];
    type?: string | string[];
    categoryId?: string | string[];
    accountId?: string | string[];
    startDate?: string | string[];
    endDate?: string | string[];
    title?: string | string[];
  }>();

  const initialKeyword = firstParam(params.keyword) ?? '';
  const initialType = parseTypeParam(firstParam(params.type));
  const initialCategoryId = firstParam(params.categoryId) ?? null;
  const initialAccountId = firstParam(params.accountId) ?? null;
  const rawStart = firstParam(params.startDate);
  const rawEnd = firstParam(params.endDate);
  const initialStartDate = rawStart && isValidIsoDate(rawStart) ? rawStart : null;
  const initialEndDate = rawEnd && isValidIsoDate(rawEnd) ? rawEnd : null;
  const customTitle = firstParam(params.title);

  const [keyword, setKeyword] = useState(initialKeyword);
  const [debouncedKeyword, setDebouncedKeyword] = useState(initialKeyword);
  const [selectedType, setSelectedType] = useState<TransactionType | 'all'>(initialType);
  const [categoryId, setCategoryId] = useState<string | null>(initialCategoryId);
  const [accountId, setAccountId] = useState<string | null>(initialAccountId);
  const [startDate, setStartDate] = useState<string | null>(initialStartDate);
  const [endDate, setEndDate] = useState<string | null>(initialEndDate);
  const [minYuanText, setMinYuanText] = useState('');
  const [maxYuanText, setMaxYuanText] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  const [items, setItems] = useState<TransactionListItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalOriginalExpenseCents, setTotalOriginalExpenseCents] = useState(0);
  const [totalExpenseCents, setTotalExpenseCents] = useState(0);
  const [totalIncomeCents, setTotalIncomeCents] = useState(0);
  const [totalRefundCents, setTotalRefundCents] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const requestSeqRef = useRef(0);
  const initialLoadingRef = useRef(true);
  const hasMoreRef = useRef(false);
  const loadedCountRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const { amountsHidden } = useSecurity();
  const showRowNote = useLedgerRowNoteSetting(db, revision);
  const interactions = useTransactionListInteractions();

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(keyword);
    }, 160);
    return () => clearTimeout(timer);
  }, [keyword]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [accs, cats] = await Promise.all([
        listAccounts(db, { includeArchived: true }),
        listCategories(db, { includeArchived: true }),
      ]);
      if (active) {
        setAccounts(accs);
        setCategories(cats);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, revision]);

  const activeFilter = useMemo<TransactionSearchFilter>(() => {
    const minCents = minYuanText.trim()
      ? parseYuanToCents(minYuanText.trim(), baseCurrency)
      : null;
    const maxCents = maxYuanText.trim()
      ? parseYuanToCents(maxYuanText.trim(), baseCurrency)
      : null;
    return {
      keyword: debouncedKeyword,
      types: selectedType === 'all' ? undefined : [selectedType],
      categoryId,
      accountId,
      startDate,
      endDate,
      minAmountCents: minCents,
      maxAmountCents: maxCents,
      limit: DEFAULT_SEARCH_PAGE_SIZE,
    };
  }, [
    debouncedKeyword,
    selectedType,
    categoryId,
    accountId,
    startDate,
    endDate,
    minYuanText,
    maxYuanText,
    baseCurrency,
  ]);

  const advancedFilterCount = useMemo(
    () => countActiveAdvancedFilters(activeFilter),
    [activeFilter],
  );
  const anyConditionActive = useMemo(() => hasAnySearchCondition(activeFilter), [activeFilter]);

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    initialLoadingRef.current = true;
    hasMoreRef.current = false;
    loadedCountRef.current = 0;
    loadingMoreRef.current = false;

    void (async () => {
      try {
        const page = await searchTransactions(db, { ...activeFilter, offset: 0 });
        if (requestSeqRef.current !== seq) return;
        loadedCountRef.current = page.items.length;
        hasMoreRef.current = page.hasMore;
        setItems(page.items);
        setTotalCount(page.totalCount);
        setTotalOriginalExpenseCents(page.totalOriginalExpenseCents);
        setTotalExpenseCents(page.totalExpenseCents);
        setTotalIncomeCents(page.totalIncomeCents);
        setTotalRefundCents(page.totalRefundCents);
        setHasMore(page.hasMore);
        setLoadingMore(false);
      } finally {
        if (requestSeqRef.current === seq) {
          initialLoadingRef.current = false;
          setLoading(false);
        }
      }
    })();

    return () => {
      requestSeqRef.current += 1;
    };
  }, [db, activeFilter, revision]);

  const handleLoadMore = useCallback(() => {
    if (initialLoadingRef.current || loading || !hasMoreRef.current || loadingMoreRef.current) {
      return;
    }
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const seq = requestSeqRef.current;
    const nextOffset = loadedCountRef.current;

    void (async () => {
      try {
        const page = await searchTransactions(db, { ...activeFilter, offset: nextOffset });
        if (requestSeqRef.current !== seq) return;
        setItems((prev) => {
          const seen = new Set(prev.map((row) => row.id));
          const merged = [...prev];
          for (const row of page.items) {
            if (!seen.has(row.id)) merged.push(row);
          }
          loadedCountRef.current = merged.length;
          return merged;
        });
        setTotalCount(page.totalCount);
        hasMoreRef.current = page.hasMore;
        setHasMore(page.hasMore);
      } finally {
        if (requestSeqRef.current === seq) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      }
    })();
  }, [activeFilter, db, loading]);

  const handleApplyFilters = (next: SearchFilterValues) => {
    setAccountId(next.accountId);
    setCategoryId(next.categoryId);
    setStartDate(next.startDate);
    setEndDate(next.endDate);
    setMinYuanText(next.minYuanText);
    setMaxYuanText(next.maxYuanText);
  };

  const handleResetAll = () => {
    hapticLight();
    setKeyword('');
    setDebouncedKeyword('');
    setSelectedType('all');
    setCategoryId(null);
    setAccountId(null);
    setStartDate(null);
    setEndDate(null);
    setMinYuanText('');
    setMaxYuanText('');
  };

  const flatRows = useMemo<SearchFlatRow[]>(() => {
    const rows: SearchFlatRow[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]!;
      const prevDate = i > 0 ? items[i - 1]!.occurredOn : null;
      const nextDate = i < items.length - 1 ? items[i + 1]!.occurredOn : null;
      const isFirstInDay = item.occurredOn !== prevDate;
      const isLastInDay = item.occurredOn !== nextDate;

      if (isFirstInDay) {
        rows.push({ kind: 'header', key: `day_${item.occurredOn}`, occurredOn: item.occurredOn });
      }
      rows.push({ kind: 'item', key: item.id, item, isFirstInDay, isLastInDay });
    }
    return rows;
  }, [items]);

  const todayIso = getTodayIsoDate();
  const rootCategories = useMemo(() => categories.filter((c) => c.parentId === null), [categories]);
  const selectedAccountName = useMemo(
    () => accounts.find((a) => a.id === accountId)?.name ?? null,
    [accounts, accountId],
  );
  const selectedCategoryName = useMemo(
    () => categories.find((c) => c.id === categoryId)?.name ?? null,
    [categories, categoryId],
  );

  const activeTags = useMemo<SearchActiveTag[]>(() => {
    const tags: SearchActiveTag[] = [];
    if (selectedAccountName) {
      tags.push({
        key: 'acc',
        label: `账户: ${selectedAccountName}`,
        onRemove: () => setAccountId(null),
      });
    }
    if (selectedCategoryName) {
      tags.push({
        key: 'cat',
        label: `分类: ${selectedCategoryName}`,
        onRemove: () => setCategoryId(null),
      });
    }
    if (startDate || endDate) {
      tags.push({
        key: 'date',
        label: `${startDate ?? '不限'} ~ ${endDate ?? '至今'}`,
        onRemove: () => {
          setStartDate(null);
          setEndDate(null);
        },
      });
    }
    if (minYuanText.trim() || maxYuanText.trim()) {
      tags.push({
        key: 'amt',
        label: `金额(${baseCurrency}): ${minYuanText.trim() || '0'} ~ ${maxYuanText.trim() || '不限'}`,
        onRemove: () => {
          setMinYuanText('');
          setMaxYuanText('');
        },
      });
    }
    return tags;
  }, [
    selectedAccountName,
    selectedCategoryName,
    startDate,
    endDate,
    minYuanText,
    maxYuanText,
    baseCurrency,
  ]);

  return (
    <SafeScreen
      edges={['top', 'left', 'right']}
      topBackgroundColor={theme.colors.surfaceRaised}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen options={{ headerShown: false }} />

      <SearchHeaderBar
        keyword={keyword}
        selectedType={selectedType}
        customTitle={customTitle}
        autoFocus={!customTitle && !anyConditionActive}
        advancedFilterCount={advancedFilterCount}
        activeTags={activeTags}
        onBack={() => router.back()}
        onChangeKeyword={setKeyword}
        onOpenFilter={() => {
          Keyboard.dismiss();
          hapticLight();
          setFilterSheetOpen(true);
        }}
        onChangeType={setSelectedType}
        onResetAll={handleResetAll}
      />

      {!loading && totalCount > 0 ? (
        <View style={[styles.summaryBar, { backgroundColor: theme.colors.surfaceGrouped }]}>
          <View style={styles.summaryRow}>
            <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
              共 {totalCount} 笔
            </Text>
            {totalRefundCents > 0 ? (
              <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
                退款到账 {maskSensitiveAmount(formatCentsToYuan(totalRefundCents), amountsHidden)}
              </Text>
            ) : null}
          </View>
          <View style={styles.summaryRight}>
            {totalOriginalExpenseCents > 0 ? (
              <Text style={[styles.tabular, { color: theme.colors.textSecondary, fontSize: 12 }]}>
                支出 {maskSensitiveAmount(formatCentsToYuan(totalExpenseCents), amountsHidden)}
              </Text>
            ) : null}
            {totalOriginalExpenseCents !== totalExpenseCents ? (
              <Text style={[styles.tabular, { color: theme.colors.textMuted, fontSize: 12 }]}>
                原额 {maskSensitiveAmount(formatCentsToYuan(totalOriginalExpenseCents), amountsHidden)}
              </Text>
            ) : null}
            {totalIncomeCents > 0 ? (
              <Text style={[styles.tabular, { color: theme.colors.textSecondary, fontSize: 12 }]}>
                收入 {maskSensitiveAmount(formatCentsToYuan(totalIncomeCents), amountsHidden)}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      ) : flatRows.length === 0 ? (
        <View style={[styles.center, { paddingHorizontal: 24 }]}>
          <EmptyState
            icon="search-outline"
            title={anyConditionActive ? '未找到匹配账单' : '暂无账单记录'}
            actionLabel={anyConditionActive ? '清空筛选' : undefined}
            onAction={anyConditionActive ? handleResetAll : undefined}
          />
        </View>
      ) : (
        <FlatList
          data={flatRows}
          keyExtractor={(row) => row.key}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={interactions.closeAllSwipes}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.15}
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 4,
            paddingBottom: Math.max(insets.bottom, 16) + 20,
          }}
          renderItem={({ item: row }) => {
            if (row.kind === 'header') {
              return (
                <Text style={[styles.dayHeader, { color: theme.colors.textMuted }]}>
                  {formatDaySectionTitle(row.occurredOn, todayIso, { showYear: true })}
                </Text>
              );
            }
            const noteSnippet = findMatchedNoteSnippet(row.item.note, debouncedKeyword);
            return (
              <View
                style={[
                  styles.itemShell,
                  {
                    backgroundColor: theme.colors.surfaceRaised,
                    borderTopLeftRadius: row.isFirstInDay ? 16 : 0,
                    borderTopRightRadius: row.isFirstInDay ? 16 : 0,
                    borderBottomLeftRadius: row.isLastInDay ? 16 : 0,
                    borderBottomRightRadius: row.isLastInDay ? 16 : 0,
                  },
                ]}
              >
                <TransactionRow
                  item={row.item}
                  onPress={interactions.handleInspect}
                  onEdit={interactions.handleEdit}
                  onCopy={interactions.handleCopy}
                  onRefund={interactions.handleRefund}
                  onDelete={interactions.handleDelete}
                  isSwipeOpen={interactions.openSwipeId === row.item.id}
                  onSwipeOpen={interactions.handleSwipeOpen}
                  onSwipeClose={interactions.handleSwipeClose}
                  pressMenuControls={interactions.pressMenuControls}
                  showDivider={!row.isLastInDay || Boolean(noteSnippet)}
                  showNote={showRowNote}
                />
                {noteSnippet ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.noteMatch,
                      {
                        color: theme.colors.textMuted,
                        paddingHorizontal: 16,
                        paddingBottom: 6,
                      },
                    ]}
                  >
                    备注命中：{noteSnippet}
                  </Text>
                ) : null}
              </View>
            );
          }}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={theme.colors.action} />
              </View>
            ) : !hasMore && items.length >= DEFAULT_SEARCH_PAGE_SIZE ? (
              <Text style={[styles.footerEnd, { color: theme.colors.placeholder }]}>
                已显示全部 {totalCount} 笔匹配结果
              </Text>
            ) : undefined
          }
        />
      )}

      <SearchFilterSheet
        visible={filterSheetOpen}
        values={{ accountId, categoryId, startDate, endDate, minYuanText, maxYuanText }}
        accounts={accounts}
        rootCategories={rootCategories}
        onClose={() => setFilterSheetOpen(false)}
        onApply={handleApplyFilters}
      />

      {interactions.overlays}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  summaryBar: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 4,
    gap: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryRight: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  noteMatch: { fontSize: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dayHeader: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
    marginTop: 14,
    marginBottom: 6,
  },
  itemShell: { overflow: 'hidden' },
  footerLoader: { paddingVertical: 16, alignItems: 'center' },
  footerEnd: { textAlign: 'center', fontSize: 12, paddingVertical: 16 },
  tabular: { fontVariant: ['tabular-nums'] },
});
