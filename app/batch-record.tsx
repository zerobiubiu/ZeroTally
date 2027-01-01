/**
 * 约束简报（Workflow B / C）：
 * - 快捷批量记账页：面向「旅行补记 / 一日多笔 / 同分类连续多笔」场景，由设置侧栏「账务工具 › 批量记账」进入
 * - 批量优先：单行横滑模板/推荐一键追加、紧凑双行草稿行（支持单行独立日期覆盖、错误高亮定位、复制与 4 秒误删撤销）、
 *   返回未入账防丢失确认与一键清空确认
 * - 类型与分类融合：点按分类弹出与记一笔同款层级选择浮窗，选分类即定收支
 * - 底部编辑坞零挤压 3 层布局：实时分色合计 + 主按钮、宽敞当前行编辑卡、内置 4×4 计算键盘（兼容 0 位小数币种与待求值提示）
 */
import { Stack, usePreventRemove, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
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
import { formatRelativeDateLabel } from '../src/shared/date/date';
import { hapticLight, hapticSelection } from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { ConfirmDialog } from '../src/shared/ui/ConfirmDialog';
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

  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const [allowLeave, setAllowLeave] = useState(false);
  const repeatLeaveRef = useRef<(() => void) | null>(null);

  usePreventRemove(batch.hasUnsavedChanges && !batch.saving && !allowLeave, ({ repeat }) => {
    batch.dismissSystemKeyboard();
    repeatLeaveRef.current = repeat;
    setLeavePromptOpen(true);
  });

  // 确认放弃后先提交 allowLeave=true 解除返回拦截，再在下一帧安全调用 repeat() 放行退出
  useEffect(() => {
    if (!allowLeave) {
      return;
    }
    const repeat = repeatLeaveRef.current;
    repeatLeaveRef.current = null;
    repeat?.();
  }, [allowLeave]);

  const headerDateLabel = formatRelativeDateLabel(batch.occurredOn);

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
              accessibilityLabel={`选择默认记账日期，当前 ${headerDateLabel}`}
              onPress={() => {
                batch.dismissSystemKeyboard();
                hapticLight();
                batch.setDateTarget('default');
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
                {headerDateLabel}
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
            defaultDate={batch.occurredOn}
            baseCurrency={batch.baseCurrency}
            quickItems={batch.quickItems}
            rows={batch.rows}
            activeId={batch.activeId}
            errorRowId={batch.errorRowId}
            canClearAll={batch.canClearAll}
            categories={batch.categories}
            catById={batch.catById}
            accNameMap={batch.accNameMap}
            accCurrencyMap={batch.accCurrencyMap}
            onAppendFromQuick={batch.appendFromQuick}
            onRequestClearAll={() => {
              batch.dismissSystemKeyboard();
              hapticLight();
              batch.setConfirmClearOpen(true);
            }}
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
          deletedUndo={batch.deletedUndo}
          stats={batch.stats}
          hasMixedCurrency={batch.hasMixedCurrency}
          saving={batch.saving}
          activeRow={batch.activeRow}
          activeIndex={batch.activeIndex}
          activeRowDate={batch.activeRowDate}
          activeHasCustomDate={batch.activeHasCustomDate}
          activeCategory={batch.activeCategory}
          activeCategoryLabel={batch.activeCategoryLabel}
          activeAccountName={batch.activeAccountName}
          activeCurrency={batch.activeCurrency}
          baseCurrency={batch.baseCurrency}
          noteFocused={batch.noteFocused}
          noteInputRef={noteInputRef}
          onUndoDelete={batch.undoRemoveRow}
          onSubmitBatch={() => void batch.handleSubmitBatch()}
          onOpenRowDatePicker={() => {
            batch.dismissSystemKeyboard();
            hapticLight();
            batch.setDateTarget('row');
          }}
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
        visible={batch.dateTarget !== null}
        selectedDate={batch.dateTarget === 'row' ? batch.activeRowDate : batch.occurredOn}
        onSelect={batch.handleSelectDate}
        onClose={() => batch.setDateTarget(null)}
      />

      <ConfirmDialog
        visible={batch.confirmClearOpen}
        title="清空全部草稿"
        message="将清空当前所有未入账的行并重置为一条空行。"
        icon="trash-outline"
        tone="destructive"
        confirmLabel="清空"
        cancelLabel="取消"
        onCancel={() => batch.setConfirmClearOpen(false)}
        onConfirm={batch.confirmClearAll}
      />

      <ConfirmDialog
        visible={leavePromptOpen}
        title="放弃未入账的草稿？"
        message={`当前有 ${batch.nonEmptyCount} 行尚未入账的内容，返回后将不会保留。`}
        icon="alert-circle-outline"
        tone="warning"
        confirmLabel="放弃返回"
        cancelLabel="继续编辑"
        onCancel={() => {
          repeatLeaveRef.current = null;
          setLeavePromptOpen(false);
        }}
        onConfirm={() => {
          setLeavePromptOpen(false);
          setAllowLeave(true);
        }}
      />
    </SafeScreen>
  );
}
