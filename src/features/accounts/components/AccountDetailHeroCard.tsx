import React from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import { normalizeCurrencyCode, type CurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import type { CreditCycle } from '../../transactions/service';
import type { describeAccountBalance } from '../rules';
import {
  formatBillingCycleLabel,
  formatStatementDayRuleLabel,
} from '../rules/billing-cycle-rules';
import { formatAnnualRatePercent } from '../rules/interest-rules';
import type { Account } from '../types';
import { accountDetailStyles as styles } from './AccountDetailStyles';
import type { AccountDetailLedger } from './useAccountDetail';

function formatCounterpartyBalance(balanceCents: number, currency: CurrencyCode): string {
  return `${balanceCents < 0 ? '欠' : '借出'} ${formatCentsToYuan(Math.abs(balanceCents), currency)}`;
}

interface AccountDetailHeroCardProps {
  account: Account;
  balanceInfo: ReturnType<typeof describeAccountBalance>;
  maskedBalanceText: string;
  metaParts: readonly string[];
  isFullColorBrand: boolean;
  isCreditWithDebt: boolean;
  isCreditWithCycle: boolean;
  isDebtOrLent: boolean;
  fixedDeposit: boolean;
  dailyInterestCents: number;
  depositInterestCents: number;
  maturityDate: string | null;
  depositMatured: boolean;
  interestTargetCents: number;
  nextDue: string | null;
  activeLedger: AccountDetailLedger | null;
  showParties: boolean;
  cycles: readonly CreditCycle[];
  viewedCycle: CreditCycle | null;
  resolvedStatementDate: string | null;
  todayIso: string;
  amountsHidden: boolean;
  copiedField: string | null;
  heroCardOpacity: Animated.AnimatedInterpolation<number>;
  cycleTranslateX: Animated.Value;
  cyclePanGesture: PanGesture;
  onHeroLayout: (height: number) => void;
  onCopy: (field: string, value: string) => void;
  onOpenAccountInfo: () => void;
  onOpenCreditCycleDetail: (statementDate: string) => void;
  onShiftCycle: (deltaMonths: number) => void;
  onOpenRepayment: () => void;
  onOpenSettle: (prefillCents?: number | null, asInterest?: boolean) => void;
}

/**
 * 账户详情页顶部大卡片：Logo/名称/元信息、账户信息入口、余额、到期提示、对方子账、
 * 欠款/借出按日单利头卡、固定存款头卡、支持左右滑切的信用账期头卡及还款/平账动作行。
 */
export function AccountDetailHeroCard({
  account,
  balanceInfo,
  maskedBalanceText,
  metaParts,
  isFullColorBrand,
  isCreditWithDebt,
  isCreditWithCycle,
  isDebtOrLent,
  fixedDeposit,
  dailyInterestCents,
  depositInterestCents,
  maturityDate,
  depositMatured,
  interestTargetCents,
  nextDue,
  activeLedger,
  showParties,
  cycles,
  viewedCycle,
  resolvedStatementDate,
  todayIso,
  amountsHidden,
  copiedField,
  heroCardOpacity,
  cycleTranslateX,
  cyclePanGesture,
  onHeroLayout,
  onCopy,
  onOpenAccountInfo,
  onOpenCreditCycleDetail,
  onShiftCycle,
  onOpenRepayment,
  onOpenSettle,
}: AccountDetailHeroCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const currency = normalizeCurrencyCode(account.currency);
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, currency), amountsHidden);
  const cycleRemainingCents = viewedCycle?.remainingCents ?? 0;
  const cycleIssued = viewedCycle?.issued ?? false;

  return (
    <Animated.View
      onLayout={(e) => onHeroLayout(e.nativeEvent.layout.height)}
      style={[
        theme.elevation.card,
        {
          opacity: heroCardOpacity,
          backgroundColor: theme.colors.surfaceRaised,
          borderRadius: theme.radius.lg,
          padding: theme.spacing.lg,
        },
      ]}
    >
      <View style={styles.heroTop}>
        <View
          style={[
            styles.iconCircle,
            // 全彩品牌图标满幅去壳；线框 / 普通图标保留语义色底壳
            isFullColorBrand
              ? null
              : {
                  backgroundColor:
                    account.kind === 'liability'
                      ? theme.colors.warningSubtle
                      : theme.colors.actionSubtle,
                  borderRadius: theme.radius.md,
                },
          ]}
        >
          <AppIcon
            name={account.icon}
            size={isFullColorBrand ? 44 : 22}
            color={
              account.kind === 'liability'
                ? theme.colors.warningTextOnSubtle
                : theme.colors.actionTextOnSubtle
            }
          />
        </View>
        <View style={styles.flex}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="复制账户名称"
            onPress={() => onCopy('heroName', account.name)}
            style={({ pressed }) => [
              styles.nameRow,
              pressed && { opacity: theme.opacity.pressed },
            ]}
          >
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.text,
                fontSize: theme.fontSize.lg,
                fontWeight: theme.fontWeight.semibold,
                flexShrink: 1,
              }}
            >
              {account.name}
            </Text>
            {copiedField === 'heroName' ? (
              <Text
                style={{
                  color: theme.colors.action,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                  marginLeft: 6,
                }}
              >
                已复制
              </Text>
            ) : null}
          </Pressable>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 2,
            }}
          >
            {metaParts.join(' · ')}
          </Text>
        </View>

        {/* 右侧无按钮感的纯文字+指向箭头入口，进入账户信息二级页 */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="查看账户详细信息"
          hitSlop={{ top: 10, bottom: 10, left: 12, right: 8 }}
          onPress={() => {
            hapticLight();
            onOpenAccountInfo();
          }}
          style={({ pressed }) => [
            styles.accountInfoLink,
            pressed && { opacity: theme.opacity.pressed },
          ]}
        >
          <Text
            style={{
              color: theme.colors.textSecondary,
              fontSize: theme.fontSize.xs,
            }}
          >
            账户信息
          </Text>
          <AppIcon name="chevron-forward" size={14} color={theme.colors.textMuted} />
        </Pressable>
      </View>

      <View style={{ marginTop: theme.spacing.lg }}>
        <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
          {balanceInfo.caption}
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.tabular,
            {
              color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
              fontSize: theme.fontSize.hero,
              fontWeight: theme.fontWeight.semibold,
              marginTop: theme.spacing.xs,
            },
          ]}
        >
          {maskedBalanceText}
        </Text>
      </View>

      {/* 下次还款 / 收款精简行（debt / lent 已设日期时） */}
      {nextDue ? (
        <Text
          style={{
            color: theme.colors.textSecondary,
            fontSize: theme.fontSize.xs,
            marginTop: theme.spacing.sm,
          }}
        >
          {`下次${account.templateType === 'lent' ? '收款' : '还款'}：${Number(nextDue.slice(5, 7))}月${Number(nextDue.slice(8, 10))}日${
            account.reminderDaysBefore ? `（提前 ${account.reminderDaysBefore} 天提醒）` : ''
          }`}
        </Text>
      ) : null}

      {/* 对方子账：一个账户可对应多人；同名对方在其他账户也有往来时追加合并净额 */}
      {showParties && activeLedger ? (
        <View
          style={{
            marginTop: theme.spacing.md,
            borderTopColor: theme.colors.border,
            borderTopWidth: theme.borderWidth.hairline,
            paddingTop: theme.spacing.sm,
          }}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>对方</Text>
          {activeLedger.parties.map((item) => (
            <View key={item.counterparty} style={styles.infoRow}>
              <View style={styles.flex}>
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.text, fontSize: theme.fontSize.sm }}
                >
                  {item.counterparty || '未归属'}
                </Text>
                {item.counterparty && item.mergedCents !== item.balanceCents ? (
                  <Text
                    style={[
                      styles.tabular,
                      { color: theme.colors.textMuted, fontSize: theme.fontSize.xs },
                    ]}
                  >
                    {`全部账户合计 ${maskSensitiveAmount(formatCounterpartyBalance(item.mergedCents, currency), amountsHidden)}`}
                  </Text>
                ) : null}
              </View>
              <Text
                style={[
                  styles.tabular,
                  {
                    color: item.balanceCents < 0 ? theme.colors.expense : theme.colors.text,
                    fontSize: theme.fontSize.sm,
                    fontWeight: theme.fontWeight.semibold,
                  },
                ]}
              >
                {maskSensitiveAmount(formatCounterpartyBalance(item.balanceCents, currency), amountsHidden)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* 欠款 / 借出按日单利头卡：应计利息 + 手动计入余额（平账通道） */}
      {isDebtOrLent && account.interestRateBp !== null && account.interestRateBp > 0 ? (
        <View
          style={{
            marginTop: theme.spacing.md,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
            padding: theme.spacing.md,
          }}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            {`应计利息（年化 ${formatAnnualRatePercent(account.interestRateBp)}，按日单利）`}
          </Text>
          <View style={styles.interestRow}>
            <Text
              style={[
                styles.tabular,
                {
                  flex: 1,
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {maskAmount(dailyInterestCents)}
            </Text>
            {!account.isArchived && dailyInterestCents > 0 ? (
              <Button
                label="利息计入余额"
                size="sm"
                variant="secondary"
                onPress={() => onOpenSettle(interestTargetCents, true)}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* 固定存款头卡：存期 / 年化 / 到期日 + 到期利息（整期计息，手动入账） */}
      {fixedDeposit && maturityDate ? (
        <View
          style={{
            marginTop: theme.spacing.md,
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.md,
            padding: theme.spacing.md,
          }}
        >
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.xs }}>
            {`存期 ${account.depositTermMonths} 个月 · 年化 ${formatAnnualRatePercent(account.interestRateBp!)} · ${maturityDate} 到期${maturityDate <= todayIso ? '（已到期）' : account.reminderDaysBefore ? `（提前 ${account.reminderDaysBefore} 天提醒）` : ''}`}
          </Text>
          <View style={styles.interestRow}>
            <Text
              style={[
                styles.tabular,
                {
                  flex: 1,
                  color: theme.colors.text,
                  fontSize: theme.fontSize.lg,
                  fontWeight: theme.fontWeight.semibold,
                },
              ]}
            >
              {`到期利息 ${maskAmount(depositInterestCents)}`}
            </Text>
            {!account.isArchived && depositMatured && depositInterestCents > 0 ? (
              <Button
                label="利息计入余额"
                size="sm"
                variant="secondary"
                onPress={() => onOpenSettle(interestTargetCents, true)}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* 信用账期头卡：支持左右滑动切换账期，点按卡片进入账期详情二级页（「去还这一期」已移至账期详情页） */}
      {isCreditWithCycle && resolvedStatementDate && viewedCycle ? (
        <GestureDetector gesture={cyclePanGesture}>
          <Animated.View
            style={{
              marginTop: theme.spacing.md,
              backgroundColor: theme.colors.surface,
              borderRadius: theme.radius.md,
              padding: theme.spacing.md,
              transform: [{ translateX: cycleTranslateX }],
            }}
          >
            <View style={styles.cycleHeaderRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="上一期"
                hitSlop={8}
                disabled={resolvedStatementDate === cycles[0]?.statementDate}
                onPress={() => onShiftCycle(-1)}
                style={({ pressed }) => [
                  styles.cycleNavBtn,
                  resolvedStatementDate === cycles[0]?.statementDate && {
                    opacity: theme.opacity.disabled,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="chevron-back" size={16} color={theme.colors.textSecondary} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="查看本期账单详情"
                onPress={() => {
                  hapticLight();
                  onOpenCreditCycleDetail(resolvedStatementDate);
                }}
                style={({ pressed }) => [
                  styles.cycleTitleBtn,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.textSecondary,
                    fontSize: theme.fontSize.xs,
                    fontWeight: theme.fontWeight.semibold,
                  }}
                >
                  {`${formatBillingCycleLabel(viewedCycle)} · ${cycleIssued ? '已出账' : '未出账（本期）'}`}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="下一期"
                hitSlop={8}
                disabled={resolvedStatementDate === cycles[cycles.length - 1]?.statementDate}
                onPress={() => onShiftCycle(1)}
                style={({ pressed }) => [
                  styles.cycleNavBtn,
                  resolvedStatementDate === cycles[cycles.length - 1]?.statementDate && {
                    opacity: theme.opacity.disabled,
                  },
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <AppIcon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="进入账期详细信息与消费明细"
              onPress={() => {
                hapticLight();
                onOpenCreditCycleDetail(resolvedStatementDate);
              }}
              style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
            >
              <View style={styles.cycleAmountsRow}>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>本期消费净额</Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color: theme.colors.text,
                        fontSize: theme.fontSize.base,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskAmount(viewedCycle.netCents)}
                  </Text>
                </View>
                <View style={styles.flex}>
                  <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>剩余待还</Text>
                  <Text
                    style={[
                      styles.tabular,
                      {
                        color:
                          cycleRemainingCents > 0 ? theme.colors.expense : theme.colors.text,
                        fontSize: theme.fontSize.base,
                        fontWeight: theme.fontWeight.semibold,
                      },
                    ]}
                  >
                    {maskAmount(cycleRemainingCents)}
                  </Text>
                </View>
              </View>

              <View style={styles.cycleFooterRow}>
                <Text
                  numberOfLines={1}
                  style={{ color: theme.colors.textMuted, fontSize: 12, flex: 1 }}
                >
                  {formatStatementDayRuleLabel(account.statementDayRule)}
                </Text>
                <View style={styles.cycleDetailLink}>
                  <Text style={{ color: theme.colors.textSecondary, fontSize: 12 }}>账期详情</Text>
                  <AppIcon name="chevron-forward" size={12} color={theme.colors.textMuted} />
                </View>
              </View>
            </Pressable>
          </Animated.View>
        </GestureDetector>
      ) : null}

      {/* 卡片动作行：信用账户有欠款时主色「还款」高权重居左 + 次级「平账」居右；其余账户仅展示「平账」 */}
      {!account.isArchived ? (
        <View style={[styles.actionsRow, { marginTop: theme.spacing.lg }]}>
          {isCreditWithDebt ? (
            <Button
              label="还款"
              size="sm"
              variant="primary"
              onPress={onOpenRepayment}
              style={styles.primaryActionBtn}
            />
          ) : null}
          <Button
            label="平账"
            size="sm"
            variant="secondary"
            onPress={() => onOpenSettle()}
            style={isCreditWithDebt ? styles.secondaryActionBtn : styles.actionBtn}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}
