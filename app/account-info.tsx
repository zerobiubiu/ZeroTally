/**
 * 约束简报（Workflow B）：
 * - 账户信息独立二级页：承载完整卡号、银行、开户行、开户日、对方、账期规则、利率、定存与备注等明细资料
 * - 隐私安全：余额与信用额度遵循 amountsHidden 全局脱敏策略；卡号按 4 位空格展示，复制还原原始去空格值
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDatabase } from '../src/db/database-context';
import {
  AccountInfoDetailSection,
  AccountInfoIdentityCard,
  buildAccountInfoRows,
} from '../src/features/accounts/components/AccountInfoSections';
import { getAccountById } from '../src/features/accounts/service';
import type { Account } from '../src/features/accounts/types';
import { useSecurity } from '../src/features/security/security-context';
import { copyTextToClipboard } from '../src/shared/clipboard/clipboard';
import { hapticLight } from '../src/shared/haptics/haptics';
import { InsetDivider } from '../src/shared/ui/InsetDivider';
import { SafeScreen } from '../src/shared/ui/SafeScreen';
import { SectionHeader } from '../src/shared/ui/SectionHeader';
import { SurfaceCard } from '../src/shared/ui/SurfaceCard';
import { useTheme } from '../src/theme/theme-context';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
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
    copyTextToClipboard(value);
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

  const infoRows = buildAccountInfoRows(account, amountsHidden);
  const statusRows = [
    { key: 'totalAssets', label: '计入总资产', value: account.includeInTotalAssets ? '已开启' : '已关闭' },
    { key: 'netWorth', label: '计入净资产', value: account.includeInNetWorth ? '已开启' : '已关闭' },
    { key: 'selectable', label: '记账时可选', value: account.isSelectable ? '可选' : '仅查看' },
    { key: 'archived', label: '账户状态', value: account.isArchived ? '已归档' : '使用中' },
  ];

  const handleOpenEdit = () => {
    hapticLight();
    router.push({ pathname: '/account-form', params: { id: account.id } });
  };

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
              onPress={handleOpenEdit}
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
        <AccountInfoIdentityCard
          account={account}
          amountsHidden={amountsHidden}
          copiedField={copiedField}
          onCopy={handleCopy}
        />

        <AccountInfoDetailSection
          account={account}
          infoRows={infoRows}
          copiedField={copiedField}
          onCopy={handleCopy}
          onEdit={handleOpenEdit}
        />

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
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerEditBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 16,
  },
});
