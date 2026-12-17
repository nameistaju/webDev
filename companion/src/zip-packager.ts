import type { GeneratedProjectFileEntry } from '@wis/shared-types';
import fs from 'node:fs/promises';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import { resolveSafeProjectFilePath } from './security.js';

export interface BinaryAssetFile {
  readonly relativePath: string;
  readonly bytes: Uint8Array;
}

export async function writeValidatedProjectToDisk(
  projectDir: string,
  files: readonly GeneratedProjectFileEntry[],
  binaryAssets: readonly BinaryAssetFile[],
): Promise<void> {
  for (const file of files) {
    const absPath = resolveSafeProjectFilePath(projectDir, file.relativePath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, file.content, 'utf8');
  }

  for (const asset of binaryAssets) {
    const absPath = resolveSafeProjectFilePath(projectDir, asset.relativePath);
    await fs.mkdir(path.dirname(absPath), { recursive: true });
    await fs.writeFile(absPath, asset.bytes);
  }
}

export function packageProjectZip(
  files: readonly GeneratedProjectFileEntry[],
  binaryAssets: readonly BinaryAssetFile[],
  rootFolderName = 'cloned-website',
): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  const prefix = rootFolderName.replace(/[^a-z0-9-_]/gi, '') || 'cloned-website';

  for (const file of files) {
    const normalized = file.relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
    if (normalized.split('/').some((seg) => seg === '..' || seg === '.')) continue;
    entries[`${prefix}/${normalized}`] = strToU8(file.content);
  }

  for (const asset of binaryAssets) {
    const normalized = asset.relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
    if (normalized.split('/').some((seg) => seg === '..' || seg === '.')) continue;
    entries[`${prefix}/${normalized}`] = asset.bytes;
  }

  return zipSync(entries, { level: 6 });
}
