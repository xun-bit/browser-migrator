import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type PasswordBlobKind = 'v10' | 'v11' | 'v20' | 'dpapi_legacy' | 'empty';

export interface LocalStateKeyResult {
  masterKey: Buffer | null;
  hasAppBoundKey: boolean;
  error?: string;
}

export interface DpapiProvider {
  unprotect(encrypted: Buffer): Promise<Buffer>;
  protect(plain: Buffer): Promise<Buffer>;
}

/**
 * Default Windows DPAPI provider backed by .NET System.Security.Cryptography.ProtectedData
 * via built-in powershell.exe (CurrentUser scope). Zero native C++ addons required.
 */
export const windowsDpapiProvider: DpapiProvider = {
  async unprotect(encrypted: Buffer): Promise<Buffer> {
    if (process.platform !== 'win32') {
      throw new Error('Windows DPAPI is only available on Windows.');
    }
    const b64 = encrypted.toString('base64');
    const script = [
      'Add-Type -AssemblyName System.Security',
      `$bytes = [Convert]::FromBase64String('${b64}')`,
      '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Console]::Out.Write([Convert]::ToBase64String($dec))',
    ].join('; ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000 },
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new Error('DPAPI unprotect returned empty output.');
    }
    return Buffer.from(trimmed, 'base64');
  },

  async protect(plain: Buffer): Promise<Buffer> {
    if (process.platform !== 'win32') {
      throw new Error('Windows DPAPI is only available on Windows.');
    }
    const b64 = plain.toString('base64');
    const script = [
      'Add-Type -AssemblyName System.Security',
      `$bytes = [Convert]::FromBase64String('${b64}')`,
      '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Console]::Out.Write([Convert]::ToBase64String($enc))',
    ].join('; ');

    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000 },
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      throw new Error('DPAPI protect returned empty output.');
    }
    return Buffer.from(trimmed, 'base64');
  },
};

/**
 * Classifies a Chromium encrypted password_value blob.
 */
export function classifyPasswordBlob(blob: Buffer | Uint8Array | null | undefined): PasswordBlobKind {
  if (!blob || blob.length === 0) return 'empty';
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  if (buf.length >= 3) {
    const prefix = buf.subarray(0, 3).toString('ascii');
    if (prefix === 'v10') return 'v10';
    if (prefix === 'v11') return 'v11';
    if (prefix === 'v20') return 'v20';
  }
  return 'dpapi_legacy';
}

/**
 * Reads and unwraps a Chromium browser's AES-256-GCM master key from its Local State file.
 */
export async function readChromiumMasterKey(
  localStatePath: string,
  dpapi: DpapiProvider = windowsDpapiProvider,
): Promise<LocalStateKeyResult> {
  try {
    const raw = await fs.readFile(localStatePath, 'utf-8');
    const parsed = JSON.parse(raw) as {
      os_crypt?: {
        encrypted_key?: string;
        app_bound_encrypted_key?: string;
      };
    };

    const hasAppBoundKey = Boolean(parsed.os_crypt?.app_bound_encrypted_key);
    const encKeyB64 = parsed.os_crypt?.encrypted_key;
    if (!encKeyB64) {
      return {
        masterKey: null,
        hasAppBoundKey,
        error: 'Local State 中未找到 os_crypt.encrypted_key',
      };
    }

    const rawBytes = Buffer.from(encKeyB64, 'base64');
    // Standard Chromium prefix is ASCII "DPAPI" (5 bytes)
    const dpapiPrefix = rawBytes.subarray(0, 5).toString('ascii');
    if (dpapiPrefix !== 'DPAPI') {
      return {
        masterKey: null,
        hasAppBoundKey,
        error: `未知的密钥前缀: ${dpapiPrefix}`,
      };
    }

    const encryptedKey = rawBytes.subarray(5);
    const masterKey = await dpapi.unprotect(encryptedKey);
    return { masterKey, hasAppBoundKey };
  } catch (err) {
    return {
      masterKey: null,
      hasAppBoundKey: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Decrypts a Chromium v10/v11 AES-256-GCM password blob using the 32-byte master key.
 */
export function decryptChromiumV10(blob: Buffer | Uint8Array, masterKey: Buffer): string {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  const prefix = buf.subarray(0, 3).toString('ascii');
  if (prefix !== 'v10' && prefix !== 'v11') {
    throw new Error(`Unsupported blob prefix for AES-GCM decryption: ${prefix}`);
  }
  if (buf.length < 3 + 12 + 16) {
    throw new Error('Encrypted blob is too short.');
  }

  const nonce = buf.subarray(3, 15); // 12 bytes
  const authTag = buf.subarray(buf.length - 16); // 16 bytes
  const ciphertext = buf.subarray(15, buf.length - 16);

  const decipher = crypto.createDecipheriv('aes-256-gcm', masterKey, nonce);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf-8');
}

/**
 * Encrypts a plaintext password into a Chromium v10 AES-256-GCM blob using target browser's master key.
 */
export function encryptChromiumV10(plaintext: string, masterKey: Buffer): Buffer {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', masterKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('v10', 'ascii'), nonce, ciphertext, authTag]);
}
