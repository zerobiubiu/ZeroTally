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
import React, { useCallback, useRef, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, type TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { AccountPickerSheet } from '../src/features/transactions/components/AccountPickerSheet';
import { BatchCategoryPickerSheet } from '../src/features/transactions/components/BatchCategoryPickerSheet';
import { BatchDraftList } from '../src/features/transactions/components/BatchDraftList';
import { BatchEditorDock } from '../src/features/transactions/components/BatchEditorDock';
import { batchRecordStyles as styles } from '../src/features/transactions/components/BatchRecordStyles';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { useBatchRecord } from '../src/features/transactions/components/useBatchRecord';
import { hapticLight, hapticSelection } from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

export default function BatchRecordScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, notifyChange } = useDatabase();

  const handleExitBack = useCallback(() => {
    router.back();
  }, [router]);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const noteInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const batch = useBatchRecord({
    db,
    notifyChange,
    onExitBack: handleExitBack,
    scrollRef,
    noteInputRef,
  });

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
                batch.dismissSystemKeyboard();
                hapticLight();
                batch.setDateOpen(true);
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
                {batch.occurredOn}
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
          <BatchDraftList
            quickItems={batch.quickItems}
            rows={batch.rows}
            activeId={batch.activeId}
            categories={batch.categories}
            catById={batch.catById}
            accNameMap={batch.accNameMap}
            onAppendFromQuick={batch.appendFromQuick}
            onSelectRow={batch.handleSelectRow}
            onRowLayout={batch.handleRowLayout}
            onDuplicateRow={batch.duplicateRow}
            onRemoveRow={batch.removeRow}
            onAppendInheritedRow={batch.appendInheritedRow}
          />
        </ScrollView>

        <BatchEditorDock
          bottomInset={insets.bottom}
          formError={batch.formError}
          stats={batch.stats}
          saving={batch.saving}
          activeRow={batch.activeRow}
          activeIndex={batch.activeIndex}
          activeCategory={batch.activeCategory}
          activeCategoryLabel={batch.activeCategoryLabel}
          activeAccountName={batch.activeAccountName}
          noteFocused={batch.noteFocused}
          noteInputRef={noteInputRef}
          onSubmitBatch={() => void batch.handleSubmitBatch()}
          onOpenCategoryPicker={() => {
            batch.dismissSystemKeyboard();
            hapticLight();
            batch.setCategorySheetOpen(true);
          }}
          onOpenAccountPicker={() => {
            batch.dismissSystemKeyboard();
            hapticLight();
            batch.setAccountSheetOpen(true);
          }}
          onChangeNote={(t) => {
            if (batch.activeRow) {
              batch.updateRow(batch.activeRow.localId, { note: t });
            }
          }}
          onNoteFocusChange={batch.setNoteFocused}
          onDismissSystemKeyboard={batch.dismissSystemKeyboard}
          onPressKey={batch.handlePressKey}
          onClearAmount={() => {
            if (batch.activeRow) {
              batch.updateRow(batch.activeRow.localId, { amountExpr: '' });
            }
          }}
          onEvaluateAmount={(settledExpr) => {
            if (batch.activeRow) {
              batch.updateRow(batch.activeRow.localId, { amountExpr: settledExpr });
            }
          }}
          onDuplicateActiveRow={() => {
            if (batch.activeRow) {
              batch.duplicateRow(batch.activeRow);
            }
          }}
          onNextRow={batch.handleNextRow}
        />
      </KeyboardAvoidingView>

      <BatchCategoryPickerSheet
        visible={Boolean(batch.activeRow && batch.categorySheetOpen)}
        categories={batch.categories}
        initialCategoryId={batch.activeRow?.categoryId ?? ''}
        onConfirm={batch.handleConfirmCategory}
        onClose={() => batch.setCategorySheetOpen(false)}
      />

      <AccountPickerSheet
        visible={batch.accountSheetOpen}
        title="选择账户"
        accounts={batch.pickerAccounts}
        selectedAccountId={batch.activeRow?.accountId ?? ''}
        onSelect={(accountId) => {
          if (batch.activeRow) {
            hapticSelection();
            batch.updateRow(batch.activeRow.localId, { accountId });
          }
          batch.setAccountSheetOpen(false);
        }}
        onClose={() => batch.setAccountSheetOpen(false)}
      />

      <DatePickerSheet
        visible={batch.dateOpen}
        selectedDate={batch.occurredOn}
        onSelect={(iso) => {
          batch.setOccurredOn(iso);
          batch.setDateOpen(false);
        }}
        onClose={() => batch.setDateOpen(false)}
      />
    </SafeScreen>
  );
}
