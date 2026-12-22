import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { normalizeCurrencyCode } from '../../../shared/currency/currency';
import { formatCentsToYuan } from '../../../shared/money/money';
import { AppIcon } from '../../../shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../../../shared/ui/brand-icons';
import { InsetDivider } from '../../../shared/ui/InsetDivider';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';
import { maskSensitiveAmount } from '../../security/rules';
import {
  describeAccountBalance,
  formatAccountCardCopyText,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
} from '../rules';
import { formatStatementDayRuleLabel } from '../rules/billing-cycle-rules';
import { formatCardNumberInput } from '../rules/form-rules';
import { formatAnnualRatePercent } from '../rules/interest-rules';
import type { Account } from '../types';

export interface AccountInfoRowItem {
  key: string;
  label: string;
  displayValue: string;
  copyValue: string;
  tabular?: boolean;
  multiline?: boolean;
}

export function buildAccountInfoRows(
  account: Account,
  amountsHidden: boolean,
): AccountInfoRowItem[] {
  const currency = normalizeCurrencyCode(account.currency);
  const maskAmount = (cents: number) =>
    maskSensitiveAmount(formatCentsToYuan(cents, currency), amountsHidden);
  const infoRows: AccountInfoRowItem[] = [];

  if (account.counterparty) {
    infoRows.push({
      key: 'counterparty',
      label: '对方',
      displayValue: account.counterparty,
      copyValue: account.counterparty,
    });
  }
  if (account.cardNumber) {
    infoRows.push({
      key: 'cardNumber',
      label: '卡号 / 账号',
      displayValue: formatCardNumberInput(account.cardNumber),
      copyValue: account.cardNumber,
      tabular: true,
    });
  }
  if (account.bankName) {
    infoRows.push({
      key: 'bankName',
      label: '所属银行',
      displayValue: account.bankName,
      copyValue: account.bankName,
    });
  }
  if (account.bankBranch) {
    infoRows.push({
      key: 'bankBranch',
      label: '开户行',
      displayValue: account.bankBranch,
      copyValue: account.bankBranch,
    });
  }
  if (account.openedOn) {
    infoRows.push({
      key: 'openedOn',
      label: '开户日期',
      displayValue: account.openedOn,
      copyValue: account.openedOn,
      tabular: true,
    });
  }
  if (account.creditLimitCents !== null) {
    infoRows.push({
      key: 'creditLimit',
      label: '信用额度',
      displayValue: maskAmount(account.creditLimitCents),
      copyValue: formatCentsToYuan(account.creditLimitCents, currency),
      tabular: true,
    });
  }
  if (account.statementDay !== null) {
    const statementText = `每月 ${account.statementDay} 日`;
    infoRows.push({
      key: 'statementDay',
      label: '出账日',
      displayValue: statementText,
      copyValue: statementText,
      tabular: true,
    });
    const ruleText = formatStatementDayRuleLabel(account.statementDayRule);
    infoRows.push({
      key: 'statementDayRule',
      label: '出账日规则',
      displayValue: ruleText,
      copyValue: ruleText,
    });
  }
  if (account.repaymentDay !== null) {
    const dueText = `每月 ${account.repaymentDay} 日`;
    infoRows.push({
      key: 'repaymentDay',
      label: account.templateType === 'lent' ? '每月收款日' : '每月还款日',
      displayValue: dueText,
      copyValue: dueText,
      tabular: true,
    });
  }
  if (account.reminderDaysBefore !== null && account.reminderDaysBefore > 0) {
    const reminderText = `提前 ${account.reminderDaysBefore} 天`;
    infoRows.push({
      key: 'reminderDaysBefore',
      label: '到期提醒',
      displayValue: reminderText,
      copyValue: reminderText,
    });
  }
  if (account.interestRateBp !== null) {
    const rateText = formatAnnualRatePercent(account.interestRateBp);
    infoRows.push({
      key: 'interestRate',
      label: '年利率',
      displayValue: rateText,
      copyValue: rateText,
      tabular: true,
    });
  }
  if (account.interestStartDate) {
    infoRows.push({
      key: 'interestStartDate',
      label: '起息日',
      displayValue: account.interestStartDate,
      copyValue: account.interestStartDate,
      tabular: true,
    });
  }
  if (account.depositTermMonths !== null) {
    const termText = `${account.depositTermMonths} 个月`;
    infoRows.push({
      key: 'depositTermMonths',
      label: '固定存期',
      displayValue: termText,
      copyValue: termText,
      tabular: true,
    });
  }
  if (account.depositStartDate) {
    infoRows.push({
      key: 'depositStartDate',
      label: '起存日',
      displayValue: account.depositStartDate,
      copyValue: account.depositStartDate,
      tabular: true,
    });
  }
  if (account.note) {
    infoRows.push({
      key: 'note',
      label: '备注',
      displayValue: account.note,
      copyValue: account.note,
      multiline: true,
    });
  }

  return infoRows;
}

export function AccountInfoIdentityCard({
  account,
  amountsHidden,
  copiedField,
  onCopy,
}: {
  account: Account;
  amountsHidden: boolean;
  copiedField: string | null;
  onCopy: (key: string, value: string) => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const templateMeta = getAccountTemplateMeta(account.templateType);
  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);
  const isFullColorBrand = isFullColorBrandIconName(account.icon);

  return (
    <SurfaceCard padding="lg">
      <View style={styles.identityRow}>
        <View
          style={[
            styles.iconCircle,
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
            onPress={() => onCopy('name', account.name)}
            style={({ pressed }) => [styles.nameRow, pressed && { opacity: theme.opacity.pressed }]}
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
            <Text
              style={{
                color: copiedField === 'name' ? theme.colors.action : theme.colors.textMuted,
                fontSize: theme.fontSize.xs,
                fontWeight:
                  copiedField === 'name' ? theme.fontWeight.semibold : theme.fontWeight.regular,
                marginLeft: 6,
              }}
            >
              {copiedField === 'name' ? '已复制' : ''}
            </Text>
          </Pressable>
          <Text
            numberOfLines={1}
            style={{
              color: theme.colors.textMuted,
              fontSize: theme.fontSize.xs,
              marginTop: 2,
            }}
          >
            {`${templateMeta.label} · ${categoryMeta.label}`}
          </Text>
        </View>

        <View style={styles.balanceRight}>
          <Text style={{ color: theme.colors.textMuted, fontSize: 12 }}>
            {balanceInfo.caption}
          </Text>
          <Text
            style={[
              styles.tabular,
              {
                color: balanceInfo.isDebt ? theme.colors.expense : theme.colors.text,
                fontSize: theme.fontSize.base,
                fontWeight: theme.fontWeight.semibold,
                marginTop: 2,
              },
            ]}
          >
            {maskSensitiveAmount(balanceInfo.amountText, amountsHidden)}
          </Text>
        </View>
      </View>
    </SurfaceCard>
  );
}

export function AccountInfoDetailSection({
  account,
  infoRows,
  copiedField,
  onCopy,
  onEdit,
}: {
  account: Account;
  infoRows: readonly AccountInfoRowItem[];
  copiedField: string | null;
  onCopy: (key: string, value: string) => void;
  onEdit: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <View>
      <SectionHeader
        title="详细资料"
        right={
          infoRows.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="复制全部账户信息"
              hitSlop={8}
              onPress={() => onCopy('all', formatAccountCardCopyText(account))}
              style={({ pressed }) => [pressed && { opacity: theme.opacity.pressed }]}
            >
              <Text
                style={{
                  color: theme.colors.action,
                  fontSize: theme.fontSize.xs,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                {copiedField === 'all' ? '已复制全部' : '复制全部'}
              </Text>
            </Pressable>
          ) : undefined
        }
      />
      <SurfaceCard>
        {infoRows.length === 0 ? (
          <View style={styles.emptyInfoWrap}>
            <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.sm }}>
              暂未填写卡号、银行或备注等账户资料
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={onEdit}
              style={({ pressed }) => [
                styles.inlineEditLink,
                pressed && { opacity: theme.opacity.pressed },
              ]}
            >
              <Text
                style={{
                  color: theme.colors.action,
                  fontSize: theme.fontSize.sm,
                  fontWeight: theme.fontWeight.semibold,
                }}
              >
                去编辑补充
              </Text>
              <AppIcon name="chevron-forward" size={14} color={theme.colors.action} />
            </Pressable>
          </View>
        ) : (
          infoRows.map((row, idx) => (
            <View key={row.key}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`复制${row.label}`}
                onPress={() => onCopy(row.key, row.copyValue)}
                style={({ pressed }) => [
                  styles.infoRow,
                  pressed && { opacity: theme.opacity.pressed },
                ]}
              >
                <Text style={[styles.infoLabel, { color: theme.colors.textMuted }]}>
                  {row.label}
                </Text>
                <Text
                  numberOfLines={row.multiline ? 4 : 1}
                  style={[
                    row.tabular ? styles.tabular : null,
                    styles.infoValue,
                    { color: theme.colors.text },
                  ]}
                >
                  {row.displayValue}
                </Text>
                {copiedField === row.key ? (
                  <Text
                    style={{
                      color: theme.colors.action,
                      fontSize: theme.fontSize.xs,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    已复制
                  </Text>
                ) : (
                  <AppIcon name="copy-outline" size={16} color={theme.colors.textMuted} />
                )}
              </Pressable>
              {idx < infoRows.length - 1 ? <InsetDivider /> : null}
            </View>
          ))
        )}
      </SurfaceCard>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconCircle: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  balanceRight: { alignItems: 'flex-end' },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  infoLabel: { width: 82, fontSize: 14 },
  infoValue: { flex: 1, fontSize: 14 },
  emptyInfoWrap: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 10,
  },
  inlineEditLink: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 },
  tabular: { fontVariant: ['tabular-nums'] },
});
