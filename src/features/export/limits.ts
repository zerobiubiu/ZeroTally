/** 本地导入、云端上传下载共用同一 50 MiB 体积上限，避免产生无法上传或无法恢复的备份。 */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

/** 统计 UTF-8 编码后的字节数（不创建临时字符串或数组，适配大备份内容）。 */
export function utf8ByteLength(input: string): number {
  let bytes = 0;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

/** 写入或读取备份前统一校验字节数，超限时阻止继续操作。 */
export function assertBackupSize(
  content: string,
  label = '备份文件',
  maxBytes: number = MAX_BACKUP_BYTES
): void {
  const bytes = utf8ByteLength(content);
  if (bytes > maxBytes) {
    const maxMiB = Math.floor(maxBytes / (1024 * 1024));
    throw new Error(`${label}超过 ${maxMiB} MiB 安全上限（当前 ${bytes} 字节）`);
  }
}
