import { randomBytes as nodeRandomBytes, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createNodeTestDatabase } from '../../../db/node-test-client';
import { initializeSchema } from '../../../db/schema';
import type { SqlExecutor } from '../../../db/types';
import {
  BACKUP_ENCRYPTION_FORMAT,
  type AesGcmBackend,
} from './envelope';
import {
  BackupKeyUnavailableError,
  BackupPasswordRequiredError,
  changeBackupProtectionPassword,
  disableBackupProtection,
  enableBackupProtection,
  getBackupProtectionStatus,
  isBackupEncryptionEnabled,
  openBackup,
  protectBackup,
} from './index';
import type { BackupKeyStore, BackupProtectionRuntime } from './runtime';

function createNodeBackend(): AesGcmBackend {
  return {
    async encrypt(key, iv, plaintext, aad) {
      const cryptoKey = await webcrypto.subtle.importKey(
        'raw',
        key as unknown as BufferSource,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );
      const sealed = new Uint8Array(
        await webcrypto.subtle.encrypt(
          {
            name: 'AES-GCM',
            iv: iv as unknown as BufferSource,
            additionalData: aad as unknown as BufferSource,
          },
          cryptoKey,
          plaintext as unknown as BufferSource
        )
      );
      return {
        ciphertext: sealed.slice(0, sealed.length - 16),
        tag: sealed.slice(sealed.length - 16),
      };
    },
    async decrypt(key, iv, ciphertext, tag, aad) {
      const cryptoKey = await webcrypto.subtle.importKey(
        'raw',
        key as unknown as BufferSource,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );
      const combined = new Uint8Array(ciphertext.length + tag.length);
      combined.set(ciphertext);
      combined.set(tag, ciphertext.length);
      return new Uint8Array(
        await webcrypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: iv as unknown as BufferSource,
            additionalData: aad as unknown as BufferSource,
          },
          cryptoKey,
          combined as unknown as BufferSource
        )
      );
    },
    async randomBytes(length) {
      return new Uint8Array(nodeRandomBytes(length));
    },
  };
}

interface MemoryKeyStore extends BackupKeyStore {
  dump(): Map<string, string>;
}

function createMemoryKeyStore(): MemoryKeyStore {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async set(key, value) {
      store.set(key, value);
    },
    async remove(key) {
      store.delete(key);
    },
    dump: () => store,
  };
}

describe('备份保护：独立密码 + AES-256-GCM 加密信封', () => {
  let db: SqlExecutor;
  let close: () => void;
  let keyStore: MemoryKeyStore;
  let runtime: BackupProtectionRuntime;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    keyStore = createMemoryKeyStore();
    runtime = { backend: createNodeBackend(), keyStore };
  });

  afterEach(() => {
    close();
  });

  it('开启加密后导出为可解密的加密信封，关闭后恢复明文导出且不误读旧明文', async () => {
    const legacyPlain = '{"legacy":true,"version":1}';
    expect(await openBackup(db, legacyPlain, undefined, runtime)).toBe(legacyPlain);

    await enableBackupProtection(db, 'backup-pass-1', runtime);
    expect(await getBackupProtectionStatus(db, runtime)).toEqual({
      enabled: true,
      hasDeviceKey: true,
    });
    expect(await isBackupEncryptionEnabled(db)).toBe(true);

    const plainJson = JSON.stringify({ secret: 'wallet 88.88', accounts: [1, 2, 3] });
    const protectedText = await protectBackup(db, plainJson, runtime);
    expect(protectedText.startsWith(`{"format":"${BACKUP_ENCRYPTION_FORMAT}"`)).toBe(true);
    expect(protectedText).not.toContain('wallet 88.88');

    // 本机设备密钥自动解密；显式备份密码同样可解密
    expect(await openBackup(db, protectedText, undefined, runtime)).toBe(plainJson);
    expect(await openBackup(db, protectedText, 'backup-pass-1', runtime)).toBe(plainJson);

    await expect(
      openBackup(db, protectedText, 'wrong-password', runtime)
    ).rejects.toBeInstanceOf(BackupPasswordRequiredError);

    // 篡改密文必须拒绝
    const tampered = protectedText.replace(
      /"ciphertext":"(.)/,
      (_match, first: string) => `"ciphertext":"${first === 'A' ? 'B' : 'A'}`
    );
    expect(tampered).not.toBe(protectedText);
    await expect(
      openBackup(db, tampered, 'backup-pass-1', runtime)
    ).rejects.toBeInstanceOf(BackupPasswordRequiredError);

    // 修改密码后：新备份用新密码/新设备密钥，旧加密备份仍可用旧密码解锁
    await changeBackupProtectionPassword(db, 'backup-pass-1', 'backup-pass-2', runtime);
    const newProtected = await protectBackup(db, plainJson, runtime);
    expect(await openBackup(db, newProtected, undefined, runtime)).toBe(plainJson);
    expect(await openBackup(db, newProtected, 'backup-pass-2', runtime)).toBe(plainJson);
    await expect(
      openBackup(db, newProtected, 'backup-pass-1', runtime)
    ).rejects.toBeInstanceOf(BackupPasswordRequiredError);
    expect(await openBackup(db, protectedText, 'backup-pass-1', runtime)).toBe(plainJson);

    // 关闭必须校验当前密码，关闭后导出恢复明文
    await expect(
      disableBackupProtection(db, 'backup-pass-1', runtime)
    ).rejects.toThrow('当前备份密码不正确');
    await disableBackupProtection(db, 'backup-pass-2', runtime);
    expect(await getBackupProtectionStatus(db, runtime)).toEqual({
      enabled: false,
      hasDeviceKey: false,
    });
    expect(await protectBackup(db, plainJson, runtime)).toBe(plainJson);
  });

  it('设备密钥丢失时失败关闭：拒绝静默回退明文，仍允许显式密码解锁并重新设置', async () => {
    await enableBackupProtection(db, 'backup-pass-1', runtime);
    const protectedText = await protectBackup(db, '{"a":1}', runtime);
    keyStore.dump().clear();

    expect(await getBackupProtectionStatus(db, runtime)).toEqual({
      enabled: true,
      hasDeviceKey: false,
    });
    await expect(protectBackup(db, '{"a":2}', runtime)).rejects.toBeInstanceOf(
      BackupKeyUnavailableError
    );
    await expect(
      openBackup(db, protectedText, undefined, runtime)
    ).rejects.toBeInstanceOf(BackupPasswordRequiredError);
    expect(await openBackup(db, protectedText, 'backup-pass-1', runtime)).toBe('{"a":1}');

    // 再次启用会被阻止，但用当前密码重设可恢复设备密钥
    await expect(enableBackupProtection(db, 'backup-pass-1', runtime)).rejects.toThrow(
      '备份加密已开启'
    );
    await changeBackupProtectionPassword(db, 'backup-pass-1', 'backup-pass-2', runtime);
    expect(await openBackup(db, await protectBackup(db, '{"b":3}', runtime), undefined, runtime)).toBe(
      '{"b":3}'
    );
  });

  it('拒绝短密码、重复开启、相同新密码与未开启时关闭', async () => {
    await expect(enableBackupProtection(db, 'short', runtime)).rejects.toThrow('至少需要 8 个字符');
    await expect(enableBackupProtection(db, '        ', runtime)).rejects.toThrow('不能全为空格');
    await expect(disableBackupProtection(db, 'backup-pass-1', runtime)).rejects.toThrow(
      '尚未启用备份加密'
    );

    await enableBackupProtection(db, 'backup-pass-1', runtime);
    await expect(enableBackupProtection(db, 'backup-pass-2', runtime)).rejects.toThrow(
      '备份加密已开启'
    );
    await expect(
      changeBackupProtectionPassword(db, 'backup-pass-1', 'backup-pass-1', runtime)
    ).rejects.toThrow('不能与当前备份密码相同');
  });
});
