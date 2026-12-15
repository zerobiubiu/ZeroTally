import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { pbkdf2Sha256Hex } from '../../security/pbkdf2';

export const BACKUP_ENCRYPTION_FORMAT = 'zerotally-encrypted-backup';
export const BACKUP_ENCRYPTION_VERSION = 1;
export const BACKUP_PBKDF2_ITERATIONS = 100_000;
export const BACKUP_KEY_CHECK_MARKER = 'zerotally-backup-key-check-v1';

const ENVELOPE_PREFIX = `{"format":"${BACKUP_ENCRYPTION_FORMAT}",`;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_SALT_BYTES = 64;

export interface AesGcmBackend {
  encrypt(
    key: Uint8Array,
    iv: Uint8Array,
    plaintext: Uint8Array,
    aad: Uint8Array
  ): Promise<{ ciphertext: Uint8Array; tag: Uint8Array }>;
  decrypt(
    key: Uint8Array,
    iv: Uint8Array,
    ciphertext: Uint8Array,
    tag: Uint8Array,
    aad: Uint8Array
  ): Promise<Uint8Array>;
  randomBytes(length: number): Promise<Uint8Array>;
}

export interface SealedParts {
  iv: string;
  ciphertext: string;
  tag: string;
}

export interface EncryptedBackupEnvelope {
  format: typeof BACKUP_ENCRYPTION_FORMAT;
  version: typeof BACKUP_ENCRYPTION_VERSION;
  algorithm: 'AES-256-GCM';
  compression: 'gzip';
  kdf: { name: 'PBKDF2-HMAC-SHA256'; iterations: number; salt: string };
  nonce: string;
  ciphertext: string;
  tag: string;
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < bytes.length ? bytes[i + 1]! : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2]! : 0;
    out += BASE64_ALPHABET[a >>> 2]!;
    out += BASE64_ALPHABET[((a & 3) << 4) | (b >>> 4)]!;
    out += i + 1 < bytes.length ? BASE64_ALPHABET[((b & 15) << 2) | (c >>> 6)]! : '=';
    out += i + 2 < bytes.length ? BASE64_ALPHABET[c & 63]! : '=';
  }
  return out;
}

export function base64ToBytes(raw: string): Uint8Array {
  if (raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(raw)) {
    throw new Error('备份编码无效');
  }
  const padding = raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((raw.length / 4) * 3 - padding);
  let cursor = 0;
  for (let i = 0; i < raw.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(raw[i]!);
    const c1 = BASE64_ALPHABET.indexOf(raw[i + 1]!);
    const c2 = raw[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(raw[i + 2]!);
    const c3 = raw[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(raw[i + 3]!);
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error('备份编码无效');
    }
    if (cursor < out.length) out[cursor++] = (c0 << 2) | (c1 >>> 4);
    if (cursor < out.length) out[cursor++] = ((c1 & 15) << 4) | (c2 >>> 2);
    if (cursor < out.length) out[cursor++] = ((c2 & 3) << 6) | c3;
  }
  return out;
}

/** PBKDF2 盐值直接采用随机字节的规范 base64 文本，保证跨设备唯一且可随文件携带。 */
export function deriveBackupKeyBytes(
  password: string,
  saltBase64: string,
  iterations: number = BACKUP_PBKDF2_ITERATIONS
): Uint8Array {
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > 1_000_000) {
    throw new Error('备份派生参数无效');
  }
  const hex = pbkdf2Sha256Hex(password, saltBase64, iterations);
  const key = new Uint8Array(32);
  for (let i = 0; i < key.length; i += 1) {
    key[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return key;
}

export function envelopeAad(compression: 'gzip'): Uint8Array {
  return strToU8(`zerotally-backup:v1:AES-256-GCM:${compression}`);
}

function checkMarkerAad(): Uint8Array {
  return strToU8('zerotally-backup:v1:key-check');
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

async function sealBytes(
  key: Uint8Array,
  plaintext: Uint8Array,
  backend: AesGcmBackend,
  aad: Uint8Array
): Promise<SealedParts> {
  if (key.length !== 32) throw new Error('加密密钥长度必须为 256 位');
  const iv = await backend.randomBytes(NONCE_BYTES);
  const { ciphertext, tag } = await backend.encrypt(key, iv, plaintext, aad);
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
    tag: bytesToBase64(tag),
  };
}

async function openSealedBytes(
  key: Uint8Array,
  parts: SealedParts,
  backend: AesGcmBackend,
  aad: Uint8Array
): Promise<Uint8Array> {
  const iv = base64ToBytes(parts.iv);
  const ciphertext = base64ToBytes(parts.ciphertext);
  const tag = base64ToBytes(parts.tag);
  if (iv.length !== NONCE_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('加密备份校验参数无效');
  }
  return backend.decrypt(key, iv, ciphertext, tag, aad);
}

/** 生成供密码校验与设备密钥一致性检查使用的密封标记。 */
export async function encryptKeyCheck(
  key: Uint8Array,
  backend: AesGcmBackend
): Promise<SealedParts> {
  return sealBytes(key, strToU8(BACKUP_KEY_CHECK_MARKER), backend, checkMarkerAad());
}

export async function verifyKeyCheck(
  key: Uint8Array,
  check: SealedParts,
  backend: AesGcmBackend
): Promise<boolean> {
  try {
    const bytes = await openSealedBytes(key, check, backend, checkMarkerAad());
    return constantTimeEqual(bytes, strToU8(BACKUP_KEY_CHECK_MARKER));
  } catch {
    return false;
  }
}

export async function createRandomSalt(backend: AesGcmBackend): Promise<string> {
  return bytesToBase64(await backend.randomBytes(16));
}

/** 先 gzip 再 AES-256-GCM 封装，输出紧凑 JSON 信封字符串。 */
export async function encryptBackupEnvelope(
  plainJson: string,
  key: Uint8Array,
  saltBase64: string,
  backend: AesGcmBackend
): Promise<string> {
  const compressed = gzipSync(strToU8(plainJson), { level: 6 });
  const parts = await sealBytes(key, compressed, backend, envelopeAad('gzip'));
  const envelope: EncryptedBackupEnvelope = {
    format: BACKUP_ENCRYPTION_FORMAT,
    version: BACKUP_ENCRYPTION_VERSION,
    algorithm: 'AES-256-GCM',
    compression: 'gzip',
    kdf: {
      name: 'PBKDF2-HMAC-SHA256',
      iterations: BACKUP_PBKDF2_ITERATIONS,
      salt: saltBase64,
    },
    nonce: parts.iv,
    ciphertext: parts.ciphertext,
    tag: parts.tag,
  };
  return JSON.stringify(envelope);
}

export function isEncryptedBackupText(content: string): boolean {
  return content.trimStart().startsWith(ENVELOPE_PREFIX);
}

export function parseEncryptedBackupEnvelope(content: string): EncryptedBackupEnvelope | null {
  if (!isEncryptedBackupText(content)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('加密备份格式无效或已损坏');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('加密备份格式无效或已损坏');
  }
  const obj = parsed as Record<string, unknown>;
  const kdf = obj.kdf as Record<string, unknown> | undefined;
  if (
    obj.format !== BACKUP_ENCRYPTION_FORMAT ||
    obj.version !== BACKUP_ENCRYPTION_VERSION ||
    obj.algorithm !== 'AES-256-GCM' ||
    obj.compression !== 'gzip' ||
    !kdf ||
    kdf.name !== 'PBKDF2-HMAC-SHA256' ||
    typeof kdf.salt !== 'string' ||
    typeof obj.nonce !== 'string' ||
    typeof obj.ciphertext !== 'string' ||
    typeof obj.tag !== 'string'
  ) {
    throw new Error('不支持的加密备份格式或版本');
  }
  if (
    kdf.iterations !== BACKUP_PBKDF2_ITERATIONS ||
    base64ToBytes(kdf.salt).length === 0 ||
    base64ToBytes(kdf.salt).length > MAX_SALT_BYTES
  ) {
    throw new Error('不支持的加密备份派生参数');
  }
  return obj as unknown as EncryptedBackupEnvelope;
}

export async function decryptBackupEnvelope(
  envelope: EncryptedBackupEnvelope,
  key: Uint8Array,
  backend: AesGcmBackend
): Promise<string> {
  const compressed = await openSealedBytes(
    key,
    { iv: envelope.nonce, ciphertext: envelope.ciphertext, tag: envelope.tag },
    backend,
    envelopeAad('gzip')
  );
  let plain: Uint8Array;
  try {
    plain = gunzipSync(compressed);
  } catch {
    throw new Error('加密备份解压失败或文件已损坏');
  }
  return strFromU8(plain);
}
