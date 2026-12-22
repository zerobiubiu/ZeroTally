import React from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { CurrencyCode } from '../../../shared/currency/currency';
import { hapticLight } from '../../../shared/haptics/haptics';
import { truncateExcessDecimalsInput } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { SlidingSegmentedControl } from '../../../shared/ui/SlidingSegmentedControl';
import { useTheme } from '../../../theme/theme-context';
import type { AccountTemplateType, StatementDayRule } from '../types';
import {
  ACCOUNT_FORM_CARD_RADIUS,
  ACCOUNT_FORM_CONTROL_RADIUS,
  STATEMENT_DAY_RULE_OPTIONS,
  accountFormStyles as styles,
} from './AccountFormStyles';

interface AccountFormTemplateCardsProps {
  templateType: AccountTemplateType;
  currency: CurrencyCode;
  isCreditTemplate: boolean;
  isDebtOrLent: boolean;
  isInvestmentTemplate: boolean;
  hasFixedDepositReady: boolean;
  showDueReminder: boolean;
  dueDayLabel: string;
  statementDay: string;
  onChangeStatementDay: (value: string) => void;
  statementDayRule: StatementDayRule;
  onChangeStatementDayRule: (value: StatementDayRule) => void;
  repaymentDay: string;
  onChangeRepaymentDay: (value: string) => void;
  creditLimitInput: string;
  onChangeCreditLimitInput: (value: string) => void;
  interestRateInput: string;
  onChangeInterestRateInput: (value: string) => void;
  interestStartDate: string;
  onOpenInterestStartPicker: () => void;
  onClearInterestStartDate: () => void;
  depositTermInput: string;
  onChangeDepositTermInput: (value: string) => void;
  depositStartDate: string;
  onOpenDepositStartPicker: () => void;
  onClearDepositStartDate: () => void;
  reminderDaysBefore: number;
  onSelectReminderDays: (days: number) => void;
}

/**
 * 账户表单模板专属信息卡组：信用卡账期、欠款/借出利息与到期日、固定存款、到期提醒。
 */
export function AccountFormTemplateCards({
  templateType,
  currency,
  isCreditTemplate,
  isDebtOrLent,
  isInvestmentTemplate,
  hasFixedDepositReady,
  showDueReminder,
  dueDayLabel,
  statementDay,
  onChangeStatementDay,
  statementDayRule,
  onChangeStatementDayRule,
  repaymentDay,
  onChangeRepaymentDay,
  creditLimitInput,
  onChangeCreditLimitInput,
  interestRateInput,
  onChangeInterestRateInput,
  interestStartDate,
  onOpenInterestStartPicker,
  onClearInterestStartDate,
  depositTermInput,
  onChangeDepositTermInput,
  depositStartDate,
  onOpenDepositStartPicker,
  onClearDepositStartDate,
  reminderDaysBefore,
  onSelectReminderDays,
}: AccountFormTemplateCardsProps): React.JSX.Element {
  const { theme } = useTheme();
  const cardSurfaceStyle = {
    backgroundColor: theme.colors.surfaceRaised,
    borderRadius: ACCOUNT_FORM_CARD_RADIUS,
  };

  return (
    <>
      {/* 3b. 信用卡信息（仅 credit 模板）：出账日 / 还款日 / 额度 */}
      {isCreditTemplate ? (
        <View style={styles.moduleGap}>
          <Text
            style={[
              styles.sectionTitle,
              styles.sectionTitleCard,
              { color: theme.colors.textMuted },
            ]}
          >
            信用卡信息 · 选填
          </Text>
          <View style={[styles.card, cardSurfaceStyle]}>
            <View style={styles.twoColRow}>
              <View style={styles.twoColLeft}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>出账日</Text>
                <TextInput
                  accessibilityLabel="出账日"
                  value={statementDay}
                  onChangeText={(text) => onChangeStatementDay(text.replace(/[^0-9]/g, '').slice(0, 2))}
                  keyboardType="number-pad"
                  placeholder="1-31"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>
              <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
              <View style={styles.twoColRight}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>每月还款日</Text>
                <TextInput
                  accessibilityLabel="每月还款日"
                  value={repaymentDay}
                  onChangeText={(text) =>
                    onChangeRepaymentDay(text.replace(/[^0-9]/g, '').slice(0, 2))
                  }
                  keyboardType="number-pad"
                  placeholder="1-31"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>
            </View>
            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
            <View style={styles.compactRow}>
              <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>额度</Text>
              <TextInput
                accessibilityLabel="信用额度"
                value={creditLimitInput}
                onChangeText={(text) =>
                  onChangeCreditLimitInput(truncateExcessDecimalsInput(text, currency))
                }
                keyboardType="decimal-pad"
                placeholder="选填金额"
                placeholderTextColor={theme.colors.placeholder}
                style={[styles.rowInput, styles.tabular, { color: theme.colors.text }]}
              />
            </View>
            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
            <View style={styles.ruleRow}>
              <Text style={[styles.ruleLabel, { color: theme.colors.textSecondary }]}>
                出账日当天消费
              </Text>
              <SlidingSegmentedControl
                options={STATEMENT_DAY_RULE_OPTIONS}
                value={statementDayRule}
                onChange={onChangeStatementDayRule}
                height={32}
                shape="rounded"
                trackTone="surface"
                textSize="xs"
                style={styles.ruleSegmented}
              />
            </View>
            <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
              2 月等短月按当月最后一天出账，账期详情页中也可随时切换归属规则。
            </Text>
          </View>
        </View>
      ) : null}

      {/* 3c. 欠款 / 借出信息（debt / lent 模板）：利息与到期日 */}
      {isDebtOrLent ? (
        <View style={styles.moduleGap}>
          <Text
            style={[
              styles.sectionTitle,
              styles.sectionTitleCard,
              { color: theme.colors.textMuted },
            ]}
          >
            {templateType === 'debt' ? '欠款信息 · 选填' : '借出信息 · 选填'}
          </Text>
          <View style={[styles.card, cardSurfaceStyle]}>
            <View style={styles.twoColRow}>
              <View style={styles.twoColLeft}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>年利率 %</Text>
                <TextInput
                  accessibilityLabel="年利率百分比"
                  value={interestRateInput}
                  onChangeText={(text) =>
                    onChangeInterestRateInput(text.replace(/[^0-9.]/g, '').slice(0, 6))
                  }
                  keyboardType="decimal-pad"
                  placeholder="0=无息"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>
              <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
              <View style={styles.twoColRight}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>起息日</Text>
                <View style={styles.gridDateRow}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="选择起息日"
                    onPress={onOpenInterestStartPicker}
                    style={({ pressed }) => [
                      styles.gridDateTrigger,
                      pressed && { opacity: theme.opacity.pressed },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.tabular,
                        styles.gridDateText,
                        { color: interestStartDate ? theme.colors.text : theme.colors.placeholder },
                      ]}
                    >
                      {interestStartDate || '选择日期'}
                    </Text>
                  </Pressable>
                  {interestStartDate ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="清除起息日"
                      hitSlop={8}
                      onPress={() => {
                        hapticLight();
                        onClearInterestStartDate();
                      }}
                      style={styles.gridDateAction}
                    >
                      <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
            <View style={styles.compactRow}>
              <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>
                {dueDayLabel}
              </Text>
              <TextInput
                accessibilityLabel={dueDayLabel}
                value={repaymentDay}
                onChangeText={(text) =>
                  onChangeRepaymentDay(text.replace(/[^0-9]/g, '').slice(0, 2))
                }
                keyboardType="number-pad"
                placeholder="选填，1-31"
                placeholderTextColor={theme.colors.placeholder}
                style={[styles.rowInput, styles.tabular, { color: theme.colors.text }]}
              />
            </View>
            <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
              仅支持转账；利息按日单利（实际天数/365），在详情页手动「利息计入余额」走平账入账。
            </Text>
          </View>
        </View>
      ) : null}

      {/* 3d. 固定存款（仅 investment 模板）：存期 + 年利率 + 起存日，留空 = 普通投资理财 */}
      {isInvestmentTemplate ? (
        <View style={styles.moduleGap}>
          <Text
            style={[
              styles.sectionTitle,
              styles.sectionTitleCard,
              { color: theme.colors.textMuted },
            ]}
          >
            固定存款 · 选填
          </Text>
          <View style={[styles.card, cardSurfaceStyle]}>
            <View style={styles.twoColRow}>
              <View style={styles.twoColLeft}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>存期（月）</Text>
                <TextInput
                  accessibilityLabel="存期月数"
                  value={depositTermInput}
                  onChangeText={(text) =>
                    onChangeDepositTermInput(text.replace(/[^0-9]/g, '').slice(0, 3))
                  }
                  keyboardType="number-pad"
                  placeholder="如 12"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>
              <View style={[styles.verticalDivider, { backgroundColor: theme.colors.divider }]} />
              <View style={styles.twoColRight}>
                <Text style={[styles.gridLabel, { color: theme.colors.textMuted }]}>年利率 %</Text>
                <TextInput
                  accessibilityLabel="年利率百分比"
                  value={interestRateInput}
                  onChangeText={(text) =>
                    onChangeInterestRateInput(text.replace(/[^0-9.]/g, '').slice(0, 6))
                  }
                  keyboardType="decimal-pad"
                  placeholder="0=无息"
                  placeholderTextColor={theme.colors.placeholder}
                  style={[styles.gridInput, styles.tabular, { color: theme.colors.text }]}
                />
              </View>
            </View>
            <View style={[styles.insetDivider, { backgroundColor: theme.colors.divider }]} />
            <View style={styles.compactRow}>
              <Text style={[styles.fixedLabel, { color: theme.colors.textSecondary }]}>起存日</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="选择起存日"
                onPress={onOpenDepositStartPicker}
                style={({ pressed }) => [
                  styles.gridDateTrigger,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.tabular,
                    styles.gridDateText,
                    { color: depositStartDate ? theme.colors.text : theme.colors.placeholder },
                  ]}
                >
                  {depositStartDate || '选择日期'}
                </Text>
              </Pressable>
              {depositStartDate ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="清除起存日"
                  hitSlop={8}
                  onPress={() => {
                    hapticLight();
                    onClearDepositStartDate();
                  }}
                  style={styles.gridDateAction}
                >
                  <AppIcon name="close-circle" size={16} color={theme.colors.placeholder} />
                </Pressable>
              ) : null}
            </View>
            <Text style={[styles.fieldHint, { color: theme.colors.textMuted }]}>
              三项齐备即按固定存款整期计息（本金×年利率×存期/12），到期手动入账，不自动计提。
            </Text>
          </View>
        </View>
      ) : null}

      {/* 3e. 到期提醒（credit / debt / lent 已设还款/收款日，或投资理财固定存款已填存期与起存日） */}
      {showDueReminder ? (
        <View style={styles.moduleGap}>
          <Text
            style={[
              styles.sectionTitle,
              styles.sectionTitleCard,
              { color: theme.colors.textMuted },
            ]}
          >
            {hasFixedDepositReady ? '定存到期提醒' : '到期提醒'}
          </Text>
          <View style={[styles.card, cardSurfaceStyle, styles.reminderRow]}>
            {[0, 1, 2, 3, 7].map((days) => {
              const selected = reminderDaysBefore === days;
              return (
                <Pressable
                  key={days}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => onSelectReminderDays(days)}
                  style={({ pressed }) => [
                    styles.reminderPill,
                    {
                      backgroundColor: selected
                        ? theme.colors.actionSurface
                        : theme.colors.chipInactive,
                      borderRadius: ACCOUNT_FORM_CONTROL_RADIUS,
                    },
                    pressed && { opacity: theme.opacity.pressed },
                  ]}
                >
                  <Text
                    style={{
                      color: selected ? theme.colors.actionTextOnSubtle : theme.colors.textMuted,
                      fontSize: theme.fontSize.xs,
                      fontWeight: selected ? theme.fontWeight.semibold : theme.fontWeight.regular,
                    }}
                  >
                    {days === 0 ? '不提醒' : `提前${days}天`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
    </>
  );
}
