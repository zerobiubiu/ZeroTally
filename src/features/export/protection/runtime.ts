import type { AesGcmBackend } from './envelope';

export interface BackupKeyStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface BackupProtectionRuntime {
  backend: AesGcmBackend;
  keyStore: BackupKeyStore;
}

const nativeAesBackend: AesGcmBackend = {
  async encrypt(key, iv, plaintext, aad) {
    const crypto = await import('expo-crypto');
    const imported = await crypto.AESEncryptionKey.import(key);
    const sealed = await crypto.aesEncryptAsync(plaintext, imported, {
      nonce: { bytes: iv },
      tagLength: 16,
      additionalData: aad,
    });
    const ciphertext = await sealed.ciphertext({ includeTag: false, encoding: 'bytes' });
    const tag = await sealed.tag('bytes');
    return { ciphertext, tag };
  },
  async decrypt(key, iv, ciphertext, tag, aad) {
    const crypto = await import('expo-crypto');
    const imported = await crypto.AESEncryptionKey.import(key);
    const sealed = crypto.AESSealedData.fromParts(iv, ciphertext, tag);
    return crypto.aesDecryptAsync(sealed, imported, {
      output: 'bytes',
      additionalData: aad,
    });
  },
  async randomBytes(length) {
    const crypto = await import('expo-crypto');
    return crypto.getRandomBytesAsync(length);
  },
};

const nativeKeyStore: BackupKeyStore = {
  async get(key) {
    const secureStore = await import('expo-secure-store');
    return secureStore.getItemAsync(key);
  },
  async set(key, value) {
    const secureStore = await import('expo-secure-store');
    await secureStore.setItemAsync(key, value);
  },
  async remove(key) {
    const secureStore = await import('expo-secure-store');
    await secureStore.deleteItemAsync(key);
  },
};

export function getDefaultBackupProtectionRuntime(): BackupProtectionRuntime {
  return { backend: nativeAesBackend, keyStore: nativeKeyStore };
}
