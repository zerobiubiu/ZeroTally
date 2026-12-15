import { Directory, File } from 'expo-file-system';
import { Share } from 'react-native';
import { assertBackupSize, MAX_BACKUP_BYTES } from './limits';

export interface SaveableJsonArtifact {
  filename: string;
  mimeType: string;
  content: string;
}

/**
 * 调用系统目录选择器将 JSON 文件写入用户选定的本地文件夹（Android SAF，免额外存储权限）。
 */
export async function saveExportArtifactToDirectory(
  artifact: SaveableJsonArtifact
): Promise<{ saved: boolean; uri?: string }> {
  try {
    const dir = await Directory.pickDirectoryAsync();
    const file = dir.createFile(artifact.filename, artifact.mimeType);
    file.writeSync(artifact.content);
    return { saved: true, uri: file.uri };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/cancel/i.test(message)) {
      return { saved: false };
    }
    throw err;
  }
}

/**
 * 通过系统分享面板发送 JSON 文本。
 */
export async function shareExportArtifact(artifact: SaveableJsonArtifact): Promise<void> {
  await Share.share({
    title: artifact.filename,
    message: artifact.content,
  });
}

/** 本地 JSON 导入单文件体积上限（50 MiB），防止误选视频等大文件触发 OOM */
export const MAX_LOCAL_IMPORT_FILE_BYTES = MAX_BACKUP_BYTES;

/**
 * 调用系统文件选择器读取本地 JSON 文本（使用 expo-file-system 原生 File.pickFileAsync，零额外原生依赖）。
 */
export async function pickJsonFileText(): Promise<{
  cancelled: boolean;
  filename?: string;
  content?: string;
}> {
  try {
    // expo-file-system 58 的对象参数重载固定返回 PickSingleFileResult（{ result, canceled }）
    const picked = await File.pickFileAsync({
      mimeTypes: ['application/json', 'text/plain', '*/*'],
    });
    if (picked.canceled || !picked.result) {
      return { cancelled: true };
    }
    const file = picked.result;
    const declaredSize = typeof file.size === 'number' ? file.size : null;
    if (declaredSize !== null && Number.isFinite(declaredSize) && declaredSize > MAX_LOCAL_IMPORT_FILE_BYTES) {
      throw new Error('所选备份文件体积超过 50 MB 安全上限，请确认是否误选了非备份文件');
    }
    const content = await file.text();
    assertBackupSize(content, '所选备份文件');
    let rawName = file.name;
    if (!rawName) {
      const tail = file.uri.split('/').pop() ?? 'backup.json';
      try {
        rawName = decodeURIComponent(tail);
      } catch {
        rawName = tail;
      }
    }
    return {
      cancelled: false,
      filename: rawName,
      content,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/cancel/i.test(message)) {
      return { cancelled: true };
    }
    throw err;
  }
}
