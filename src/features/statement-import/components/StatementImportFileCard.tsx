import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { Account } from '../../accounts/types';
import { OptionChip } from '../../../shared/ui/OptionChip';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { Button } from '../../../shared/ui/Button';
import { useTheme } from '../../../theme/theme-context';

export interface StatementImportFileCardProps {
  parsed: boolean;
  importableAccounts: readonly Account[];
  selectedAccountId: string;
  selectedAccountName: string | null;
  catalogReady: boolean;
  contextReady: boolean;
  parsing: boolean;
  importing: boolean;
  onSelectAccount: (accountId: string) => void;
  onPickFile: () => void;
}

/** 账单导入步骤一：入账账户选择与本地文件选取卡 */
export function StatementImportFileCard({
  parsed,
  importableAccounts,
  selectedAccountId,
  selectedAccountName,
  catalogReady,
  contextReady,
  parsing,
  importing,
  onSelectAccount,
  onPickFile,
}: StatementImportFileCardProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <SurfaceCard padding="md">
      <Text
        style={{
          color: theme.colors.text,
          fontSize: theme.fontSize.base,
          fontWeight: theme.fontWeight.semibold,
        }}
      >
        选择账单文件
      </Text>
      <Text
        style={{
          color: theme.colors.textMuted,
          fontSize: theme.fontSize.xs,
          marginTop: 4,
          lineHeight: 18,
        }}
      >
        支持微信支付（XLSX/CSV）、支付宝（CSV）与常见银行流水（CSV/XLSX）。文件仅在本机解析，不上传网络。
      </Text>

      <Text
        style={{
          color: theme.colors.textSecondary,
          fontSize: theme.fontSize.xs,
          marginTop: 12,
        }}
      >
        入账账户
      </Text>
      {parsed ? (
        <Text
          style={{
            color: theme.colors.text,
            fontSize: theme.fontSize.sm,
            marginTop: 6,
          }}
        >
          {selectedAccountName ?? '未选择账户'}（取消当前预览后可更换账户）
        </Text>
      ) : importableAccounts.length === 0 ? (
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.sm,
            marginTop: 6,
          }}
        >
          暂无可用于记账的账户，请先创建账户。
        </Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {importableAccounts.map((account) => (
              <OptionChip
                key={account.id}
                label={account.name}
                selected={selectedAccountId === account.id}
                onPress={() => onSelectAccount(account.id)}
              />
            ))}
          </View>
        </ScrollView>
      )}

      <Button
        label={parsing ? '正在本地解析账单…' : '选择账单文件（XLSX / CSV）'}
        loading={parsing}
        disabled={!catalogReady || !contextReady || !selectedAccountId || parsing || importing}
        onPress={onPickFile}
        style={{ marginTop: 14 }}
      />
      {contextReady && selectedAccountId && !parsed ? (
        <Text
          style={{
            color: theme.colors.textMuted,
            fontSize: theme.fontSize.xs,
            marginTop: 6,
          }}
        >
          已读取该账户历史流水用于查重；导入前不会改动账本
        </Text>
      ) : null}
    </SurfaceCard>
  );
}
