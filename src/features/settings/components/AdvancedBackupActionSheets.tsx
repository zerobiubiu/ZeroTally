import React from 'react';
import { ActionSheet } from '../../../shared/ui/ActionSheet';

export interface AdvancedBackupActionSheetsProps {
  exportSheetOpen: boolean;
  onCloseExport: () => void;
  onExportSave: () => void;
  onExportShare: () => void;
  clearConfirmSheetOpen: boolean;
  clearing: boolean;
  transactionCount: number;
  onCloseClearConfirm: () => void;
  onExportFirst: () => void;
  onConfirmClear: () => void;
}

/** 高级设置中的导出方式选择与清空账本最终二次确认菜单。 */
export function AdvancedBackupActionSheets({
  exportSheetOpen,
  onCloseExport,
  onExportSave,
  onExportShare,
  clearConfirmSheetOpen,
  clearing,
  transactionCount,
  onCloseClearConfirm,
  onExportFirst,
  onConfirmClear,
}: AdvancedBackupActionSheetsProps): React.JSX.Element {
  return (
    <>
      <ActionSheet
        visible={exportSheetOpen}
        title="导出完整 JSON 备份"
        subtitle="包含账目、账户、分类、快捷模板与全部应用设置"
        onClose={onCloseExport}
        options={[
          {
            key: 'save',
            label: '保存到本地文件夹',
            subtitle: '写入设备目录，方便长期离线留存或迁移',
            icon: 'folder-open-outline',
            onPress: onExportSave,
          },
          {
            key: 'share',
            label: '通过系统分享',
            subtitle: '发送到其他应用或跨设备传输',
            icon: 'share-social-outline',
            onPress: onExportShare,
          },
        ]}
      />

      <ActionSheet
        visible={clearConfirmSheetOpen}
        title="确认立即清空账本？"
        subtitle={`将永久删除全部 ${transactionCount} 笔明细与快捷模板，账户重置为「钱包（¥0.00）」且不可恢复`}
        onClose={() => {
          if (!clearing) onCloseClearConfirm();
        }}
        options={[
          {
            key: 'export-first',
            label: '先去导出 JSON 备份',
            subtitle: '暂不清空，先保存当前账本与配置副本',
            icon: 'download-outline',
            onPress: onExportFirst,
          },
          {
            key: 'confirm-clear',
            label: '确认永久清空账本',
            subtitle: '我已确认备份无误，立即清空并重置',
            icon: 'trash-outline',
            tone: 'destructive',
            onPress: onConfirmClear,
          },
        ]}
      />
    </>
  );
}
