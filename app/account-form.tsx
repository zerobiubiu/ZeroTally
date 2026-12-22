/**
 * 约束简报（Workflow B / C）：
 * - 视觉层级：柔和浅灰画布（surfaceGrouped）配纯白无描边卡片（圆角 14px，内部控件 10px），卡片内部采用缩进极浅分割线（divider）
 * - 模块权重由重到轻：顶部模板类型条（六选，创建后锁定）+ 子类型条 → 核心信息卡（左嵌 40×40 可换图标徽章 + 名称、大号等宽初始余额聚焦态、单行备注）→ 账户信息平铺双列压缩卡（全模板可填）+ 模板专属信息卡（信用卡账期 / 欠款借出利息与提醒 / 固定存款）→ 单行平铺三项可勾选属性胶囊（净资产 ⊆ 总资产联动）→ 贴底主保存按钮（唯一保存入口）
 * - 零业务破坏：完全沿用既有接口字段、默认值、类型驱动性质与校验规则；编辑态兼容全部字段回显与底部账户管理（归档 / 恢复 / 三重确认删除）
 * - 新建态账户名称智能默认：默认名（手动切换过的图标显示名 > 当前类型 label）仅作「账户名称：xx」占位提示不写入输入框，空输入保存直接落默认名；编辑态回显与空名校验保持现状
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import { KeyboardAvoidingView, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { AccountCurrencyPickerSheet } from '../src/features/accounts/components/AccountCurrencyPickerSheet';
import { AccountDeleteFlow } from '../src/features/accounts/components/AccountDeleteFlow';
import { AccountFormBankInfoCard } from '../src/features/accounts/components/AccountFormBankInfoCard';
import { AccountFormCoreSection } from '../src/features/accounts/components/AccountFormCoreSection';
import {
  AccountFormFlagsRow,
  AccountFormFooterBar,
  AccountFormManageSection,
} from '../src/features/accounts/components/AccountFormFooterAndManage';
import { accountFormStyles as styles } from '../src/features/accounts/components/AccountFormStyles';
import { AccountFormTemplateCards } from '../src/features/accounts/components/AccountFormTemplateCards';
import { AccountIconPickerSheet } from '../src/features/accounts/components/AccountIconPickerSheet';
import { useAccountForm } from '../src/features/accounts/components/useAccountForm';
import { useSecurity } from '../src/features/security/security-context';
import { DatePickerSheet } from '../src/features/transactions/components/DatePickerSheet';
import { getTodayIsoDate } from '../src/shared/date/date';
import { contentContainerLayoutStyle } from '../src/shared/layout/content-width-rules';
import { useContentWidth } from '../src/shared/layout/use-content-width';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AccountFormScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const contentLayout = useContentWidth();
  const router = useRouter();
  const { db, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const editId = firstParam(params.id);

  const handleExitBack = useCallback(() => {
    router.back();
  }, [router]);

  const handleExitDeleted = useCallback(() => {
    // 越过「编辑」与刚被删账户的「详情」两层，分别精准退回资产页或已归档列表页
    if (router.canDismiss()) {
      router.dismiss(2);
    } else {
      router.replace('/(tabs)/assets');
    }
  }, [router]);

  const form = useAccountForm({
    db,
    editId,
    notifyChange,
    onExitBack: handleExitBack,
    onExitDeleted: handleExitDeleted,
  });

  const selectedDateValue =
    (form.datePickerTarget === 'openedOn'
      ? form.openedOn
      : form.datePickerTarget === 'interestStart'
        ? form.interestStartDate
        : form.depositStartDate) || getTodayIsoDate();

  return (
    <SafeScreen
      edges={['left', 'right']}
      style={{ backgroundColor: theme.colors.surfaceGrouped }}
    >
      <Stack.Screen
        options={{
          title: form.isEditing ? '编辑账户' : '新增账户',
        }}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior="padding"
        keyboardVerticalOffset={insets.top + 56}
      >
        <ScrollView
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.scrollContent, contentContainerLayoutStyle(contentLayout)]}
        >
          <AccountFormCoreSection
            isEditing={form.isEditing}
            templateType={form.templateType}
            category={form.category}
            visibleCategoryMetas={form.visibleCategoryMetas}
            onSelectTemplate={form.handleSelectTemplate}
            onSelectCategory={form.handleSelectCategory}
            icon={form.icon}
            isFullColorBrandIcon={form.isFullColorBrandIcon}
            onOpenIconPicker={() => form.setIconPickerOpen(true)}
            name={form.name}
            onChangeName={(text) => {
              form.setName(text);
              if (form.formError) {
                form.setFormError(null);
              }
            }}
            isLiability={form.isLiability}
            defaultAccountName={form.defaultAccountName}
            initialInput={form.initialInput}
            onChangeInitialInput={(text) => {
              form.setInitialInput(text);
              if (form.formError) {
                form.setFormError(null);
              }
            }}
            amountFocused={form.amountFocused}
            onAmountFocusChange={form.setAmountFocused}
            editBalanceInfo={form.editBalanceInfo}
            amountsHidden={amountsHidden}
            currency={form.currency}
            currencyLocked={form.currencyLocked}
            currencyLockReason={form.currencyLockReason}
            onOpenCurrencyPicker={() => form.setCurrencyPickerOpen(true)}
            note={form.note}
            onChangeNote={form.setNote}
          />

          <AccountFormBankInfoCard
            isEditing={form.isEditing}
            cardNumber={form.cardNumber}
            onChangeCardNumber={form.setCardNumber}
            bankName={form.bankName}
            onChangeBankName={form.setBankName}
            openedOn={form.openedOn}
            onOpenOpenedOnPicker={() => form.openDatePicker('openedOn')}
            onClearOpenedOn={() => form.setOpenedOn('')}
            bankBranch={form.bankBranch}
            onChangeBankBranch={form.setBankBranch}
            counterparty={form.counterparty}
            onChangeCounterparty={form.setCounterparty}
          />

          <AccountFormTemplateCards
            templateType={form.templateType}
            currency={form.currency}
            isCreditTemplate={form.isCreditTemplate}
            isDebtOrLent={form.isDebtOrLent}
            isInvestmentTemplate={form.isInvestmentTemplate}
            hasFixedDepositReady={form.hasFixedDepositReady}
            showDueReminder={form.showDueReminder}
            dueDayLabel={form.dueDayLabel}
            statementDay={form.statementDay}
            onChangeStatementDay={form.setStatementDay}
            statementDayRule={form.statementDayRule}
            onChangeStatementDayRule={form.setStatementDayRule}
            repaymentDay={form.repaymentDay}
            onChangeRepaymentDay={(cleaned) => {
              form.setRepaymentDay(cleaned);
              if (!cleaned) {
                form.setReminderDaysBefore(0);
              }
            }}
            creditLimitInput={form.creditLimitInput}
            onChangeCreditLimitInput={form.setCreditLimitInput}
            interestRateInput={form.interestRateInput}
            onChangeInterestRateInput={form.setInterestRateInput}
            interestStartDate={form.interestStartDate}
            onOpenInterestStartPicker={() => form.openDatePicker('interestStart')}
            onClearInterestStartDate={() => form.setInterestStartDate('')}
            depositTermInput={form.depositTermInput}
            onChangeDepositTermInput={form.setDepositTermInput}
            depositStartDate={form.depositStartDate}
            onOpenDepositStartPicker={() => form.openDatePicker('depositStart')}
            onClearDepositStartDate={() => {
              form.setDepositStartDate('');
              form.setReminderDaysBefore(0);
            }}
            reminderDaysBefore={form.reminderDaysBefore}
            onSelectReminderDays={(days) => void form.handleSelectReminderDays(days)}
          />

          <AccountFormFlagsRow flags={form.checkableFlags} />

          {form.isEditing && form.loadedAccount ? (
            <AccountFormManageSection
              account={form.loadedAccount}
              restoreLoading={form.restoreLoading}
              manageError={form.manageError}
              onPressArchiveOrRestore={() => {
                if (form.loadedAccount?.isArchived) {
                  void form.handleRestore();
                } else {
                  void form.handleArchive();
                }
              }}
              onPressDelete={() => {
                form.setManageError(null);
                form.setDeleteFlowOpen(true);
              }}
            />
          ) : null}
        </ScrollView>

        <AccountFormFooterBar
          bottomInset={insets.bottom}
          formError={form.formError}
          saving={form.saving}
          saveDisabled={form.saveDisabled}
          onSave={() => void form.handleSave()}
        />
      </KeyboardAvoidingView>

      <AccountIconPickerSheet
        visible={form.iconPickerOpen}
        selectedIcon={form.icon}
        onSelect={form.handleSelectIcon}
        onClose={() => form.setIconPickerOpen(false)}
      />

      <AccountCurrencyPickerSheet
        visible={form.currencyPickerOpen}
        selectedCurrency={form.currency}
        onSelect={(nextCurrency) => {
          form.handleSelectCurrency(nextCurrency);
          form.setCurrencyPickerOpen(false);
        }}
        onClose={() => form.setCurrencyPickerOpen(false)}
      />

      <DatePickerSheet
        visible={form.datePickerOpen}
        selectedDate={selectedDateValue}
        onSelect={form.handleSelectDate}
        onClose={() => form.setDatePickerOpen(false)}
      />

      {form.deleteFlowOpen && form.loadedAccount ? (
        <AccountDeleteFlow
          account={form.loadedAccount}
          transactionCount={form.txCount}
          onClose={() => form.setDeleteFlowOpen(false)}
          onArchive={form.handleArchiveAccountForDeleteFlow}
          onDelete={form.handleDeleteAccount}
          onArchived={() => {
            form.setDeleteFlowOpen(false);
            router.back();
          }}
          onDeleted={form.handleDeletedExit}
        />
      ) : null}
    </SafeScreen>
  );
}
