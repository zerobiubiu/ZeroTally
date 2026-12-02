import { Directory, File } from 'expo-file-system';
import { Share } from 'react-native';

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
    const content = await file.text();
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
