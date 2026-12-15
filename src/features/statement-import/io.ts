import { File } from 'expo-file-system';
import { MAX_STATEMENT_FILE_BYTES } from './types';

export interface PickedStatementFile {
  canceled: boolean;
  filename?: string;
  bytes?: Uint8Array;
}

/**
 * 调用系统文件选择器读取账单文件原始字节（支持 XLSX/CSV），上限 20 MiB，不上传网络。
 */
export async function pickStatementFile(): Promise<PickedStatementFile> {
  try {
    const picked = await File.pickFileAsync({
      mimeTypes: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'text/comma-separated-values',
        'text/plain',
        'application/octet-stream',
        '*/*',
      ],
    });
    if (picked.canceled || !picked.result) {
      return { canceled: true };
    }
    const file = picked.result;
    const declaredSize = typeof file.size === 'number' ? file.size : null;
    if (declaredSize !== null && Number.isFinite(declaredSize) && declaredSize > MAX_STATEMENT_FILE_BYTES) {
      throw new Error('所选账单文件超过 20 MiB 上限，请拆分后再导入');
    }
    const bytes = await file.bytes();
    if (bytes.byteLength > MAX_STATEMENT_FILE_BYTES) {
      throw new Error('所选账单文件超过 20 MiB 上限，请拆分后再导入');
    }
    let filename = file.name;
    if (!filename) {
      const tail = file.uri.split('/').pop() ?? '账单文件';
      try {
        filename = decodeURIComponent(tail);
      } catch {
        filename = tail;
      }
    }
    return { canceled: false, filename: filename || '账单文件', bytes };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/cancel/i.test(message)) {
      return { canceled: true };
    }
    throw err;
  }
}
