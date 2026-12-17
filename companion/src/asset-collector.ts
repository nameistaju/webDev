import type { ClonedAssetItem } from '@wis/shared-types';
import crypto from 'node:crypto';
import path from 'node:path';
import {
  pinnedHttpFetch,
  validateNetworkDestinationWithIps,
  type ValidatedNetworkTarget,
} from './security.js';
import type { BinaryAssetFile } from './zip-packager.js';

const MAX_SINGLE_ASSET_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ASSETS_BYTES = 50 * 1024 * 1024;
const ASSET_TIMEOUT_MS = 10_000;
const CONCURRENCY = 4;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/x-icon': '.ico',
  'image/vnd.microsoft.icon': '.ico',
  'font/woff2': '.woff2',
  'font/woff': '.woff',
  'font/ttf': '.ttf',
  'application/font-woff': '.woff',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
};

export function createSafeAssetFilename(
  sourceUrl: string,
  mimeType: string | null,
  usedNames: Set<string>,
  index: number,
): string {
  let rawBase = `asset-${index}`;
  let ext = '';
  try {
    const parsed = new URL(sourceUrl);
    const base = path.posix.basename(parsed.pathname);
    if (base && base !== '/') {
      let decoded = base;
      try {
        decoded = decodeURIComponent(base);
      } catch {
        decoded = base;
      }
      const parsedName = path.posix.parse(decoded);
      rawBase = parsedName.name || rawBase;
      ext = parsedName.ext.toLowerCase();
    }
  } catch {
    // fallback name
  }

  if (!ext && mimeType) {
    const cleanMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    ext = MIME_TO_EXT[cleanMime] ?? '';
  }

  if (!/^\.[a-z0-9]{1,8}$/i.test(ext)) {
    ext = '.bin';
  }

  const safeStem =
    rawBase
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42) || `asset-${index}`;

  let candidate = `${safeStem}${ext}`;
  let suffix = 2;
  while (usedNames.has(candidate)) {
    candidate = `${safeStem}-${suffix}${ext}`;
    suffix += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

export async function collectAssetsSafely(
  assets: readonly ClonedAssetItem[],
  options: {
    readonly allowPrivateNetworks: boolean;
    readonly signal?: AbortSignal;
    readonly onProgress?: (downloadedCount: number, failedCount: number) => void;
  },
): Promise<{
  readonly items: readonly ClonedAssetItem[];
  readonly binaryFiles: readonly BinaryAssetFile[];
  readonly urlToLocalPath: ReadonlyMap<string, string>;
}> {
  const deduped = new Map<string, ClonedAssetItem>();
  for (const asset of assets) {
    if (!deduped.has(asset.sourceUrl)) {
      deduped.set(asset.sourceUrl, asset);
    }
  }

  const uniqueAssets = Array.from(deduped.values());
  const usedFilenames = new Set<string>();
  const urlToLocalPath = new Map<string, string>();
  const binaryFiles: BinaryAssetFile[] = [];
  const hashToLocalPath = new Map<string, string>();
  const results: (ClonedAssetItem | undefined)[] = Array.from({ length: uniqueAssets.length });

  let totalBytesCollected = 0;
  let downloadedCount = 0;
  let failedCount = 0;
  let cursor = 0;

  const processOne = async (idx: number): Promise<void> => {
    const asset = uniqueAssets[idx];
    if (!asset) return;

    if (options.signal?.aborted) {
      results[idx] = { ...asset, status: 'failed', reason: 'Cancelled before download' };
      failedCount += 1;
      return;
    }

    let validatedTarget: ValidatedNetworkTarget;
    try {
      validatedTarget = await validateNetworkDestinationWithIps(asset.sourceUrl, {
        allowPrivateNetworks: options.allowPrivateNetworks,
      });
    } catch (err) {
      results[idx] = {
        ...asset,
        status: 'blocked',
        reason: err instanceof Error ? err.message : 'Asset destination blocked by security policy',
      };
      failedCount += 1;
      options.onProgress?.(downloadedCount, failedCount);
      return;
    }

    if (totalBytesCollected >= MAX_TOTAL_ASSETS_BYTES) {
      results[idx] = {
        ...asset,
        status: 'failed',
        reason: 'Total project asset budget (50 MB) reached; remote URL preserved instead.',
      };
      failedCount += 1;
      options.onProgress?.(downloadedCount, failedCount);
      return;
    }

    const controller = new AbortController();
    const abortRelay = () => controller.abort();
    options.signal?.addEventListener('abort', abortRelay, { once: true });
    const timer = setTimeout(() => controller.abort(), ASSET_TIMEOUT_MS);

    try {
      const response = await pinnedHttpFetch(validatedTarget, {
        method: 'GET',
        timeoutMs: ASSET_TIMEOUT_MS,
        maxBytes: MAX_SINGLE_ASSET_BYTES,
        signal: controller.signal,
      });

      if (response.statusCode >= 300 && response.statusCode < 400) {
        results[idx] = {
          ...asset,
          status: 'blocked',
          reason: `HTTP redirect (${response.statusCode}) not followed automatically to prevent unvalidated asset redirects.`,
        };
        failedCount += 1;
        return;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        results[idx] = {
          ...asset,
          status: response.statusCode === 401 || response.statusCode === 403 ? 'blocked' : 'failed',
          reason: `HTTP ${response.statusCode} ${response.statusMessage || 'Error'}`,
        };
        failedCount += 1;
        return;
      }

      const contentLength = Number(response.headers['content-length'] ?? '0');
      if (contentLength > MAX_SINGLE_ASSET_BYTES) {
        results[idx] = {
          ...asset,
          status: 'failed',
          reason: `Asset exceeds 10 MB per-file safety limit (${contentLength} bytes).`,
        };
        failedCount += 1;
        return;
      }

      const mimeType = response.headers['content-type'] ?? null;
      const bytes = new Uint8Array(response.body);
      if (bytes.byteLength > MAX_SINGLE_ASSET_BYTES) {
        results[idx] = {
          ...asset,
          status: 'failed',
          reason: `Asset payload exceeds 10 MB limit.`,
        };
        failedCount += 1;
        return;
      }
      if (totalBytesCollected + bytes.byteLength > MAX_TOTAL_ASSETS_BYTES) {
        results[idx] = {
          ...asset,
          status: 'failed',
          reason: 'Total project asset budget exceeded.',
        };
        failedCount += 1;
        return;
      }

      totalBytesCollected += bytes.byteLength;
      const digest = crypto.createHash('sha256').update(bytes).digest('hex');
      const existingLocal = hashToLocalPath.get(digest);
      let publicRelPath: string;
      let importRelPath: string;

      if (existingLocal) {
        publicRelPath = `public/${existingLocal.replace(/^\.\//, '')}`;
        importRelPath = existingLocal;
      } else {
        const filename = createSafeAssetFilename(asset.sourceUrl, mimeType, usedFilenames, idx + 1);
        importRelPath = `./assets/${filename}`;
        publicRelPath = `public/assets/${filename}`;
        hashToLocalPath.set(digest, importRelPath);
        binaryFiles.push({
          relativePath: publicRelPath,
          bytes,
        });
      }

      urlToLocalPath.set(asset.sourceUrl, importRelPath);
      downloadedCount += 1;
      results[idx] = {
        ...asset,
        localPath: publicRelPath,
        mimeType,
        byteSize: bytes.byteLength,
        status: 'downloaded',
      };
    } catch (err) {
      results[idx] = {
        ...asset,
        status: 'failed',
        reason: err instanceof Error ? err.message : 'Network fetch error',
      };
      failedCount += 1;
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abortRelay);
      options.onProgress?.(downloadedCount, failedCount);
    }
  };

  const workers = Array.from({ length: Math.min(CONCURRENCY, uniqueAssets.length) }, async () => {
    while (cursor < uniqueAssets.length) {
      if (options.signal?.aborted) break;
      const nextIdx = cursor;
      cursor += 1;
      await processOne(nextIdx);
    }
  });
  await Promise.all(workers);

  return {
    items: results.filter((r): r is ClonedAssetItem => Boolean(r)),
    binaryFiles,
    urlToLocalPath,
  };
}
