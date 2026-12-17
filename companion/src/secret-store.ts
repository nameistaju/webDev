import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ColabTokenStorageBackend } from '@wis/shared-types';
import { getDefaultCompanionDir } from './config.js';

const DPAPI_FILENAME = 'colab-token.dpapi';
const FALLBACK_FILENAME = 'colab-token.secret';

export interface SecretStoreOptions {
  readonly baseDir?: string;
  readonly disableOsKeychain?: boolean;
}

function getSecretPaths(options?: SecretStoreOptions): {
  readonly dir: string;
  readonly dpapiPath: string;
  readonly fallbackPath: string;
} {
  const dir = options?.baseDir ?? getDefaultCompanionDir();
  return {
    dir,
    dpapiPath: path.join(dir, DPAPI_FILENAME),
    fallbackPath: path.join(dir, FALLBACK_FILENAME),
  };
}

async function runPowerShellWithStdin(script: string, stdinText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 8_000, maxBuffer: 64 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) {
          reject(new Error('Windows DPAPI operation failed'));
          return;
        }
        resolve(stdout.trim());
      },
    );
    child.stdin?.end(stdinText, 'utf8');
  });
}

async function protectWithWindowsDpapi(secret: string): Promise<string> {
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Security',
    '$raw = [Console]::In.ReadToEnd()',
    '$bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)',
    '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Convert]::ToBase64String($enc)',
  ].join('; ');
  return runPowerShellWithStdin(psScript, secret);
}

async function unprotectWithWindowsDpapi(cipherBase64: string): Promise<string> {
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Security',
    '$b64 = ([Console]::In.ReadToEnd()).Trim()',
    '$enc = [Convert]::FromBase64String($b64)',
    '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[System.Text.Encoding]::UTF8.GetString($dec)',
  ].join('; ');
  return runPowerShellWithStdin(psScript, cipherBase64);
}

export async function saveColabBearerToken(
  rawToken: string,
  options?: SecretStoreOptions,
): Promise<{ readonly backend: ColabTokenStorageBackend }> {
  const token = rawToken.trim();
  if (!token) {
    await clearColabBearerToken(options);
    return { backend: 'none' };
  }

  const { dir, dpapiPath, fallbackPath } = getSecretPaths(options);
  await fs.mkdir(dir, { recursive: true });

  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const protectedBlob = await protectWithWindowsDpapi(token);
      if (protectedBlob.length > 0) {
        await fs.writeFile(dpapiPath, protectedBlob, { encoding: 'utf8', mode: 0o600 });
        await fs.rm(fallbackPath, { force: true }).catch(() => undefined);
        return { backend: 'windows-dpapi' };
      }
    } catch {
      // Fall back to user-only 0600 file if PowerShell/DPAPI is unavailable
    }
  }

  await fs.writeFile(fallbackPath, token, { encoding: 'utf8', mode: 0o600 });
  await fs.rm(dpapiPath, { force: true }).catch(() => undefined);
  return { backend: 'local-file-0600' };
}

export async function readColabBearerToken(options?: SecretStoreOptions): Promise<{
  readonly token: string | null;
  readonly backend: ColabTokenStorageBackend;
}> {
  const envToken =
    process.env['WIS_INFERENCE_TOKEN']?.trim() || process.env['WIS_COLAB_TOKEN']?.trim();
  if (envToken) {
    return { token: envToken, backend: 'env-var' };
  }

  const { dpapiPath, fallbackPath } = getSecretPaths(options);

  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const blob = (await fs.readFile(dpapiPath, 'utf8')).trim();
      if (blob) {
        const plain = (await unprotectWithWindowsDpapi(blob)).trim();
        if (plain) {
          return { token: plain, backend: 'windows-dpapi' };
        }
      }
    } catch {
      // Try fallback file
    }
  }

  try {
    const plain = (await fs.readFile(fallbackPath, 'utf8')).trim();
    if (plain) {
      return { token: plain, backend: 'local-file-0600' };
    }
  } catch {
    // Not stored
  }

  return { token: null, backend: 'none' };
}

export async function getColabTokenStatus(options?: SecretStoreOptions): Promise<{
  readonly hasToken: boolean;
  readonly backend: ColabTokenStorageBackend;
}> {
  if (process.env['WIS_INFERENCE_TOKEN']?.trim() || process.env['WIS_COLAB_TOKEN']?.trim()) {
    return { hasToken: true, backend: 'env-var' };
  }
  const { dpapiPath, fallbackPath } = getSecretPaths(options);
  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const stat = await fs.stat(dpapiPath);
      if (stat.size > 0) return { hasToken: true, backend: 'windows-dpapi' };
    } catch {
      // ignore
    }
  }
  try {
    const stat = await fs.stat(fallbackPath);
    if (stat.size > 0) return { hasToken: true, backend: 'local-file-0600' };
  } catch {
    // ignore
  }
  return { hasToken: false, backend: 'none' };
}

export async function clearColabBearerToken(options?: SecretStoreOptions): Promise<void> {
  const { dpapiPath, fallbackPath } = getSecretPaths(options);
  await fs.rm(dpapiPath, { force: true }).catch(() => undefined);
  await fs.rm(fallbackPath, { force: true }).catch(() => undefined);
}

const GEMINI_DPAPI_FILENAME = 'gemini-api-key.dpapi';
const GEMINI_FALLBACK_FILENAME = 'gemini-api-key.secret';

function getGeminiSecretPaths(options?: SecretStoreOptions): {
  readonly dir: string;
  readonly dpapiPath: string;
  readonly fallbackPath: string;
} {
  const dir = options?.baseDir ?? getDefaultCompanionDir();
  return {
    dir,
    dpapiPath: path.join(dir, GEMINI_DPAPI_FILENAME),
    fallbackPath: path.join(dir, GEMINI_FALLBACK_FILENAME),
  };
}

export async function saveGeminiApiKey(
  rawKey: string,
  options?: SecretStoreOptions,
): Promise<{ readonly backend: ColabTokenStorageBackend }> {
  const key = rawKey.trim();
  if (!key) {
    await clearGeminiApiKey(options);
    return { backend: 'none' };
  }

  const { dir, dpapiPath, fallbackPath } = getGeminiSecretPaths(options);
  await fs.mkdir(dir, { recursive: true });

  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const protectedBlob = await protectWithWindowsDpapi(key);
      if (protectedBlob.length > 0) {
        await fs.writeFile(dpapiPath, protectedBlob, { encoding: 'utf8', mode: 0o600 });
        await fs.rm(fallbackPath, { force: true }).catch(() => undefined);
        return { backend: 'windows-dpapi' };
      }
    } catch {
      // Fall back to user-only 0600 file if PowerShell/DPAPI is unavailable
    }
  }

  await fs.writeFile(fallbackPath, key, { encoding: 'utf8', mode: 0o600 });
  await fs.rm(dpapiPath, { force: true }).catch(() => undefined);
  return { backend: 'local-file-0600' };
}

export async function readGeminiApiKey(options?: SecretStoreOptions): Promise<{
  readonly apiKey: string | null;
  readonly backend: ColabTokenStorageBackend;
}> {
  const envKey = process.env['GEMINI_API_KEY']?.trim();
  if (envKey) {
    return { apiKey: envKey, backend: 'env-var' };
  }

  const { dpapiPath, fallbackPath } = getGeminiSecretPaths(options);

  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const blob = (await fs.readFile(dpapiPath, 'utf8')).trim();
      if (blob) {
        const plain = (await unprotectWithWindowsDpapi(blob)).trim();
        if (plain) {
          return { apiKey: plain, backend: 'windows-dpapi' };
        }
      }
    } catch {
      // Try fallback file
    }
  }

  try {
    const plain = (await fs.readFile(fallbackPath, 'utf8')).trim();
    if (plain) {
      return { apiKey: plain, backend: 'local-file-0600' };
    }
  } catch {
    // Not stored
  }

  return { apiKey: null, backend: 'none' };
}

export async function getGeminiApiKeyStatus(options?: SecretStoreOptions): Promise<{
  readonly hasApiKey: boolean;
  readonly backend: ColabTokenStorageBackend;
}> {
  if (process.env['GEMINI_API_KEY']?.trim()) {
    return { hasApiKey: true, backend: 'env-var' };
  }
  const { dpapiPath, fallbackPath } = getGeminiSecretPaths(options);
  if (process.platform === 'win32' && !options?.disableOsKeychain) {
    try {
      const stat = await fs.stat(dpapiPath);
      if (stat.size > 0) return { hasApiKey: true, backend: 'windows-dpapi' };
    } catch {
      // ignore
    }
  }
  try {
    const stat = await fs.stat(fallbackPath);
    if (stat.size > 0) return { hasApiKey: true, backend: 'local-file-0600' };
  } catch {
    // ignore
  }
  return { hasApiKey: false, backend: 'none' };
}

export async function clearGeminiApiKey(options?: SecretStoreOptions): Promise<void> {
  const { dpapiPath, fallbackPath } = getGeminiSecretPaths(options);
  await fs.rm(dpapiPath, { force: true }).catch(() => undefined);
  await fs.rm(fallbackPath, { force: true }).catch(() => undefined);
}
