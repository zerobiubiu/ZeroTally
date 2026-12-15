import React, { useState } from 'react';
import type { SqlExecutor } from '../../../db/types';
import { logWarn } from '../../../shared/diagnostics/logger';
import { hapticSuccess, hapticWarning } from '../../../shared/haptics/haptics';
import { ActionSheet } from '../../../shared/ui/ActionSheet';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import {
  pickJsonFileText,
  saveExportArtifactToDirectory,
  shareExportArtifact,
} from '../../export/native-io';
import {
  generateCategoriesExport,
  importCategoriesFromValidated,
  validateCategoriesImportJson,
  type CategoryImportMode,
  type ValidatedCategoriesImport,
} from '../portability';

export interface CategoryNoticeDialogState {
  title: string;
  message: string;
  tone?: 'primary' | 'destructive';
  icon?: string;
}

export function CategoryPortabilityOverlays({
  db,
  menuOpen,
  onCloseMenu,
  onChanged,
  onShowNotice,
}: {
  db: SqlExecutor;
  menuOpen: boolean;
  onCloseMenu: () => void;
  onChanged: () => void;
  onShowNotice: (notice: CategoryNoticeDialogState) => void;
}): React.JSX.Element {
  const [exportMethodOpen, setExportMethodOpen] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    mode: CategoryImportMode;
    filename: string;
    validated: ValidatedCategoriesImport;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleExportCategories = async (target: 'save' | 'share') => {
    try {
      const artifact = await generateCategoriesExport(db);
      if (target === 'save') {
        const res = await saveExportArtifactToDirectory(artifact);
        if (res.saved) {
          hapticSuccess();
          onShowNotice({
            title: '分类导出成功',
            message: `${artifact.filename}（共 ${artifact.categoryCount} 个支出与收入分类，支持手动编辑后再导入）`,
            tone: 'primary',
            icon: 'checkmark-circle-outline',
          });
        }
      } else {
        await shareExportArtifact(artifact);
      }
    } catch (err) {
      hapticWarning();
      onShowNotice({
        title: '导出失败',
        message: err instanceof Error ? err.message : '无法导出分类文件',
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    }
  };

  const handlePickCategoryImport = async (mode: CategoryImportMode) => {
    let picked: Awaited<ReturnType<typeof pickJsonFileText>>;
    try {
      picked = await pickJsonFileText();
    } catch (err) {
      hapticWarning();
      const message = err instanceof Error ? err.message : '无法读取所选文件';
      logWarn('categories', 'categories_import_read_failed', '分类 JSON 文件读取失败', {
        mode,
        error: message,
      });
      onShowNotice({
        title: '读取文件失败',
        message,
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
      return;
    }

    if (picked.cancelled || picked.content === undefined) {
      return;
    }

    try {
      const validated = validateCategoriesImportJson(picked.content);
      setImportError(null);
      setPendingImport({
        mode,
        filename: picked.filename ?? 'categories.json',
        validated,
      });
    } catch (err) {
      hapticWarning();
      const message = err instanceof Error ? err.message : '无法解析分类配置';
      logWarn('categories', 'categories_import_validate_failed', '分类 JSON 导入校验失败', {
        mode,
        error: message,
      });
      onShowNotice({
        title: '分类 JSON 校验未通过',
        message,
        tone: 'destructive',
        icon: 'alert-circle-outline',
      });
    }
  };

  const handleConfirmCategoryImport = async () => {
    if (!pendingImport || importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await importCategoriesFromValidated(
        db,
        pendingImport.validated,
        pendingImport.mode,
      );
      setPendingImport(null);
      onChanged();
      hapticSuccess();
      const parts = [`新增 ${res.createdCount} 项`, `更新 ${res.updatedCount} 项`];
      if (res.deletedCount > 0) parts.push(`移除 ${res.deletedCount} 项`);
      if (res.preservedArchivedCount > 0) {
        parts.push(`保留 ${res.preservedArchivedCount} 个含历史账目的旧分类为停用`);
      }
      onShowNotice({
        title: res.mode === 'replace' ? '覆盖导入完成' : '增量导入完成',
        message: `${parts.join('，')}。`,
        tone: 'primary',
        icon: 'checkmark-circle-outline',
      });
    } catch (err) {
      hapticWarning();
      setImportError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImporting(false);
    }
  };

  return (
    <>
      <ActionSheet
        visible={menuOpen}
        title="分类配置 JSON"
        subtitle="导出后可手动编辑图标、名称与顺序再导入"
        onClose={onCloseMenu}
        options={[
          {
            key: 'export',
            label: '导出分类配置（JSON）',
            subtitle: '导出全部支出与收入分类树',
            icon: 'download-outline',
            onPress: () => setExportMethodOpen(true),
          },
          {
            key: 'import_merge',
            label: '增量导入（合并）',
            subtitle: '匹配项更新、新增项追加，保留现有其余分类',
            icon: 'git-merge-outline',
            onPress: () => void handlePickCategoryImport('merge'),
          },
          {
            key: 'import_replace',
            label: '覆盖导入（重建）',
            subtitle: '按文件完整重建分类与排序，含旧账目的分类自动停用保留',
            icon: 'layers-outline',
            tone: 'destructive',
            onPress: () => void handlePickCategoryImport('replace'),
          },
        ]}
      />

      <ActionSheet
        visible={exportMethodOpen}
        title="导出分类 JSON"
        onClose={() => setExportMethodOpen(false)}
        options={[
          {
            key: 'save',
            label: '保存到本地文件夹',
            icon: 'folder-open-outline',
            onPress: () => void handleExportCategories('save'),
          },
          {
            key: 'share',
            label: '通过系统分享',
            icon: 'share-social-outline',
            onPress: () => void handleExportCategories('share'),
          },
        ]}
      />

      <ConfirmDialog
        visible={pendingImport !== null}
        title={pendingImport?.mode === 'replace' ? '确认覆盖导入分类？' : '确认增量导入分类？'}
        message={
          pendingImport
            ? `文件「${pendingImport.filename}」校验通过：含 ${pendingImport.validated.rootCount} 个一级分类、${pendingImport.validated.childCount} 个二级分类。`
            : ''
        }
        icon="pricetags-outline"
        tone={pendingImport?.mode === 'replace' ? 'destructive' : 'primary'}
        confirmLabel={pendingImport?.mode === 'replace' ? '覆盖导入' : '增量导入'}
        loading={importing}
        error={importError}
        onCancel={() => {
          if (!importing) {
            setPendingImport(null);
            setImportError(null);
          }
        }}
        onConfirm={() => void handleConfirmCategoryImport()}
      />
    </>
  );
}
