import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export interface CompanionRuntimeSettings {
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly token: string;
  readonly approvedRootDir: string;
  readonly allowPrivateNetworksDefault: boolean;
  readonly configPath: string;
}

interface PersistedCompanionFile {
  readonly token?: string;
  readonly approvedRootDir?: string;
}

export function getDefaultCompanionDir(): string {
  return path.join(os.homedir(), '.web-inspector-studio');
}

export async function ensureCompanionRuntimeSettings(options?: {
  readonly port?: number;
  readonly token?: string;
  readonly approvedRootDir?: string;
  readonly configPath?: string;
  readonly allowPrivateNetworksDefault?: boolean;
}): Promise<CompanionRuntimeSettings> {
  const defaultDir = getDefaultCompanionDir();
  const configPath =
    options?.configPath ??
    process.env['WIS_COMPANION_CONFIG'] ??
    path.join(defaultDir, 'companion-config.json');

  await fs.mkdir(path.dirname(configPath), { recursive: true });

  let existing: PersistedCompanionFile = {};
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      existing = parsed;
    }
  } catch {
    // First install: generate new config
  }

  const token =
    options?.token ??
    process.env['WIS_COMPANION_TOKEN'] ??
    (typeof existing.token === 'string' && existing.token.length >= 32
      ? existing.token
      : crypto.randomBytes(32).toString('hex'));

  const approvedRootDir = path.resolve(
    options?.approvedRootDir ??
      process.env['WIS_OUTPUT_ROOT'] ??
      (typeof existing.approvedRootDir === 'string' && existing.approvedRootDir.trim()
        ? existing.approvedRootDir
        : path.join(defaultDir, 'exports')),
  );

  await fs.mkdir(approvedRootDir, { recursive: true });

  if (existing.token !== token || existing.approvedRootDir !== approvedRootDir) {
    await fs.writeFile(configPath, JSON.stringify({ token, approvedRootDir }, null, 2), {
      mode: 0o600,
    });
  }

  const envPort = Number(process.env['WIS_COMPANION_PORT']);
  const port =
    typeof options?.port === 'number' && Number.isInteger(options.port) && options.port >= 0
      ? options.port
      : Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535
        ? envPort
        : 47832;

  return {
    host: '127.0.0.1',
    port,
    token,
    approvedRootDir,
    allowPrivateNetworksDefault: Boolean(options?.allowPrivateNetworksDefault),
    configPath,
  };
}
