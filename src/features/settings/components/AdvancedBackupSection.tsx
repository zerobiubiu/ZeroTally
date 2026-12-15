import React from 'react';
import { ActivityIndicator } from 'react-native';
import type { LedgerRollbackInfo } from '../../export';
import { SettingLinkRow } from '../../../shared/ui/SettingRow';
import { SectionHeader } from '../../../shared/ui/SectionHeader';
import { SurfaceCard } from '../../../shared/ui/SurfaceCard';
import { useTheme } from '../../../theme/theme-context';

export interface AdvancedBackupSectionProps {
  exporting: boolean;
  importing: boolean;
  rollbackInfo: LedgerRollbackInfo | null;
  onOpenExport: () => void;
  onImport: () => void;
  onOpenProtection: () => void;
  onRestoreRollback: () => void;
}

/** 高级设置中的本地备份入口与本机回滚点恢复区。 */
export function AdvancedBackupSection({
  exporting,
  importing,
  rollbackInfo,
  onOpenExport,
  onImport,
  onOpenProtection,
  onRestoreRollback,
}: AdvancedBackupSectionProps): React.JSX.Element {
  const { theme } = useTheme();

  return (
    <>
      <SurfaceCard>
        <SettingLinkRow
          title="导出数据与配置（JSON）"
          subtitle="完整导出账目、账户、分类、快捷模板与全部应用设置，附校验指纹；开启备份保护后自动加密"
          icon="download-outline"
          iconTone="action"
          accessibilityLabel="导出完整备份 JSON"
          disabled={exporting}
          onPress={onOpenExport}
          rightAccessory={
            exporting ? (
              <ActivityIndicator size="small" color={theme.colors.action} />
            ) : undefined
          }
          showDivider
        />
        <SettingLinkRow
          title="导入并恢复（JSON）"
          subtitle="校验完整性与外键后完整覆盖恢复账本与配置；支持解锁加密备份"
          icon="push-outline"
          iconTone="transfer"
          accessibilityLabel="导入恢复备份 JSON"
          disabled={importing}
          onPress={onImport}
          showDivider
        />
        <SettingLinkRow
          title="备份加密保护"
          subtitle="为后续本地导出与云端备份启用独立密码加密"
          icon="lock-closed-outline"
          iconTone="action"
          accessibilityLabel="打开备份保护设置"
          onPress={onOpenProtection}
        />
      </SurfaceCard>

      {rollbackInfo ? (
        <>
          <SectionHeader title="覆盖前本机回滚" style={{ marginTop: 16 }} />
          <SurfaceCard>
            <SettingLinkRow
              title="恢复覆盖前账本"
              subtitle={`保留于 ${rollbackInfo.exportedAt.slice(0, 16).replace('T', ' ')} · 含 ${rollbackInfo.transactionCount} 笔账目 · 仅存本机`}
              icon="refresh-outline"
              iconTone="transfer"
              accessibilityLabel="恢复覆盖前的本机回滚点"
              onPress={onRestoreRollback}
            />
          </SurfaceCard>
        </>
      ) : null}
    </>
  );
}
