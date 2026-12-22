/**
 * 快捷卡片全屏编辑表单主体：
 * - 管理支出/收入切换、二级分类树选择、卡片名称自动跟随分类名、金额算式校验与模板保存/删除
 */
import { useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  type Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getCurrencyDecimals,
  normalizeCurrencyCode,
  type CurrencyCode,
} from '../../../shared/currency/currency';
import { getTodayIsoDate } from '../../../shared/date/date';
import {
  hapticMedium,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../../../shared/haptics/haptics';
import { centsToInputString, MAX_AMOUNT_CENTS } from '../../../shared/money/money';
import { SafeScreen } from '../../../shared/ui/SafeScreen';
import { useTheme } from '../../../theme/theme-context';
import type { Account } from '../../accounts/types';
import { CategoryHierarchyPicker } from '../../categories/components/CategoryHierarchyPicker';
import { buildCategoryTree } from '../../categories/rules';
import type { Category } from '../../categories/types';
import {
  applyAmountKey,
  evaluateAmountExpression,
  sanitizeAmountExpressionForCurrency,
  type AmountKey,
} from '../../transactions/amount-expression';
import { RecordKeypad } from '../../transactions/components/RecordKeypad';
import { isAccountSelectableForTxType } from '../../transactions/rules';
import type { CreateQuickTemplateInput, QuickRecordType } from '../types';
import { QuickTemplateComposerHeader } from './QuickTemplateComposerHeader';
import { useQuickTemplateDismissGestures } from './useQuickTemplateDismissGestures';

export interface QuickTemplateComposerInitialValue {
  /** 仅编辑已保存的自定义模板时有值；新增或从推荐收藏时为 undefined */
  id?: string;
  name: string;
  type: QuickRecordType;
  amountCents: number;
  categoryId: string;
  accountId: string;
}

export interface QuickTemplateComposerContentProps {
  initialValue: QuickTemplateComposerInitialValue | null;
  categories: readonly Category[];
  accounts: readonly Account[];
  onBack: () => void;
  onSave: (input: CreateQuickTemplateInput, editingId?: string) => Promise<void>;
  onDelete?: (editingId: string) => Promise<void>;
  sheetTranslateY: Animated.Value;
  onRequestDismiss: () => void;
  onSpringBack: () => void;
}

export function QuickTemplateComposerContent({
  initialValue,
  categories,
  accounts,
  onBack,
  onSave,
  onDelete,
  sheetTranslateY,
  onRequestDismiss,
  onSpringBack,
}: QuickTemplateComposerContentProps): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();

  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  const [keypadExpanded, setKeypadExpanded] = useState(false);
  const keypadCloseRef = useRef<(() => void) | null>(null);

  const { scrollOffsetYRef, headerDismissPan, bodyScrollGesture } =
    useQuickTemplateDismissGestures({
      windowHeight,
      sheetTranslateY,
      onRequestDismiss,
      onSpringBack,
      enabled: !keypadExpanded,
    });

  const activeCategories = useMemo(
    () => categories.filter((c) => !c.isArchived),
    [categories]
  );
  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.isSelectable),
    [accounts]
  );

  const initType: QuickRecordType = initialValue?.type ?? 'expense';
  const initTypedCats = activeCategories.filter((c) => c.type === initType);
  const initFirstCatId = buildCategoryTree(initTypedCats)[0]?.category.id ?? null;
  const initSelectableAccounts = activeAccounts.filter((a) =>
    isAccountSelectableForTxType(a, initType)
  );
  const initAccount =
    initSelectableAccounts.find((a) => a.id === initialValue?.accountId) ??
    initSelectableAccounts[0];
  const initCurrency: CurrencyCode = normalizeCurrencyCode(initAccount?.currency);

  const [txType, setTxType] = useState<QuickRecordType>(initType);
  const [cardName, setCardName] = useState(initialValue?.name ?? '');
  const [nameManuallyEdited, setNameManuallyEdited] = useState(Boolean(initialValue?.name));
  const [amountExpr, setAmountExpr] = useState(() =>
    initialValue && initialValue.amountCents > 0
      ? centsToInputString(initialValue.amountCents, initCurrency)
      : ''
  );
  const [categoryId, setCategoryId] = useState<string | null>(() =>
    initialValue?.categoryId && initTypedCats.some((c) => c.id === initialValue.categoryId)
      ? initialValue.categoryId
      : initFirstCatId
  );
  const [expandedRootId, setExpandedRootId] = useState<string | null | undefined>(undefined);
  const [accountId, setAccountId] = useState<string>(() =>
    initialValue?.accountId && initSelectableAccounts.some((a) => a.id === initialValue.accountId)
      ? initialValue.accountId
      : (initSelectableAccounts[0]?.id ?? '')
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const editingId = initialValue?.id;
  const isEditing = Boolean(editingId);

  const categoriesForType = useMemo(
    () => activeCategories.filter((c) => c.type === txType),
    [activeCategories, txType]
  );

  const categoryTree = useMemo(
    () => buildCategoryTree(categoriesForType),
    [categoriesForType]
  );

  const effectiveCategoryId = useMemo(() => {
    if (categoryId && categoriesForType.some((c) => c.id === categoryId)) {
      return categoryId;
    }
    return categoryTree[0]?.category.id ?? null;
  }, [categoriesForType, categoryId, categoryTree]);

  const selectedCategoryInfo = useMemo(() => {
    if (!effectiveCategoryId) {
      return null;
    }
    const selected = categoriesForType.find((c) => c.id === effectiveCategoryId);
    if (!selected) {
      return null;
    }
    if (selected.parentId) {
      const parent = categoriesForType.find((c) => c.id === selected.parentId);
      return {
        rootId: parent ? parent.id : selected.id,
        shortName: selected.name,
        label: parent ? `${parent.name} · ${selected.name}` : selected.name,
      };
    }
    return {
      rootId: selected.id,
      shortName: selected.name,
      label: selected.name,
    };
  }, [categoriesForType, effectiveCategoryId]);

  const effectiveExpandedRootId = useMemo(() => {
    if (expandedRootId === null) {
      return null;
    }
    if (expandedRootId !== undefined) {
      const exists = categoryTree.some(
        (n) => n.category.id === expandedRootId && n.children.length > 0
      );
      return exists ? expandedRootId : null;
    }
    const defaultRootId = selectedCategoryInfo?.rootId ?? categoryTree[0]?.category.id ?? null;
    if (!defaultRootId) {
      return null;
    }
    const targetNode = categoryTree.find((n) => n.category.id === defaultRootId);
    return targetNode && targetNode.children.length > 0 ? defaultRootId : null;
  }, [categoryTree, expandedRootId, selectedCategoryInfo]);

  const selectableAccounts = useMemo(
    () => activeAccounts.filter((a) => isAccountSelectableForTxType(a, txType)),
    [activeAccounts, txType]
  );

  const effectiveAccountId = selectableAccounts.some((a) => a.id === accountId)
    ? accountId
    : (selectableAccounts[0]?.id ?? '');
  const selectedAccount = selectableAccounts.find((a) => a.id === effectiveAccountId) ?? null;
  const composerCurrency: CurrencyCode = normalizeCurrencyCode(selectedAccount?.currency);

  const handleSelectType = (nextType: QuickRecordType) => {
    Keyboard.dismiss();
    if (nextType === txType) {
      return;
    }
    hapticSelection();
    setTxType(nextType);
    setExpandedRootId(undefined);
    setFormError(null);
    const nextCats = activeCategories.filter((c) => c.type === nextType);
    const nextDefault = buildCategoryTree(nextCats)[0]?.category ?? null;
    setCategoryId(nextDefault?.id ?? null);
    const nextSelectableAccounts = activeAccounts.filter((a) =>
      isAccountSelectableForTxType(a, nextType)
    );
    if (!nextSelectableAccounts.some((a) => a.id === accountId)) {
      const fallbackAccount = nextSelectableAccounts[0];
      setAccountId(fallbackAccount?.id ?? '');
      const nextCurrency = normalizeCurrencyCode(fallbackAccount?.currency);
      setAmountExpr((prev) => sanitizeAmountExpressionForCurrency(prev, nextCurrency));
    }
    if (!nameManuallyEdited && nextDefault) {
      setCardName(nextDefault.name.slice(0, 12));
    }
  };

  const handleSelectCategory = (pickedId: string) => {
    Keyboard.dismiss();
    setCategoryId(pickedId);
    if (formError) {
      setFormError(null);
    }
    if (!nameManuallyEdited) {
      const picked = categoriesForType.find((c) => c.id === pickedId);
      if (picked) {
        setCardName(picked.name.slice(0, 12));
      }
    }
  };

  const handlePressKey = (key: AmountKey) => {
    setAmountExpr((prev) => applyAmountKey(prev, key, composerCurrency));
    if (formError) {
      setFormError(null);
    }
  };

  const handleSave = async () => {
    if (submitting) {
      return;
    }
    Keyboard.dismiss();
    setFormError(null);

    const amountCents = evaluateAmountExpression(amountExpr, composerCurrency);
    if (amountCents === null || amountCents <= 0) {
      hapticWarning();
      setFormError('请输入大于 0 的金额');
      return;
    }
    if (amountCents > MAX_AMOUNT_CENTS) {
      hapticWarning();
      setFormError('金额超出上限');
      return;
    }
    if (!effectiveCategoryId) {
      hapticWarning();
      setFormError('请选择分类');
      return;
    }
    if (!effectiveAccountId) {
      hapticWarning();
      setFormError('暂无可用账户');
      return;
    }

    const resolvedName = (cardName.trim() || selectedCategoryInfo?.shortName || '').slice(0, 12);
    if (!resolvedName) {
      hapticWarning();
      setFormError('请输入快捷卡片名称');
      return;
    }

    setSubmitting(true);
    try {
      await onSave(
        {
          name: resolvedName,
          type: txType,
          amountCents,
          categoryId: effectiveCategoryId,
          accountId: effectiveAccountId,
          note: '',
        },
        editingId
      );
      hapticSuccess();
      onBack();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingId || !onDelete || submitting) {
      return;
    }
    Keyboard.dismiss();
    setSubmitting(true);
    setFormError(null);
    try {
      await onDelete(editingId);
      hapticMedium();
      onBack();
    } catch (err) {
      hapticWarning();
      setFormError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeScreen
      edges={['top', 'left', 'right']}
      topBackgroundColor={theme.colors.surfaceRaised}
    >
      {/* 顶部栏（与完整记一笔一致，移除转账）：整个顶栏区域支持跟手向下滑动返回快捷记账 */}
      <View style={styles.topBarWrap}>
        <QuickTemplateComposerHeader
          headerDismissPan={headerDismissPan}
          txType={txType}
          submitting={submitting}
          canDelete={Boolean(isEditing && onDelete)}
          onBack={onBack}
          onSelectType={handleSelectType}
          onDelete={() => void handleDelete()}
          onOpenCategories={() => router.push('/categories')}
        />
        {keypadExpanded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="收起账户选择"
            onPress={() => keypadCloseRef.current?.()}
            style={[StyleSheet.absoluteFill, styles.topBarOverlay]}
          />
        ) : null}
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={topInset}
      >
        {/* 中部主区：复用完整记一笔 5 列二级分类网格，滚动至顶部时支持跟手向下滑出返回 */}
        <View style={styles.flex}>
          <GestureDetector gesture={bodyScrollGesture}>
            <ScrollView
              style={[styles.flex, { backgroundColor: theme.colors.surface }]}
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onScroll={(e) => {
                scrollOffsetYRef.current = e.nativeEvent.contentOffset.y;
              }}
              contentContainerStyle={{
                paddingHorizontal: theme.spacing.sm,
                paddingTop: theme.spacing.sm,
                paddingBottom: theme.spacing.lg,
              }}
            >
              <CategoryHierarchyPicker
                nodes={categoryTree}
                selectedCategoryId={effectiveCategoryId}
                expandedRootId={effectiveExpandedRootId}
                onSelectCategory={handleSelectCategory}
                onToggleExpand={(rootId) => setExpandedRootId(rootId)}
              />
            </ScrollView>
          </GestureDetector>
          {keypadExpanded ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="收起账户选择"
              onPress={() => keypadCloseRef.current?.()}
              style={[StyleSheet.absoluteFill, styles.topBarOverlay]}
            />
          ) : null}
        </View>

        {/* 底部键盘与输入区：与完整记一笔一致，备注位改为快捷方式卡片名称，隐藏日期 */}
        <RecordKeypad
          txType={txType}
          amountExpr={amountExpr}
          amountPlaceholder={getCurrencyDecimals(composerCurrency) === 0 ? '0' : '0.00'}
          currency={composerCurrency}
          note={cardName}
          onChangeNote={(text) => {
            setCardName(text);
            setNameManuallyEdited(text.trim().length > 0);
            if (formError) {
              setFormError(null);
            }
          }}
          onPressKey={handlePressKey}
          onLongPressBackspace={() => {
            setAmountExpr('');
            setFormError(null);
          }}
          onClearAmount={() => {
            setAmountExpr('');
            setFormError(null);
          }}
          onSave={() => void handleSave()}
          isEditing={isEditing}
          saving={submitting}
          disabled={selectableAccounts.length === 0 || categoriesForType.length === 0}
          accounts={selectableAccounts}
          selectedAccountId={effectiveAccountId}
          onSelectAccount={(pickedId) => {
            setAccountId(pickedId);
            const pickedAccount = selectableAccounts.find((a) => a.id === pickedId);
            const nextCurrency = normalizeCurrencyCode(pickedAccount?.currency);
            setAmountExpr((prev) => sanitizeAmountExpressionForCurrency(prev, nextCurrency));
            setFormError(null);
          }}
          occurredOn={getTodayIsoDate()}
          onPressDate={() => {}}
          selectedCategoryLabel={selectedCategoryInfo?.label ?? null}
          formError={formError}
          notePlaceholder="快捷卡片名称..."
          noteAccessibilityLabel="快捷方式卡片名称"
          noteIconName="pricetag-outline"
          noteMaxLength={12}
          hideDateButton
          forceClearSecondary
          includeBottomInset
          saveAccessibilityLabel="保存快捷卡片"
          onExpansionVisibilityChange={setKeypadExpanded}
          externalCloseRef={keypadCloseRef}
        />
      </KeyboardAvoidingView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  topBarWrap: {
    position: 'relative',
  },
  topBarOverlay: {
    zIndex: 2,
    backgroundColor: 'transparent',
  },
});
