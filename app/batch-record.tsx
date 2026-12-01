/**
 * 约束简报（Workflow B / C）：
 * - 快捷批量记账页：面向「旅行补记 / 一日多笔 / 同分类连续多笔」场景，由快捷记账面板顶栏图标进入
 * - 批量优先：新增行默认继承上一行类型/分类/账户（只改金额）；行尾与键盘「复制」一键插入完整副本；
 *   模板与常用推荐一键追加行；底部实时合计，单一 SQLite 事务原子批量入账
 * - 类型与分类融合：点按分类弹出与记一笔同款层级选择浮窗（支出/收入分段 + 一级→二级钻取），选分类即定收支
 * - 金额输入复用记一笔内置 4×4 计算键盘形态（不弹系统键盘），「下一笔」落行并继承新增；备注可选弹系统键盘
 * - 纯规则（继承/复制/合计/入账装配）收口于 src/features/transactions/batch-rules.ts
 */
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { listAccounts } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import {
  ACCOUNT_USAGE_WINDOW_DAYS,
  orderAccountsForRecording,
} from '../src/features/accounts/account-order-rules';
import { countAccountUsage } from '../src/features/accounts/usage-query';
import { CategoryHierarchyPicker } from '../src/features/categories/components/CategoryHierarchyPicker';
import { buildCategoryTree } from '../src/features/categories/rules';
import { listCategories } from '../src/features/categories/service';
import type { Category } from '../src/features/categories/types';
import { listQuickRecordButtons } from '../src/features/quick-record/service';
import type { QuickRecordButtonItem } from '../src/features/quick-record/types';
import {
  applyAmountKey,
  evaluateAmountExpression,
  hasPendingOperation,
  type AmountKey,
} from '../src/features/transactions/amount-expression';
import {
  batchRowCents,
  buildBatchInputs,
  copyBatchRow,
  createInheritedRow,
  insertRowAfter,
  resolveBatchCategoryLabel,
  settleRowAmountExpr,
  summarizeBatchRows,
  type BatchDraftRow,
} from '../src/features/transactions/batch-rules';
import { AccountPickerSheet } from '../src/features/transactions/components/AccountPickerSheet';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import {
  EMPTY_CATEGORY_ACCOUNT_MEMORY,
  isAccountSelectableForTxType,
  MAX_TRANSACTION_NOTE_LENGTH,
  resolveRememberedAccountId,
} from '../src/features/transactions/rules';
import {
  createTransactionsBatch,
  getCategoryAccountMemory,
} from '../src/features/transactions/service';
import { getTodayIsoDate, shiftIsoDate } from '../src/shared/date/date';
import {
  hapticLight,
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../src/shared/haptics/haptics';
import {
  centsToInputString,
  CURRENCY_SYMBOL,
  formatCentsToYuan,
  formatTransactionAmount,
} from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { BottomSheet, type BottomSheetHandle } from '../src/shared/ui/BottomSheet';
import { toCategoryLineIcon } from '../src/shared/ui/brand-icons';
import { Button } from '../src/shared/ui/Button';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import {
  SlidingSegmentedControl,
  type SlidingSegmentOption,
} from '../src/shared/ui/SlidingSegmentedControl';
import { useTheme } from '../src/theme/theme-context';

let draftSeq = 1;
function nextDraftId(): string {
  draftSeq += 1;
  return `draft_${draftSeq}`;
}

const TYPE_OPTIONS: readonly SlidingSegmentOption<'expense' | 'income'>[] = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
];

/**
 * 行级「收支 + 分类」融合选择浮窗：与记一笔同款层级网格（一级→二级钻取、图标+名称）。
 * 选中二级分类立即确认收起；选中一级可继续钻取，点「确定」确认。
 */
function BatchCategoryPickerSheet({
  visible,
  categories,
  initialCategoryId,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  categories: readonly Category[];
  initialCategoryId: string;
  onConfirm: (type: 'expense' | 'income', categoryId: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const sheetRef = useRef<BottomSheetHandle>(null);
  const initialCategory = categories.find((c) => c.id === initialCategoryId);
  const [pendingType, setPendingType] = useState<'expense' | 'income'>(
    initialCategory?.type ?? 'expense'
  );
  const [pendingCategoryId, setPendingCategoryId] = useState(initialCategoryId);
  const [expandedRootId, setExpandedRootId] = useState<string | null>(
    initialCategory?.parentId ?? null
  );
  const [prevVisible, setPrevVisible] = useState(visible);
  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      const cat = categories.find((c) => c.id === initialCategoryId);
      setPendingType(cat?.type ?? 'expense');
      setPendingCategoryId(initialCategoryId);
      setExpandedRootId(cat?.parentId ?? null);
    }
  }

  const tree = useMemo(
    () => buildCategoryTree(categories.filter((c) => c.type === pendingType)),
    [categories, pendingType]
  );

  const effectiveCategoryId =
    pendingCategoryId && tree.some((n) => n.category.id === pendingCategoryId || n.children.some((c) => c.id === pendingCategoryId))
      ? pendingCategoryId
      : (tree[0]?.category.id ?? null);

  const handleSwitchType = (nextType: 'expense' | 'income') => {
    if (nextType === pendingType) {
      return;
    }
    setPendingType(nextType);
    const nextTree = buildCategoryTree(categories.filter((c) => c.type === nextType));
    setPendingCategoryId(nextTree[0]?.category.id ?? '');
    setExpandedRootId(null);
  };

  const handleSelectCategory = (categoryId: string) => {
    setPendingCategoryId(categoryId);
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) {
      return;
    }
    // 二级分类或无二级子类的顶层分类即钻取终点：一步确认并收起，最少点击
    const rootNode = !cat.parentId ? tree.find((n) => n.category.id === cat.id) : null;
    if (cat.parentId || (rootNode && rootNode.children.length === 0)) {
      onConfirm(cat.type, categoryId);
      sheetRef.current?.dismiss();
    }
  };

  const handleConfirm = () => {
    if (!effectiveCategoryId) {
      return;
    }
    onConfirm(pendingType, effectiveCategoryId);
    sheetRef.current?.dismiss();
  };

  return (
    <BottomSheet
      ref={sheetRef}
      visible={visible}
      onClose={onClose}
      title="选择收支分类"
      subtitle="选分类即定收支，二级点选直接确认"
      backdropLabel="关闭分类选择"
      scrollable
      scrollMaxHeight={420}
      maxHeight="80%"
      contentContainerStyle={{ padding: theme.spacing.md }}
      footer={
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
          <Button label="确定" onPress={handleConfirm} style={{ borderRadius: theme.radius.md }} />
        </View>
      }
    >
      <SlidingSegmentedControl
        options={TYPE_OPTIONS}
        value={pendingType}
        onChange={handleSwitchType}
        fullWidth
        trackTone="surface"
        style={{ marginBottom: theme.spacing.md }}
      />
      <CategoryHierarchyPicker
        nodes={tree}
        selectedCategoryId={effectiveCategoryId}
        expandedRootId={expandedRootId}
        onSelectCategory={handleSelectCategory}
        onToggleExpand={setExpandedRootId}
      />
    </BottomSheet>
  );
}

export default function BatchRecordScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, notifyChange } = useDatabase();

  const [occurredOn, setOccurredOn] = useState(getTodayIsoDate());
  const [dateOpen, setDateOpen] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [quickItems, setQuickItems] = useState<QuickRecordButtonItem[]>([]);
  const [rows, setRows] = useState<BatchDraftRow[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [noteFocused, setNoteFocused] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [memory, setMemory] = useState(EMPTY_CATEGORY_ACCOUNT_MEMORY);
  const [accountUsage, setAccountUsage] = useState<Record<string, number>>({});

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const rowLayoutsRef = useRef<Record<string, number>>({});
  const pendingScrollIdRef = useRef<string | null>(null);
  const noteInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  // 监听系统键盘收起（如 Android 硬件返回键收起备注键盘），及时恢复内置 4×4 数字键盘
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      setNoteFocused(false);
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [accs, cats, quick, memory, usage] = await Promise.all([
        listAccounts(db),
        listCategories(db),
        listQuickRecordButtons(db),
        getCategoryAccountMemory(db).catch(() => EMPTY_CATEGORY_ACCOUNT_MEMORY),
        countAccountUsage(db, shiftIsoDate(getTodayIsoDate(), -ACCOUNT_USAGE_WINDOW_DAYS)),
      ]);
      if (!active) {
        return;
      }
      const selectableAccs = accs.filter((a) => !a.isArchived && a.isSelectable);
      const expenseCandidateAccs = orderAccountsForRecording(
        selectableAccs.filter((a) => isAccountSelectableForTxType(a, 'expense')),
        usage
      );
      const activeCats = cats.filter((c) => !c.isArchived);
      setAccounts(selectableAccs);
      setAccountUsage(usage);
      setMemory(memory);
      setCategories(activeCats);
      // 模板优先，其后追加未被模板覆盖的常用推荐，均可一键追加草稿行
      setQuickItems([...quick.custom, ...quick.recommendations]);

      const defaultExpCatId =
        buildCategoryTree(activeCats.filter((c) => c.type === 'expense'))[0]?.category.id ?? '';
      const defaultAccId = resolveRememberedAccountId({
        txType: 'expense',
        categoryId: defaultExpCatId || null,
        categories: activeCats,
        accounts: expenseCandidateAccs,
        memory,
      });
      const firstRow = createInheritedRow({
        newId: nextDraftId(),
        previous: null,
        fallbackCategoryId: defaultExpCatId,
        fallbackAccountId: defaultAccId,
      });
      setRows((prev) => (prev.length > 0 ? prev : [firstRow]));
      setActiveId((prev) => prev ?? firstRow.localId);
    })();
    return () => {
      active = false;
    };
  }, [db]);

  const activeRow = rows.find((r) => r.localId === activeId) ?? null;
  const activeIndex = activeRow ? rows.findIndex((r) => r.localId === activeRow.localId) : -1;

  // 账户选择浮窗顺序 = 近 90 天常用度 + 手动 sortOrder；按当前行收支类型过滤模板交易限制，
  // 已选账户始终保留（不改任何默认选中推导）
  const pickerAccounts = useMemo(() => {
    const rowType = activeRow?.type ?? 'expense';
    const filtered = accounts.filter(
      (acc) => isAccountSelectableForTxType(acc, rowType) || acc.id === activeRow?.accountId
    );
    return orderAccountsForRecording(filtered, accountUsage);
  }, [accounts, activeRow?.type, activeRow?.accountId, accountUsage]);

  const catById = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const accNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      map.set(a.id, a.name);
    }
    return map;
  }, [accounts]);

  const stats = useMemo(() => summarizeBatchRows(rows), [rows]);

  // 新增/复制/下一笔产生的新行自动滚入视野（点按已有行不触发滚动）
  useEffect(() => {
    const targetId = pendingScrollIdRef.current;
    if (!targetId) {
      return;
    }
    const y = rowLayoutsRef.current[targetId];
    if (y !== undefined) {
      pendingScrollIdRef.current = null;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }
  }, [activeId, rows]);

  const activateNewRow = (row: BatchDraftRow) => {
    pendingScrollIdRef.current = row.localId;
    setActiveId(row.localId);
  };

  const updateRow = (localId: string, patch: Partial<BatchDraftRow>) => {
    setFormError(null);
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  };

  const dismissSystemKeyboard = () => {
    if (noteFocused) {
      noteInputRef.current?.blur();
      Keyboard.dismiss();
      setNoteFocused(false);
    }
  };

  const resolveFallbackAccountId = (txType: 'expense' | 'income'): string => {
    const candidates = orderAccountsForRecording(
      accounts.filter((a) => isAccountSelectableForTxType(a, txType)),
      accountUsage
    );
    return candidates[0]?.id ?? '';
  };

  const appendInheritedRow = () => {
    hapticLight();
    setFormError(null);
    dismissSystemKeyboard();
    const created = createInheritedRow({
      newId: nextDraftId(),
      previous: rows[rows.length - 1] ?? null,
      fallbackCategoryId:
        buildCategoryTree(categories.filter((c) => c.type === 'expense'))[0]?.category.id ?? '',
      fallbackAccountId: resolveFallbackAccountId('expense'),
    });
    setRows((prev) => [...prev, created]);
    activateNewRow(created);
  };

  const appendFromQuick = (item: QuickRecordButtonItem) => {
    hapticLight();
    setFormError(null);
    dismissSystemKeyboard();
    const created: BatchDraftRow = {
      localId: nextDraftId(),
      type: item.type,
      amountExpr: centsToInputString(item.amountCents),
      categoryId: item.categoryId,
      accountId: item.accountId,
      note: item.note || item.name,
    };
    setRows((prev) => {
      // 若当前只有 1 行且完全为空，直接替换该空行减少多余空行
      const isSingleEmpty =
        prev.length === 1 && !prev[0]!.amountExpr.trim() && !prev[0]!.note.trim();
      return isSingleEmpty ? [created] : [...prev, created];
    });
    activateNewRow(created);
  };

  /** 完整复制指定行并插入其下一行，焦点落到副本便于改数；支持连续复制 */
  const duplicateRow = (source: BatchDraftRow) => {
    hapticLight();
    setFormError(null);
    dismissSystemKeyboard();
    const created = copyBatchRow(source, nextDraftId());
    setRows((prev) => insertRowAfter(prev, source.localId, created));
    activateNewRow(created);
  };

  const removeRow = (localId: string) => {
    if (rows.length <= 1) {
      return;
    }
    hapticLight();
    setFormError(null);
    const idx = rows.findIndex((r) => r.localId === localId);
    const nextRows = rows.filter((r) => r.localId !== localId);
    setRows(nextRows);
    if (activeId === localId) {
      const neighbor = nextRows[Math.min(idx, nextRows.length - 1)];
      setActiveId(neighbor?.localId ?? null);
    }
  };

  const handlePressKey = (key: AmountKey) => {
    if (!activeRow) {
      return;
    }
    hapticSelection();
    updateRow(activeRow.localId, { amountExpr: applyAmountKey(activeRow.amountExpr, key) });
  };

  /** 「下一笔」：落当前行（运算先求值）并在其后插入继承行，金额空聚焦 */
  const handleNextRow = () => {
    if (!activeRow || saving) {
      return;
    }
    const settled = settleRowAmountExpr(activeRow);
    if (settled === null) {
      hapticWarning();
      setFormError(`第 ${activeIndex + 1} 行金额无效，请输入大于 0 的金额`);
      return;
    }
    hapticSelection();
    dismissSystemKeyboard();
    setFormError(null);
    const settledRow: BatchDraftRow = { ...activeRow, amountExpr: settled };
    const created = createInheritedRow({
      newId: nextDraftId(),
      previous: settledRow,
      fallbackCategoryId: '',
      fallbackAccountId: resolveFallbackAccountId(settledRow.type),
    });
    setRows((prev) =>
      insertRowAfter(
        prev.map((r) => (r.localId === settledRow.localId ? settledRow : r)),
        settledRow.localId,
        created
      )
    );
    activateNewRow(created);
  };

  const handleConfirmCategory = (type: 'expense' | 'income', categoryId: string) => {
    if (!activeRow) {
      return;
    }
    hapticSelection();
    // 换成新类型后原账户若不可用（如投资账户记支出），按分类账户记忆改选
    const current = accounts.find((acc) => acc.id === activeRow.accountId);
    const eligibleAccounts = orderAccountsForRecording(
      accounts.filter((acc) => isAccountSelectableForTxType(acc, type)),
      accountUsage
    );
    const accountId =
      current && isAccountSelectableForTxType(current, type)
        ? current.id
        : resolveRememberedAccountId({
            txType: type,
            categoryId,
            categories,
            accounts: eligibleAccounts,
            memory,
          });
    updateRow(activeRow.localId, { type, categoryId, accountId });
    setCategorySheetOpen(false);
  };

  const handleSubmitBatch = async () => {
    if (saving) {
      return;
    }
    setFormError(null);
    const result = buildBatchInputs({ rows, occurredOn });
    if (!result.ok) {
      hapticWarning();
      setFormError(result.message);
      return;
    }
    dismissSystemKeyboard();
    setSaving(true);
    try {
      await createTransactionsBatch(db, result.inputs);
      notifyChange();
      hapticSuccess();
      router.back();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '批量入账失败');
    } finally {
      setSaving(false);
    }
  };

  const activeExpr = activeRow?.amountExpr ?? '';
  const pendingOp = hasPendingOperation(activeExpr);
  const previewCents = pendingOp ? evaluateAmountExpression(activeExpr) : null;
  const activeCategory = activeRow ? catById.get(activeRow.categoryId) : undefined;
  const activeCategoryLabel = activeRow
    ? resolveBatchCategoryLabel(categories, activeRow.categoryId)
    : '';
  const activeTypeColor =
    activeRow?.type === 'income' ? theme.colors.income : theme.colors.expense;

  const renderDigitKey = (digit: AmountKey, label = digit) => (
    <Pressable
      key={digit}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={!activeRow}
      onPress={() => handlePressKey(digit)}
      style={({ pressed }) => [
        styles.keyCap,
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.md,
          opacity: activeRow ? 1 : theme.opacity.disabled,
        },
        pressed && { opacity: theme.opacity.pressed },
      ]}
    >
      <Text
        style={[
          styles.tabular,
          {
            color: theme.colors.text,
            fontSize: theme.fontSize.xl,
            fontWeight: theme.fontWeight.semibold,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );

  const renderOperatorKey = (op: '+' | '-') => {
    const active = activeExpr.at(-1) === op;
    return (
      <Pressable
        key={op}
        accessibilityRole="button"
        accessibilityLabel={op === '+' ? '加' : '减'}
        disabled={!activeRow}
        onPress={() => handlePressKey(op)}
        style={({ pressed }) => [
          styles.keyCap,
          theme.elevation.card,
          {
            backgroundColor: active ? theme.colors.actionSubtle : theme.colors.surfaceRaised,
            borderRadius: theme.radius.md,
            opacity: activeRow ? 1 : theme.opacity.disabled,
          },
          pressed && { opacity: theme.opacity.pressed },
        ]}
      >
        <Text
          style={{
            color: active ? theme.colors.actionTextOnSubtle : theme.colors.textSecondary,
            fontSize: theme.fontSize.xxl,
            fontWeight: theme.fontWeight.semibold,
          }}
        >
          {op}
        </Text>
      </Pressable>
    );
  };

  return (
    <SafeScreen
      edges={['left', 'right']}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen
        options={{
          title: '快捷批量记账',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="选择记账日期"
              onPress={() => {
                dismissSystemKeyboard();
                hapticLight();
                setDateOpen(true);
              }}
              style={({ pressed }) => [
                styles.datePill,
                { backgroundColor: theme.colors.actionSurface, borderRadius: theme.radius.sm },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <AppIcon name="calendar-outline" size={14} color={theme.colors.action} />
              <Text
                style={[
                  styles.tabular,
                  {
                    color: theme.colors.actionTextOnSubtle,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {occurredOn}
              </Text>
            </Pressable>
          ),
        }}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={insets.top + 56}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: theme.spacing.md,
            paddingBottom: theme.spacing.lg,
            gap: theme.spacing.sm,
          }}
        >
          {/* 模板与常用推荐一键追加条 */}
          {quickItems.length > 0 ? (
            <View>
              <Text
                style={[
                  styles.sectionTitle,
                  { color: theme.colors.textMuted, marginBottom: theme.spacing.xs },
                ]}
              >
                点按模板 / 推荐追加一行
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: theme.spacing.sm }}
              >
                {quickItems.map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`追加${item.type === 'expense' ? '支出' : '收入'} ${item.name} ${formatCentsToYuan(item.amountCents)}`}
                    onPress={() => appendFromQuick(item)}
                    style={({ pressed }) => [
                      styles.quickChip,
                      {
                        backgroundColor: theme.colors.surfaceRaised,
                        borderRadius: theme.radius.sm,
                      },
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <View
                      style={[
                        styles.typeDot,
                        {
                          backgroundColor:
                            item.type === 'expense' ? theme.colors.expense : theme.colors.income,
                          borderRadius: theme.radius.full,
                        },
                      ]}
                    />
                    <Text
                      style={{
                        color: theme.colors.text,
                        fontSize: theme.fontSize.sm,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {item.name}
                    </Text>
                    <Text
                      style={[
                        styles.tabular,
                        {
                          color: theme.colors.textMuted,
                          fontSize: theme.fontSize.xs,
                          marginLeft: theme.spacing.xs,
                        },
                      ]}
                    >
                      {formatCentsToYuan(item.amountCents)}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {/* 批量草稿行：点按选中交由底部内置键盘编辑；行尾复制 / 删除 */}
          {rows.map((row, idx) => {
            const isActive = row.localId === activeId;
            const cents = batchRowCents(row);
            const cat = catById.get(row.categoryId);
            const label = resolveBatchCategoryLabel(categories, row.categoryId);
            const typeColor = row.type === 'income' ? theme.colors.income : theme.colors.expense;
            const amountText =
              cents !== null
                ? formatTransactionAmount(row.type, cents)
                : row.amountExpr || '待输入';
            return (
              <Pressable
                key={row.localId}
                accessibilityRole="button"
                accessibilityLabel={`第 ${idx + 1} 行，${row.type === 'expense' ? '支出' : '收入'} ${label || '未选分类'}，${amountText}${isActive ? '，编辑中' : ''}`}
                accessibilityState={{ selected: isActive }}
                onPress={() => {
                  if (!isActive) {
                    hapticSelection();
                    dismissSystemKeyboard();
                    setFormError(null);
                    setActiveId(row.localId);
                  }
                }}
                onLayout={(e) => {
                  rowLayoutsRef.current[row.localId] = e.nativeEvent.layout.y;
                }}
                style={[
                  styles.rowCard,
                  {
                    backgroundColor: theme.colors.surfaceRaised,
                    borderRadius: theme.radius.md,
                    borderColor: isActive ? theme.colors.action : 'transparent',
                    borderWidth: isActive ? theme.borderWidth.focus : theme.borderWidth.hairline,
                    padding: isActive ? 11 : 12,
                  },
                ]}
              >
                <View style={styles.rowHeader}>
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.placeholder, fontSize: theme.fontSize.xs },
                    ]}
                  >
                    #{idx + 1}
                  </Text>
                  {cat ? (
                    <AppIcon
                      name={toCategoryLineIcon(cat.icon)}
                      size={15}
                      color={typeColor}
                    />
                  ) : null}
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      color: label ? theme.colors.text : theme.colors.placeholder,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {label || '选分类'}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      flexShrink: 1,
                      color: theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                    }}
                  >
                    {accNameMap.get(row.accountId) ?? '选账户'}
                  </Text>
                  <View style={styles.flex} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`复制第 ${idx + 1} 行到下一行`}
                    hitSlop={8}
                    onPress={() => duplicateRow(row)}
                    style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
                  >
                    <AppIcon name="copy-outline" size={17} color={theme.colors.textSecondary} />
                  </Pressable>
                  {rows.length > 1 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`删除第 ${idx + 1} 行`}
                      hitSlop={8}
                      onPress={() => removeRow(row.localId)}
                      style={({ pressed }) => [
                        { marginLeft: theme.spacing.sm },
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon name="close-circle" size={18} color={theme.colors.placeholder} />
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.rowAmountLine}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabular,
                      {
                        color:
                          cents !== null
                            ? typeColor
                            : row.amountExpr
                              ? theme.colors.expense
                              : theme.colors.placeholder,
                        fontSize: theme.fontSize.lg,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {amountText}
                  </Text>
                  {row.note ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        color: theme.colors.textMuted,
                        fontSize: theme.fontSize.xs,
                      }}
                    >
                      {row.note}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="再加一行，继承上一行分类与账户"
            onPress={appendInheritedRow}
            style={({ pressed }) => [
              styles.addRowBtn,
              { backgroundColor: theme.colors.surfaceRaised, borderRadius: theme.radius.md },
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <AppIcon name="add-circle-outline" size={18} color={theme.colors.action} />
            <Text
              style={{
                color: theme.colors.action,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
              }}
            >
              再加一行（继承上一行）
            </Text>
          </Pressable>
        </ScrollView>

        {/* 底部固定编辑坞：合计 + 全部入账 + 当前行分类/账户/金额 + 备注 + 内置计算键盘 */}
        <View
          style={[
            styles.dock,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
              borderTopWidth: theme.borderWidth.hairline,
            },
          ]}
        >
          {formError ? (
            <View
              style={[
                styles.errorStrip,
                {
                  backgroundColor: theme.colors.expenseSubtle,
                  borderLeftColor: theme.colors.expense,
                  paddingHorizontal: theme.spacing.lg,
                  paddingVertical: theme.spacing.sm,
                },
              ]}
            >
              <AppIcon
                name="alert-circle-outline"
                size={16}
                color={theme.colors.expenseTextOnSubtle}
              />
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.expenseTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: theme.spacing.xs,
                  flex: 1,
                }}
              >
                {formError}
              </Text>
            </View>
          ) : null}

          <View
            style={[
              styles.summaryRow,
              {
                paddingHorizontal: theme.spacing.md,
                paddingTop: theme.spacing.sm,
                gap: theme.spacing.sm,
              },
            ]}
          >
            <View style={styles.flex}>
              <Text
                style={[
                  styles.tabular,
                  { color: theme.colors.textSecondary, fontSize: theme.fontSize.xs },
                ]}
              >
                {stats.validCount} 笔 · 支 {formatCentsToYuan(stats.expenseCents)} · 收{' '}
                {formatCentsToYuan(stats.incomeCents)}
              </Text>
            </View>
            <Button
              label={stats.validCount > 0 ? `全部入账（${stats.validCount}）` : '全部入账'}
              size="sm"
              onPress={() => void handleSubmitBatch()}
              loading={saving}
              disabled={saving || stats.validCount === 0}
              style={{ borderRadius: theme.radius.sm }}
            />
          </View>

          {/* 当前行编辑条：分类（弹选收支+分类）/ 账户（弹选）/ 金额 */}
          <View
            style={[
              styles.activeBar,
              {
                paddingHorizontal: theme.spacing.md,
                paddingTop: theme.spacing.sm,
                gap: theme.spacing.sm,
              },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`选择收支分类，当前 ${activeCategoryLabel || '未选'}`}
              disabled={!activeRow}
              onPress={() => {
                dismissSystemKeyboard();
                hapticLight();
                setCategorySheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.metaChip,
                {
                  backgroundColor:
                    activeRow?.type === 'income'
                      ? theme.colors.incomeSubtle
                      : theme.colors.expenseSubtle,
                  borderRadius: theme.radius.sm,
                  opacity: activeRow ? 1 : theme.opacity.disabled,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              {activeCategory ? (
                <AppIcon
                  name={toCategoryLineIcon(activeCategory.icon)}
                  size={14}
                  color={
                    activeRow?.type === 'income'
                      ? theme.colors.incomeTextOnSubtle
                      : theme.colors.expenseTextOnSubtle
                  }
                />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color:
                    activeRow?.type === 'income'
                      ? theme.colors.incomeTextOnSubtle
                      : theme.colors.expenseTextOnSubtle,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {activeCategoryLabel || '选分类'}
              </Text>
              <AppIcon
                name="chevron-down"
                size={11}
                color={
                  activeRow?.type === 'income'
                    ? theme.colors.incomeTextOnSubtle
                    : theme.colors.expenseTextOnSubtle
                }
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`选择账户，当前 ${activeRow ? (accNameMap.get(activeRow.accountId) ?? '未选') : '未选'}`}
              disabled={!activeRow}
              onPress={() => {
                dismissSystemKeyboard();
                hapticLight();
                setAccountSheetOpen(true);
              }}
              style={({ pressed }) => [
                styles.metaChip,
                {
                  backgroundColor: theme.colors.chipInactive,
                  borderRadius: theme.radius.sm,
                  opacity: activeRow ? 1 : theme.opacity.disabled,
                },
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  color: theme.colors.textSecondary,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {activeRow ? (accNameMap.get(activeRow.accountId) ?? '选账户') : '选账户'}
              </Text>
              <AppIcon name="chevron-down" size={11} color={theme.colors.textMuted} />
            </Pressable>

            <View style={styles.flex} />

            <View style={styles.amountDisplay}>
              <View style={styles.amountLine}>
                <Text
                  style={{
                    color: activeExpr ? activeTypeColor : theme.colors.textMuted,
                    fontSize: theme.fontSize.base,
                    fontWeight: theme.fontWeight.semibold,
                    marginRight: 2,
                  }}
                >
                  {CURRENCY_SYMBOL}
                </Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.55}
                  style={[
                    styles.tabular,
                    {
                      color: activeExpr ? activeTypeColor : theme.colors.textMuted,
                      fontSize: theme.fontSize.xxl,
                      fontWeight: theme.fontWeight.semibold,
                    },
                  ]}
                >
                  {activeExpr || '0.00'}
                </Text>
              </View>
              {pendingOp && previewCents !== null ? (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    {
                      color: previewCents > 0 ? theme.colors.textMuted : theme.colors.expense,
                      fontSize: theme.fontSize.xs,
                    },
                  ]}
                >
                  = {formatCentsToYuan(previewCents)}
                </Text>
              ) : activeRow ? (
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}
                >
                  第 {activeIndex + 1} 行 · 下一笔自动继承
                </Text>
              ) : null}
            </View>
          </View>

          {/* 备注（可选弹系统键盘，聚焦时收起内置键盘让位） */}
          <View
            style={[
              styles.noteWrap,
              {
                marginHorizontal: theme.spacing.md,
                marginTop: theme.spacing.xs,
                paddingHorizontal: theme.spacing.sm,
                backgroundColor: theme.colors.surfaceRaised,
                borderRadius: theme.radius.sm,
              },
            ]}
          >
            <AppIcon
              name="create-outline"
              size={16}
              color={noteFocused ? theme.colors.action : theme.colors.textMuted}
            />
            <TextInput
              ref={noteInputRef}
              accessibilityLabel="当前行备注"
              value={activeRow?.note ?? ''}
              editable={Boolean(activeRow)}
              onChangeText={(t) => {
                if (activeRow) {
                  updateRow(activeRow.localId, { note: t });
                }
              }}
              onFocus={() => setNoteFocused(true)}
              onBlur={() => setNoteFocused(false)}
              onSubmitEditing={dismissSystemKeyboard}
              returnKeyType="done"
              placeholder={activeRow ? `第 ${activeIndex + 1} 行备注（选填）` : '备注（选填）'}
              placeholderTextColor={theme.colors.textMuted}
              maxLength={MAX_TRANSACTION_NOTE_LENGTH}
              style={[
                styles.noteInput,
                {
                  color: theme.colors.text,
                  fontSize: theme.fontSize.sm,
                  marginLeft: theme.spacing.xs,
                },
              ]}
            />
            {noteFocused ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="收起文字键盘"
                onPress={dismissSystemKeyboard}
                hitSlop={8}
                style={{ paddingLeft: theme.spacing.sm }}
              >
                <Text
                  style={{
                    color: theme.colors.action,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  完成
                </Text>
              </Pressable>
            ) : null}
          </View>

          {/* 内置 4×4 计算键盘：左下「复制」整行副本，右下「下一笔」落行并继承新增 */}
          {!noteFocused ? (
            <View
              style={{
                paddingHorizontal: theme.spacing.sm,
                paddingTop: theme.spacing.sm,
                paddingBottom: Math.max(insets.bottom, theme.spacing.sm),
                gap: theme.spacing.sm,
              }}
            >
              <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
                {renderDigitKey('1')}
                {renderDigitKey('2')}
                {renderDigitKey('3')}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="退格，长按清空金额"
                  disabled={!activeRow}
                  onPress={() => handlePressKey('backspace')}
                  onLongPress={() => {
                    if (!activeRow) {
                      return;
                    }
                    hapticMedium();
                    updateRow(activeRow.localId, { amountExpr: '' });
                  }}
                  style={({ pressed }) => [
                    styles.keyCap,
                    theme.elevation.card,
                    {
                      backgroundColor: theme.colors.surfaceRaised,
                      borderRadius: theme.radius.md,
                      opacity: activeRow ? 1 : theme.opacity.disabled,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <AppIcon name="backspace-outline" size={22} color={theme.colors.textSecondary} />
                </Pressable>
              </View>

              <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
                {renderDigitKey('4')}
                {renderDigitKey('5')}
                {renderDigitKey('6')}
                {renderOperatorKey('-')}
              </View>

              <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
                {renderDigitKey('7')}
                {renderDigitKey('8')}
                {renderDigitKey('9')}
                {renderOperatorKey('+')}
              </View>

              <View style={[styles.keyRow, { gap: theme.spacing.sm }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="复制当前行到下一行"
                  disabled={!activeRow || saving}
                  onPress={() => {
                    if (activeRow) {
                      duplicateRow(activeRow);
                    }
                  }}
                  style={({ pressed }) => [
                    styles.keyCap,
                    theme.elevation.card,
                    {
                      backgroundColor: theme.colors.surfaceRaised,
                      borderRadius: theme.radius.md,
                      opacity: activeRow && !saving ? 1 : theme.opacity.disabled,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.textSecondary,
                      fontSize: theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    复制
                  </Text>
                </Pressable>

                {renderDigitKey('0')}
                {renderDigitKey('.', '.')}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={pendingOp ? '计算结果' : '下一笔，落行并新增继承行'}
                  disabled={!activeRow || saving}
                  onPress={() => {
                    if (!activeRow) {
                      return;
                    }
                    if (pendingOp) {
                      hapticSelection();
                      const cents = evaluateAmountExpression(activeExpr);
                      if (cents !== null && cents > 0) {
                        updateRow(activeRow.localId, {
                          amountExpr: centsToInputString(cents),
                        });
                      }
                    } else {
                      handleNextRow();
                    }
                  }}
                  style={({ pressed }) => [
                    styles.keyCap,
                    {
                      backgroundColor: theme.colors.action,
                      borderRadius: theme.radius.md,
                      opacity: activeRow && !saving ? 1 : theme.opacity.disabled,
                    },
                    pressed && activeRow && !saving && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.onAction,
                      fontSize: pendingOp ? theme.fontSize.xxl : theme.fontSize.base,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {pendingOp ? '=' : '下一笔'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={{ paddingBottom: Math.max(insets.bottom, theme.spacing.sm) }} />
          )}
        </View>
      </KeyboardAvoidingView>

      <BatchCategoryPickerSheet
        visible={Boolean(activeRow && categorySheetOpen)}
        categories={categories}
        initialCategoryId={activeRow?.categoryId ?? ''}
        onConfirm={handleConfirmCategory}
        onClose={() => setCategorySheetOpen(false)}
      />

      <AccountPickerSheet
        visible={accountSheetOpen}
        title="选择账户"
        accounts={pickerAccounts}
        selectedAccountId={activeRow?.accountId ?? ''}
        onSelect={(accountId) => {
          if (activeRow) {
            hapticSelection();
            updateRow(activeRow.localId, { accountId });
          }
          setAccountSheetOpen(false);
        }}
        onClose={() => setAccountSheetOpen(false)}
      />

      <DatePickerSheet
        visible={dateOpen}
        selectedDate={occurredOn}
        onSelect={(iso) => {
          setOccurredOn(iso);
          setDateOpen(false);
        }}
        onClose={() => setDateOpen(false)}
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  datePill: {
    height: 30,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 4,
  },
  quickChip: {
    height: 36,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  typeDot: {
    width: 6,
    height: 6,
    marginRight: 6,
  },
  rowCard: {
    gap: 6,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowAmountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  addRowBtn: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dock: {},
  errorStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderLeftWidth: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaChip: {
    height: 30,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '42%',
  },
  amountDisplay: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    maxWidth: '46%',
    minHeight: 42,
  },
  amountLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  noteWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
  },
  noteInput: {
    flex: 1,
    paddingVertical: 6,
  },
  keyRow: {
    flexDirection: 'row',
  },
  keyCap: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});