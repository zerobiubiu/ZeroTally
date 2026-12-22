/**
 * 约束简报（Workflow B / C）：
 * - 独立信用还款全屏模态页：
 *   上方为精简目标账单卡（含还款后预览与跨币种汇率）+ 分段模式/两行切期条 + 「本次还款 / 手续费」内联双输入卡（默认「无手续费」，无二级弹窗，无重复付款账户行）；
 * - 底部完全复用与「记一笔」一致的 RecordKeypad（左备注右当前聚焦金额 + 横滑付款账户条支持上滑 Dock Bloom 展开 + 右侧日期按钮 + 4×4 计算键盘）。
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExchangeRateSheet } from '../src/features/currency';
import { useSecurity } from '../src/features/security/security-context';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { DeleteTransactionDialog } from '../src/features/transactions/components/DeleteTransactionDialog';
import { RecordKeypad } from '../src/features/transactions/components/RecordKeypad';
import { DIRECT_REPAYMENT_OPTION_ID } from '../src/features/transactions/components/repayment-bootstrap';
import { RepaymentBillCard } from '../src/features/transactions/components/RepaymentBillCard';
import { RepaymentInputsCard } from '../src/features/transactions/components/RepaymentInputsCard';
import { useRepaymentForm } from '../src/features/transactions/components/useRepaymentForm';
import { hapticLight } from '../src/shared/haptics/haptics';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { Button } from '../src/shared/ui/Button';
import { EmptyState } from '../src/shared/ui/EmptyState';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useSheetDismissGesture } from '../src/shared/ui/use-sheet-dismiss-gesture';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function RepaymentScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{
    id?: string | string[];
    liabilityAccountId?: string | string[];
    statementDate?: string | string[];
  }>();

  const form = useRepaymentForm({
    editId: firstParam(params.id),
    paramLiabilityId: firstParam(params.liabilityAccountId),
    paramStatementDate: firstParam(params.statementDate),
    onComplete: () => router.back(),
  });

  const [keypadExpanded, setKeypadExpanded] = useState(false);
  const keypadCloseRef = useRef<(() => void) | null>(null);
  const { sheetTranslateY, backdropOpacity, sheetDismissPan, finishSwipeDismiss } =
    useSheetDismissGesture(() => router.back(), !keypadExpanded);

  const topInset =
    Platform.OS === 'android'
      ? Math.max(insets.top, RNStatusBar.currentHeight ?? 0)
      : insets.top;

  const isEditingFee = form.activeInput === 'fee' && !form.isDirectRepayment && Boolean(form.selectedSourceAccount);

  return (
    <View style={styles.dismissContainer}>
      <Stack.Screen options={{ headerShown: false }} />

      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: theme.colors.scrim, opacity: backdropOpacity },
        ]}
      />

      <Animated.View
        style={[
          styles.sheetPage,
          {
            backgroundColor: theme.colors.surfaceGrouped,
            transform: [{ translateY: sheetTranslateY }],
          },
        ]}
      >
        <SafeScreen
          edges={['top', 'left', 'right']}
          topBackgroundColor={theme.colors.surfaceRaised}
        >
          <KeyboardAvoidingView
            style={styles.flex}
            behavior="padding"
            keyboardVerticalOffset={topInset}
          >
            <View style={styles.upperInteractiveArea}>
              {/* 顶栏（唯一承载整页下滑关闭手势，避免与滚动和账户展开争抢） */}
              <GestureDetector gesture={sheetDismissPan}>
                <View
                  style={{
                    backgroundColor: theme.colors.surfaceRaised,
                    borderBottomColor: theme.colors.border,
                    borderBottomWidth: theme.borderWidth.hairline,
                  }}
                >
                  <View style={styles.dragIndicatorRow}>
                    <View
                      style={[
                        styles.dragIndicatorBar,
                        {
                          backgroundColor: theme.colors.borderStrong,
                          borderRadius: theme.radius.full,
                        },
                      ]}
                    />
                  </View>

                  <View style={[styles.topBar, { paddingHorizontal: theme.spacing.sm }]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="关闭"
                      onPress={() => finishSwipeDismiss(0, 1400)}
                      hitSlop={8}
                      style={({ pressed }) => [
                        styles.topIconBtn,
                        pressed && { opacity: theme.opacity.pressed },
                      ]}
                    >
                      <AppIcon name="close" size={24} color={theme.colors.text} />
                    </Pressable>

                    <Text
                      numberOfLines={1}
                      style={{
                        color: theme.colors.text,
                        fontSize: theme.fontSize.lg,
                        fontWeight: theme.fontWeight.semibold,
                      }}
                    >
                      {form.isEditing ? '编辑还款' : '信用还款'}
                    </Text>

                    {form.isEditing ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="删除还款记录"
                        onPress={form.handleOpenDelete}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.topIconBtn,
                          pressed && { opacity: theme.opacity.pressed },
                        ]}
                      >
                        <AppIcon name="trash-outline" size={21} color={theme.colors.expense} />
                      </Pressable>
                    ) : (
                      <View style={styles.topIconBtn} />
                    )}
                  </View>
                </View>
              </GestureDetector>

              <ScrollView
                style={[styles.flex, { backgroundColor: theme.colors.surfaceGrouped }]}
                contentContainerStyle={[
                  contentContainerLayoutStyle(contentLayout),
                  styles.scrollContent,
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {form.loading ? (
                  <View style={styles.stateCenter}>
                    <ActivityIndicator size="small" color={theme.colors.action} />
                  </View>
                ) : !form.hasTarget ? (
                  <View style={styles.stateCenter}>
                    <EmptyState
                      icon="card-outline"
                      title="未找到目标信用账户"
                      description="请返回账户详情重新发起还款"
                    />
                    <Button
                      label="返回"
                      variant="secondary"
                      onPress={() => router.back()}
                      style={styles.emptyBackBtn}
                    />
                  </View>
                ) : (
                  <>
                    <RepaymentBillCard
                      liabilityAccount={form.liabilityAccount}
                      liabilityName={form.liabilityName}
                      liabilityCurrency={form.liabilityCurrency}
                      sourceCurrency={form.sourceCurrency}
                      liabilityCurrentBal={form.liabilityCurrentBal}
                      liabilityProjectedBal={form.liabilityProjectedBal}
                      willFullyClearDebt={form.willFullyClearDebt}
                      effectivePreviewCents={form.effectivePreviewCents}
                      isCrossCurrency={form.isCrossCurrency}
                      hasSourceAccount={Boolean(form.selectedSourceAccount)}
                      rateHint={form.rateHint}
                      resolvedCrossRate={form.resolvedCrossRate}
                      sourceDeductionCents={form.effectiveSourceDeductionCents}
                      isEditing={form.isEditing}
                      hasBillingCycles={form.hasBillingCycles}
                      repayMode={form.repayMode}
                      selectedCycle={form.selectedCycle}
                      canGoPrevCycle={form.canGoPrevCycle}
                      canGoNextCycle={form.canGoNextCycle}
                      amountsHidden={amountsHidden}
                      onSelectRepayMode={form.handleSelectRepayMode}
                      onShiftSelectedCycle={form.handleShiftSelectedCycle}
                      onPressRate={() => {
                        hapticLight();
                        form.setRateSheetOpen(true);
                      }}
                    />

                    <RepaymentInputsCard
                      isDirectRepayment={form.isDirectRepayment}
                      hasSourceAccount={Boolean(form.selectedSourceAccount)}
                      activeInput={isEditingFee ? 'fee' : 'amount'}
                      liabilityCurrency={form.liabilityCurrency}
                      sourceCurrency={form.sourceCurrency}
                      amountExpr={form.amountExpr}
                      amountPlaceholder={form.amountPlaceholder}
                      emptyAmountHint={form.emptyAmountHint}
                      pendingOp={form.pendingOp}
                      evaluatedTypedCents={form.evaluatedTypedCents}
                      feeInput={form.feeInput}
                      feePendingOp={form.feePendingOp}
                      evaluatedFeeCents={form.evaluatedFeeCents}
                      onFocusInput={form.handleFocusInput}
                      onClearAmount={form.handleClearAmount}
                      onClearFee={form.handleClearFee}
                    />
                  </>
                )}
              </ScrollView>

              {keypadExpanded ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="收起账户选择"
                  onPress={() => keypadCloseRef.current?.()}
                  style={[StyleSheet.absoluteFill, styles.stageOverlay]}
                />
              ) : null}
            </View>

            {/* 与「记一笔」完全一致的键盘区：当前输入绑定至「本次还款」或「手续费」 */}
            {!form.loading && form.hasTarget ? (
              <RecordKeypad
                txType="repayment"
                amountExpr={isEditingFee ? form.feeInput : form.amountExpr}
                amountPlaceholder={isEditingFee ? form.feePlaceholder : form.amountPlaceholder}
                currency={isEditingFee ? form.sourceCurrency : form.liabilityCurrency}
                rateHint={isEditingFee ? null : form.rateHint}
                onPressRate={
                  isEditingFee || !form.rateHint ? undefined : () => form.setRateSheetOpen(true)
                }
                emptyAmountHint={isEditingFee ? '留空无手续费' : form.emptyAmountHint}
                note={form.note}
                onChangeNote={form.setNote}
                onPressKey={isEditingFee ? form.handlePressFeeKey : form.handlePressKey}
                onLongPressBackspace={isEditingFee ? form.handleClearFee : form.handleClearAmount}
                onClearAmount={isEditingFee ? form.handleClearFee : form.handleClearAmount}
                onSave={() => void form.handleSave()}
                isEditing={form.isEditing}
                saving={form.saving}
                disabled={form.keypadDisabled}
                accounts={form.orderedAssetAccounts}
                leadingAccountOption={{
                  id: DIRECT_REPAYMENT_OPTION_ID,
                  label: '无账户支出',
                  caption: '仅减欠款',
                }}
                selectedAccountId={form.selectedSourceId}
                onSelectAccount={form.handleSelectSourceAccount}
                occurredOn={form.occurredOn}
                onPressDate={() => {
                  hapticLight();
                  form.setDateSheetOpen(true);
                }}
                selectedCategoryLabel={
                  isEditingFee
                    ? '正在输入手续费'
                    : form.isDirectRepayment
                      ? '直接还款'
                      : '付款账户还款'
                }
                formError={form.formError}
                notePlaceholder="账单还款、提前结清等..."
                noteAccessibilityLabel="还款备注"
                forceClearSecondary
                saveAccessibilityLabel={form.isEditing ? '保存还款修改' : '保存还款'}
                onExpansionVisibilityChange={setKeypadExpanded}
                externalCloseRef={keypadCloseRef}
              />
            ) : null}
          </KeyboardAvoidingView>
        </SafeScreen>
      </Animated.View>

      <DatePickerSheet
        visible={form.dateSheetOpen}
        selectedDate={form.occurredOn}
        onSelect={(iso) => form.setOccurredOn(iso)}
        onClose={() => form.setDateSheetOpen(false)}
      />

      <DeleteTransactionDialog
        item={form.deleteDialogOpen ? form.editingItem : null}
        loading={form.deleting}
        error={form.deleteError}
        onCancel={() => {
          if (!form.deleting) {
            form.setDeleteDialogOpen(false);
            form.setDeleteError(null);
          }
        }}
        onConfirm={() => void form.handleConfirmDelete()}
      />

      <ExchangeRateSheet
        visible={form.rateSheetOpen}
        fromCurrency={form.liabilityCurrency}
        toCurrency={form.sourceCurrency}
        initialRate={form.resolvedCrossRate ?? 1}
        title="修改还款汇率"
        description={`1 ${form.liabilityCurrency} 兑换 ${form.sourceCurrency}，保存后按该汇率换算付款账户扣款金额`}
        onClose={() => form.setRateSheetOpen(false)}
        onSave={form.handleSaveExchangeRate}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dismissContainer: { flex: 1, backgroundColor: 'transparent' },
  sheetPage: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  upperInteractiveArea: { flex: 1, minHeight: 0, position: 'relative' },
  stageOverlay: { zIndex: 3, backgroundColor: 'transparent' },
  dragIndicatorRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 5,
    paddingBottom: 1,
  },
  dragIndicatorBar: { width: 34, height: 4 },
  topBar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  stateCenter: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  emptyBackBtn: {
    minWidth: 120,
  },
});
