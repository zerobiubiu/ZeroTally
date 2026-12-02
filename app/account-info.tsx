/**
 * 约束简报（Workflow B）：
 * - 账户信息独立二级页：承载从账户详情页剥离出来的完整卡号、银行、开户行、开户日、对方、账期规则、利率、定存与备注等明细资料
 * - 信息层级：主（顶部账户身份卡与复制全部入口）、次（分组纯白 SurfaceCard 逐行展示资料，点击单行即复制）、弱（统计开关与归档只读状态）
 * - 隐私安全：余额与信用额度遵循 amountsHidden 全局脱敏策略；卡号按 4 位空格友好展示，复制时还原原始去空格值
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import { formatStatementDayRuleLabel } from '../src/features/accounts/billing-cycle-rules';
import { formatCardNumberInput } from '../src/features/accounts/form-rules';
import { formatAnnualRatePercent } from '../src/features/accounts/interest-rules';
import {
  describeAccountBalance,
  formatAccountCardCopyText,
  getAccountCategoryMeta,
  getAccountTemplateMeta,
} from '../src/features/accounts/rules';
import { getAccountById } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { maskSensitiveAmount } from '../src/features/security/rules';
import { useSecurity } from '../src/features/security/security-context';
import { hapticLight } from '../src/shared/haptics/haptics';
import { formatCentsToYuan } from '../src/shared/money/money';
import { AppIcon } from '../src/shared/ui/AppIcon';
import { isFullColorBrandIconName } from '../src/shared/ui/brand-icons';
import { InsetDivider } from '../src/shared/ui/InsetDivider';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

interface InfoRowItem {
  key: string;
  label: string;
  displayValue: string;
  copyValue: string;
  tabular?: boolean;
  multiline?: boolean;
}

export default function AccountInfoScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { db, revision } = useDatabase();
  const { amountsHidden } = useSecurity();

  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const accountId = firstParam(params.id) ?? '';

  const [account, setAccount] = useState<Account | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  useEffect(() => {
    if (!accountId) {
      return;
    }
    let active = true;
    void getAccountById(db, accountId).then((acc) => {
      if (active) {
        setAccount(acc);
        setLoadedId(accountId);
      }
    });
    return () => {
      active = false;
    };
  }, [db, accountId, revision]);

  useEffect(() => {
    if (!copiedField) {
      return;
    }
    const timer = setTimeout(() => setCopiedField(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedField]);

  const handleCopy = (key: string, value: string) => {
    hapticLight();
    Clipboard.setString(value);
    setCopiedField(key);
  };

  if (Boolean(accountId) && loadedId !== accountId) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账户信息' }} />
        <View style={styles.center}>
          <ActivityIndicator size="small" color={theme.colors.action} />
        </View>
      </SafeScreen>
    );
  }

  if (!account) {
    return (
      <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
        <Stack.Screen options={{ title: '账户信息' }} />
        <View style={styles.center}>
          <Text style={{ color: theme.colors.textMuted, fontSize: theme.fontSize.base }}>
            账户不存在
          </Text>
        </View>
      </SafeScreen>
    );
  }

  const templateMeta = getAccountTemplateMeta(account.templateType);
  const categoryMeta = getAccountCategoryMeta(account.category);
  const balanceInfo = describeAccountBalance(account);
  const isFullColorBrand = isFullColorBrandIconName(account.icon);
  const maskAmount = (cents: number) => maskSensitiveAmount(formatCentsToYuan(cents), amountsHidden);

  const infoRows: InfoRowItem[] = [];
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
    const rawLimit = formatCentsToYuan(account.creditLimitCents);
    infoRows.push({
      key: 'creditLimit',
      label: '信用额度',
      displayValue: maskAmount(account.creditLimitCents),
      copyValue: rawLimit,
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

  const statusRows = [
    { key: 'totalAssets', label: '计入总资产', value: account.includeInTotalAssets ? '已开启' : '已关闭' },
    { key: 'netWorth', label: '计入净资产', value: account.includeInNetWorth ? '已开启' : '已关闭' },
    { key: 'selectable', label: '记账时可选', value: account.isSelectable ? '可选' : '仅查看' },
    { key: 'archived', label: '账户状态', value: account.isArchived ? '已归档' : '使用中' },
  ];

  return (
    <SafeScreen edges={['left', 'right']} style={{ backgroundColor: theme.colors.surfaceGrouped }}>
      <Stack.Screen
        options={{
          title: '账户信息',
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="编辑账户"
              hitSlop={8}
              onPress={() => {
                hapticLight();
                router.push({ pathname: '/account-form', params: { id: account.id } });
              }}
              style={({ pressed }) => [
                styles.headerEditBtn,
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
                编辑
              </Text>
            </Pressable>
          ),
        }}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{
          padding: theme.spacing.lg,
          paddingBottom: Math.max(insets.bottom, theme.spacing.lg) + theme.spacing.lg,
          gap: theme.spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* 账户身份概要卡 */}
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
                onPress={() => handleCopy('name', account.name)}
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
                <Text
                  style={{
                    color: copiedField === 'name' ? theme.colors.action : theme.colors.textMuted,
                    fontSize: theme.fontSize.xs,
                    fontWeight:
                      copiedField === 'name'
                        ? theme.fontWeight.semibold
                        : theme.fontWeight.regular,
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
              <Text style={{ color: theme.colors.textMuted, fontSize: 11 }}>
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

        {/* 账户资料卡（点按单行复制 + 一键复制全部） */}
        <View>
          <SectionHeader
            title="详细资料"
            right={
              infoRows.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="复制全部账户信息"
                  hitSlop={8}
                  onPress={() => handleCopy('all', formatAccountCardCopyText(account))}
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
                  onPress={() => {
                    hapticLight();
                    router.push({ pathname: '/account-form', params: { id: account.id } });
                  }}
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
                    onPress={() => handleCopy(row.key, row.copyValue)}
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

        {/* 统计与记账属性 */}
        <View>
          <SectionHeader title="统计与状态" />
          <SurfaceCard>
            {statusRows.map((row, idx) => (
              <View key={row.key}>
                <View style={styles.statusRow}>
                  <Text style={{ color: theme.colors.textSecondary, fontSize: theme.fontSize.sm }}>
                    {row.label}
                  </Text>
                  <Text
                    style={{
                      color: theme.colors.text,
                      fontSize: theme.fontSize.sm,
                      fontWeight: theme.fontWeight.semibold,
                    }}
                  >
                    {row.value}
                  </Text>
                </View>
                {idx < statusRows.length - 1 ? <InsetDivider /> : null}
              </View>
            ))}
          </SurfaceCard>
        </View>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerEditBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  balanceRight: {
    alignItems: 'flex-end',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  infoLabel: {
    width: 82,
    fontSize: 13,
  },
  infoValue: {
    flex: 1,
    fontSize: 14,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 16,
  },
  emptyInfoWrap: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    gap: 10,
  },
  inlineEditLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
});
