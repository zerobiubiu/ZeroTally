/**
 * 约束简报（Workflow B / C）：
 * - 页面结构：顶栏标题 + 右上角双按钮（看板 / 编辑）+ 紧凑账户大卡（左上 Logo/名称、右上无按钮感「账户信息 ›」直达二级页、余额、信用账期可滑动/点击进账期详情页、动作行：信用有欠款主色「还款」+ 次级「平账」，其余为「平账」）+ 下方直排按日分组流水
 * - 首要动作：底部悬浮主按钮不因信用还款被挤占——credit / 资金 / 理财 / 储值恒为「记一笔」（仅 debt=「转账还款」、lent=「转账收款」）；向上滑动查询历史流水时主按钮自动收起隐藏
 * - 吸顶收起：向上滑动至大卡片离屏时，顶部平滑过渡浮现紧凑吸顶小卡片（信用有欠款柔和「还款」+ 主色「记一笔」，点按余额区回到顶部展开大卡片），不改动 ScrollView 内容高度杜绝抖动
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { AccountDetailHeroCard } from '../src/features/accounts/components/AccountDetailHeroCard';
import {
  AccountDetailFloatingCta,
  AccountDetailMiniCard,
} from '../src/features/accounts/components/AccountDetailOverlays';
import { accountDetailStyles as styles } from '../src/features/accounts/components/AccountDetailStyles';
import { AccountDetailTransactionsSection } from '../src/features/accounts/components/AccountDetailTransactionsSection';
import { SettleBalanceSheet } from '../src/features/accounts/components/SettleBalanceSheet';
import { useAccountDetail } from '../src/features/accounts/components/useAccountDetail';
import { describeAccountBalance, getAccountCategoryMeta } from '../src/features/accounts/rules';
import { nextDueDate } from '../src/features/accounts/rules/due-reminder-rules';
import {
  computeDailySimpleInterestCents,
  computeDepositInterestCents,
  depositMaturityDate,
  isFixedDeposit,
} from '../src/features/accounts/rules/interest-rules';
import { CategoryPickerView } from '../src/features/categories/components/CategoryPickerView';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { useTransactionListInteractions } from '../src/features/transactions/components/useTransactionListInteractions';
import { hapticLight } from '../src/shared/haptics/haptics';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { isFullColorBrandIconName } from '../src/shared/ui/brand-icons';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AccountDetailScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision, notifyChange } = useDatabase();
  const { amountsHidden } = useSecurity();
  const interactions = useTransactionListInteractions();

  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const accountId = firstParam(params.id) ?? '';

  const scrollViewRef = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const detail = useAccountDetail({ db, accountId, revision, notifyChange, scrollViewRef });

  if (detail.loadingAccount) {
    return (
      <SafeScreen edges={['left', 'right']}>
        <Stack.Screen options={{ title: '账户详情' }} />
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      </SafeScreen>
    );
  }

  if (!detail.account) {
    return (
      <SafeScreen edges={['left', 'right']}>
        <Stack.Screen options={{ title: '账户详情' }} />
        <View style={styles.center}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.base }}>
            账户不存在
          </Text>
        </View>
      </SafeScreen>
    );
  }

  const account = detail.account;
  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);
  const maskedBalanceText = maskSensitiveAmount(balanceInfo.amountText, amountsHidden);
  const isCreditWithDebt =
    account.templateType === 'credit' && !account.isArchived && account.balanceCents < 0;
  const isDebtWithDebt =
    account.templateType === 'debt' && !account.isArchived && account.balanceCents < 0;
  const isLentWithReceivable =
    account.templateType === 'lent' && !account.isArchived && account.balanceCents > 0;
  // 欠款待还 / 借出待收时，即使关闭「记账时可选」也保留转账还/收主按钮；信用账户大卡与吸顶小卡均以主色呈现「还款」，底部悬浮槽位与可选吸顶小卡保留「记一笔」
  const showFloatingRecord =
    !account.isArchived && (isDebtWithDebt || isLentWithReceivable || account.isSelectable);
  const isFullColorBrand = isFullColorBrandIconName(account.icon);
  const isDebtOrLent = account.templateType === 'debt' || account.templateType === 'lent';
  const fixedDeposit =
    account.templateType === 'investment' &&
    isFixedDeposit({
      depositTermMonths: account.depositTermMonths,
      depositStartDate: account.depositStartDate,
      interestRateBp: account.interestRateBp,
    });
  const dailyInterestCents =
    isDebtOrLent && detail.activeLedger
      ? computeDailySimpleInterestCents({
          balanceCents: account.balanceCents,
          kind: account.templateType === 'debt' ? 'debt' : 'lent',
          flows: detail.activeLedger.flows,
          interestRateBp: account.interestRateBp,
          interestStartDate: account.interestStartDate,
          asOfIso: detail.todayIso,
        })
      : 0;
  const depositInterestCents = fixedDeposit
    ? computeDepositInterestCents({
        principalCents: account.balanceCents,
        interestRateBp: account.interestRateBp,
        depositTermMonths: account.depositTermMonths,
      })
    : 0;
  const maturityDate =
    fixedDeposit && account.depositStartDate && account.depositTermMonths
      ? depositMaturityDate(account.depositStartDate, account.depositTermMonths)
      : null;
  const accruedInterestCents = fixedDeposit ? depositInterestCents : dailyInterestCents;
  /** 利息计入余额：debt 欠款更负、lent / 固定存款余额更正，走平账通道（默认仅调余额并顺延起息日，可按需勾选生成记录） */
  const interestTargetCents =
    account.templateType === 'debt'
      ? account.balanceCents - accruedInterestCents
      : account.balanceCents + accruedInterestCents;
  const nextDue =
    account.repaymentDay !== null && isDebtOrLent
      ? nextDueDate(account.repaymentDay, detail.todayIso)
      : null;
  const depositMatured = maturityDate !== null && maturityDate <= detail.todayIso;
  const showParties =
    detail.activeLedger !== null && detail.activeLedger.parties.some((item) => item.counterparty);

  const metaParts = [categoryMeta.label];
  if (!account.includeInTotalAssets) {
    metaParts.push('不计入统计');
  } else if (!account.includeInNetWorth) {
    metaParts.push('不计入净资产');
  }
  if (!account.isSelectable && !account.isArchived) {
    metaParts.push('不可选');
  }
  if (account.isArchived) {
    metaParts.push('已归档');
  }

  const miniCardOpacity = detail.scrollY.interpolate({
    inputRange: [detail.collapseRange.startY, detail.collapseRange.endY],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const miniCardTranslateY = detail.scrollY.interpolate({
    inputRange: [detail.collapseRange.startY, detail.collapseRange.endY],
    outputRange: [-14, 0],
    extrapolate: 'clamp',
  });
  const heroCardOpacity = detail.scrollY.interpolate({
    inputRange: [Math.max(0, detail.collapseRange.startY - 24), detail.collapseRange.endY],
    outputRange: [1, 0.35],
    extrapolate: 'clamp',
  });

  const handleOpenRepayment = (statementDate?: string) => {
    hapticLight();
    router.push({
      pathname: '/repayment',
      params: statementDate
        ? { liabilityAccountId: account.id, statementDate }
        : { liabilityAccountId: account.id },
    });
  };

  const handleOpenRecord = () => {
    hapticLight();
    // debt / lent 虚拟账户只可转账：主 CTA 直达转账预填本账户
    if (isDebtOrLent) {
      router.push({ pathname: '/record', params: { accountId: account.id, type: 'transfer' } });
      return;
    }
    router.push({ pathname: '/record', params: { accountId: account.id } });
  };

  // 信用与资产账户（未归档且记账可选）吸顶小卡以「记一笔」替代「平账」
  const miniCardShowsRecord = !isDebtOrLent && !account.isArchived && account.isSelectable;

  // 底部悬浮按钮：信用账户始终保留「记一笔」不被还款占用，欠款/借出虚拟账户固定为转账还/收
  const floatingCta =
    account.templateType === 'debt'
      ? { label: '转账还款', icon: 'swap-horizontal-outline', onPress: handleOpenRecord }
      : account.templateType === 'lent'
        ? { label: '转账收款', icon: 'swap-horizontal-outline', onPress: handleOpenRecord }
        : { label: '记一笔', icon: 'add', onPress: handleOpenRecord };

  // 当吸顶小卡展示与底部悬浮按钮同功能的入口（信用/资产吸顶「记一笔」、欠款/借出吸顶「转账还/收」）时抑制底部 FAB，避免同功能双按钮
  const miniCardSuppressesFab = miniCardShowsRecord || isDebtWithDebt || isLentWithReceivable;
  const shouldShowBottomFab =
    showFloatingRecord && !(detail.miniCardInteractive && miniCardSuppressesFab);

  return (
    <SafeScreen edges={['left', 'right']}>
      <Stack.Screen
        options={{
          title: account.name,
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="账户对账"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  router.push({
                    pathname: '/reconciliation',
                    params: { accountId: account.id },
                  });
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="scale-outline" size={22} color={theme.colors.action} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="账户看板"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  router.push({
                    pathname: '/account-dashboard',
                    params: { accountId: account.id },
                  });
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="bar-chart-outline" size={22} color={theme.colors.action} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="编辑账户"
                hitSlop={8}
                onPress={() => {
                  hapticLight();
                  router.push({ pathname: '/account-form', params: { id: account.id } });
                }}
                style={({ pressed }) => [
                  styles.headerBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="create-outline" size={22} color={theme.colors.action} />
              </Pressable>
            </View>
          ),
        }}
      />

      <View style={styles.rootWrap}>
        <Animated.ScrollView
          ref={scrollViewRef}
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScrollBeginDrag={interactions.closeAllSwipes}
          onScroll={detail.onAnimatedScroll}
          onLayout={(e) => detail.handleScrollViewportLayout(e.nativeEvent.layout.height)}
          onContentSizeChange={(_, h) => detail.handleScrollContentSizeChange(h)}
          contentContainerStyle={{
            padding: theme.spacing.lg,
            paddingBottom:
              Math.max(insets.bottom, theme.spacing.lg) +
              (showFloatingRecord ? 88 : theme.spacing.xl),
          }}
        >
          <AccountDetailHeroCard
            account={account}
            balanceInfo={balanceInfo}
            maskedBalanceText={maskedBalanceText}
            metaParts={metaParts}
            isFullColorBrand={isFullColorBrand}
            isCreditWithDebt={isCreditWithDebt}
            isCreditWithCycle={detail.isCreditWithCycle}
            isDebtOrLent={isDebtOrLent}
            fixedDeposit={fixedDeposit}
            dailyInterestCents={dailyInterestCents}
            depositInterestCents={depositInterestCents}
            maturityDate={maturityDate}
            depositMatured={depositMatured}
            interestTargetCents={interestTargetCents}
            nextDue={nextDue}
            activeLedger={detail.activeLedger}
            showParties={showParties}
            cycles={detail.cycles}
            viewedCycle={detail.viewedCycle}
            resolvedStatementDate={detail.resolvedStatementDate}
            todayIso={detail.todayIso}
            amountsHidden={amountsHidden}
            copiedField={detail.copiedField}
            heroCardOpacity={heroCardOpacity}
            cycleTranslateX={detail.cycleTranslateX}
            cyclePanGesture={detail.cyclePanGesture}
            onHeroLayout={detail.handleHeroLayout}
            onCopy={detail.handleCopy}
            onOpenAccountInfo={() =>
              router.push({ pathname: '/account-info', params: { id: account.id } })
            }
            onOpenCreditCycleDetail={(statementDate) =>
              router.push({
                pathname: '/credit-cycle-detail',
                params: { accountId: account.id, statementDate },
              })
            }
            onShiftCycle={detail.handleShiftCycle}
            onOpenRepayment={() => handleOpenRepayment()}
            onOpenSettle={detail.handleOpenSettle}
          />

          <AccountDetailTransactionsSection
            accountId={account.id}
            transactionCount={detail.transactions.length}
            sections={detail.sections}
            balanceDays={detail.balanceDays}
            todayIso={detail.todayIso}
            showYearInSections={detail.showYearInSections}
            amountsHidden={amountsHidden}
            hasMoreTx={detail.hasMoreTx}
            loadingMoreTx={detail.loadingMoreTx}
            interactions={interactions}
            onToggleDayBalance={detail.toggleDayBalance}
          />
        </Animated.ScrollView>

        <AccountDetailMiniCard
          account={account}
          balanceInfo={balanceInfo}
          maskedBalanceText={maskedBalanceText}
          isFullColorBrand={isFullColorBrand}
          isCreditWithDebt={isCreditWithDebt}
          isDebtWithDebt={isDebtWithDebt}
          isLentWithReceivable={isLentWithReceivable}
          miniCardShowsRecord={miniCardShowsRecord}
          interactive={detail.miniCardInteractive}
          opacity={miniCardOpacity}
          translateY={miniCardTranslateY}
          onExpandHeroCard={detail.handleExpandHeroCard}
          onOpenRepayment={() => handleOpenRepayment()}
          onOpenRecord={handleOpenRecord}
          onOpenSettle={() => detail.handleOpenSettle()}
        />

        {shouldShowBottomFab ? (
          <AccountDetailFloatingCta
            accountName={account.name}
            label={floatingCta.label}
            icon={floatingCta.icon}
            bottomInset={insets.bottom}
            fabVisible={detail.fabVisible}
            fabAnim={detail.fabAnim}
            onPress={floatingCta.onPress}
          />
        ) : null}
      </View>

      <SettleBalanceSheet
        visible={detail.settleOpen && !account.isArchived}
        account={account}
        categories={detail.categories}
        rememberedIncomeCategoryId={detail.settleMemory.incomeCategoryId}
        rememberedExpenseCategoryId={detail.settleMemory.expenseCategoryId}
        onRememberCategory={detail.handleRememberSettleCategory}
        renderCategoryPicker={({ type, selectedCategoryId, onConfirm, onBack }) => (
          <CategoryPickerView
            type={type}
            categories={detail.categories}
            selectedCategoryId={selectedCategoryId}
            title={type === 'income' ? '选择平账收入分类' : '选择平账支出分类'}
            backLabel="平账"
            subtitle="选定后将自动记住，下次生成平账记录默认带出"
            onConfirm={onConfirm}
            onBack={onBack}
          />
        )}
        initialTargetCents={detail.settlePrefillCents}
        interestPosting={detail.settleAsInterest}
        onClose={() => detail.setSettleOpen(false)}
        onSubmit={detail.handleSubmitSettle}
      />

      {interactions.overlays}
    </SafeScreen>
  );
}
