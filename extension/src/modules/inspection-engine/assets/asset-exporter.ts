import type {
  AssetCategory,
  AssetCollection,
  AssetDownloadItemOutcome,
  AssetDuplicateGroup,
  AssetScanResult,
  ExtractedAsset,
  GltfParsedMetadata,
} from '@wis/shared-types';
import { zipSync } from 'fflate';
import { downloadBlob } from '../../shared/download.js';
import { sanitizeFilename } from './asset-normalizer.js';

export function toSafeSvgPreviewDataUri(inlineMarkup: string | undefined): string | null {
  if (!inlineMarkup) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(inlineMarkup)}`;
}

export function canAttemptAssetDownload(asset: ExtractedAsset): {
  readonly supported: boolean;
  readonly reason?: string;
} {
  if (asset.subtype === 'icon-font' || asset.resolvedUrl.startsWith('icon-font://')) {
    return {
      supported: false,
      reason:
        'Icon-font glyph detected without a direct file URL; check the Fonts tab for @font-face files.',
    };
  }
  if (asset.originRelation === 'inline' && !asset.metadata.inlineMarkup) {
    return {
      supported: false,
      reason: 'Inline asset markup is unavailable.',
    };
  }
  if (
    asset.originRelation !== 'inline' &&
    asset.originRelation !== 'data' &&
    asset.originRelation !== 'blob' &&
    !asset.resolvedUrl.startsWith('http://') &&
    !asset.resolvedUrl.startsWith('https://')
  ) {
    return {
      supported: false,
      reason: 'Unsupported asset URL scheme.',
    };
  }
  return { supported: true };
}

function decodeDataUriToUint8Array(dataUrl: string): {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
} {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Malformed data URI');
  }
  const meta = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const parts = meta.split(';');
  const mimeType = parts[0]?.trim().toLowerCase() || 'application/octet-stream';
  if (
    mimeType.includes('text/html') ||
    mimeType.includes('application/xhtml') ||
    mimeType.includes('javascript')
  ) {
    throw new Error('Refusing to export executable or HTML payload');
  }
  const isBase64 = parts.some((p) => p.trim().toLowerCase() === 'base64');

  if (isBase64) {
    const binary = atob(payload.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { bytes, mimeType };
  }

  const decoded = decodeURIComponent(payload);
  return { bytes: new TextEncoder().encode(decoded), mimeType };
}

async function resolveAssetBytes(asset: ExtractedAsset): Promise<{
  readonly bytes: Uint8Array;
  readonly mimeType: string;
}> {
  const check = canAttemptAssetDownload(asset);
  if (!check.supported) {
    throw new Error(check.reason ?? 'Asset cannot be downloaded');
  }

  if (asset.originRelation === 'inline' && asset.metadata.inlineMarkup) {
    return {
      bytes: new TextEncoder().encode(asset.metadata.inlineMarkup),
      mimeType: 'image/svg+xml;charset=utf-8',
    };
  }

  if (asset.originRelation === 'data') {
    return decodeDataUriToUint8Array(asset.resolvedUrl);
  }

  let response: Response;
  try {
    response = await fetch(asset.resolvedUrl, {
      mode: 'cors',
      credentials: 'same-origin',
    });
  } catch {
    throw new Error(
      asset.originRelation === 'cross-origin'
        ? 'Blocked by cross-origin (CORS) restriction — use Open Source instead.'
        : 'Network request failed while fetching asset.',
    );
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching asset`);
  }

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
    throw new Error('Server returned HTML page instead of an asset file.');
  }

  const buf = await response.arrayBuffer();
  return {
    bytes: new Uint8Array(buf),
    mimeType: contentType || asset.mimeType || 'application/octet-stream',
  };
}

export function triggerBlobDownload(doc: Document, filename: string, blob: Blob): boolean {
  return downloadBlob(doc, sanitizeFilename(filename, 'asset'), blob, { fallbackName: 'asset' });
}

export async function downloadSingleAsset(
  doc: Document,
  asset: ExtractedAsset,
): Promise<AssetDownloadItemOutcome> {
  try {
    const { bytes, mimeType } = await resolveAssetBytes(asset);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mimeType });
    if (!triggerBlobDownload(doc, asset.filename, blob)) {
      throw new Error('Browser download trigger unavailable in current document.');
    }
    return {
      assetId: asset.id,
      filename: asset.filename,
      ok: true,
      byteSize: bytes.byteLength,
    };
  } catch (err) {
    return {
      assetId: asset.id,
      filename: asset.filename,
      ok: false,
      error: err instanceof Error ? err.message : 'Download failed',
    };
  }
}

function makeUniqueZipFilename(desired: string, used: Set<string>): string {
  const safePath = desired
    .split('/')
    .filter(Boolean)
    .map((segment) => sanitizeFilename(segment, 'asset'))
    .join('/');
  const safe = safePath || 'asset';
  if (!used.has(safe)) {
    used.add(safe);
    return safe;
  }
  const slashIdx = safe.lastIndexOf('/');
  const dir = slashIdx >= 0 ? safe.slice(0, slashIdx + 1) : '';
  const leaf = slashIdx >= 0 ? safe.slice(slashIdx + 1) : safe;
  const dotIdx = leaf.lastIndexOf('.');
  const stem = dotIdx > 0 ? leaf.slice(0, dotIdx) : leaf;
  const ext = dotIdx > 0 ? leaf.slice(dotIdx) : '';
  let counter = 2;
  while (used.has(`${dir}${stem}-${counter}${ext}`)) {
    counter += 1;
  }
  const unique = `${dir}${stem}-${counter}${ext}`;
  used.add(unique);
  return unique;
}

export interface ZipExportProgress {
  readonly completed: number;
  readonly total: number;
  readonly failedCount: number;
  readonly currentFilename: string;
}

export interface ZipExportOptions {
  readonly organizeByCategory?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: ZipExportProgress) => void;
}

export interface SelectedAssetsZipResult {
  readonly ok: boolean;
  readonly exportedCount: number;
  readonly failedCount: number;
  readonly duplicateSkippedCount: number;
  readonly partialFailure: boolean;
  readonly cancelled?: boolean;
  readonly outcomes: readonly AssetDownloadItemOutcome[];
  readonly warning?: string;
  readonly error?: string;
}

function categoryFolderName(category: AssetCategory): string {
  switch (category) {
    case 'raster-image':
      return 'images';
    case 'svg':
      return 'svgs';
    case 'icon':
      return 'icons';
    case 'font':
      return 'fonts';
    case 'video':
      return 'videos';
    case 'audio':
      return 'audio';
    case 'background-image':
      return 'backgrounds';
    case '3d-model':
      return '3d-models';
    case 'document':
      return 'documents';
  }
}

export async function downloadSelectedAssetsZip(
  doc: Document,
  assets: readonly ExtractedAsset[],
  zipFilename = 'web-inspector-assets.zip',
  options: ZipExportOptions = {},
): Promise<SelectedAssetsZipResult> {
  if (assets.length === 0) {
    return {
      ok: false,
      exportedCount: 0,
      failedCount: 0,
      duplicateSkippedCount: 0,
      partialFailure: false,
      outcomes: [],
      error: 'Select at least one asset to package.',
    };
  }

  const uniqueAssets: ExtractedAsset[] = [];
  const seenResolvedUrls = new Set<string>();
  let duplicateSkippedCount = 0;

  for (const asset of assets) {
    if (seenResolvedUrls.has(asset.resolvedUrl)) {
      duplicateSkippedCount += 1;
      continue;
    }
    seenResolvedUrls.add(asset.resolvedUrl);
    uniqueAssets.push(asset);
  }

  const files: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>(['assets-manifest.json']);
  const outcomes: AssetDownloadItemOutcome[] = [];
  let exportedCount = 0;
  let completed = 0;
  const maxConcurrency = 4;
  let nextIdx = 0;

  const worker = async (): Promise<void> => {
    while (nextIdx < uniqueAssets.length) {
      if (options.signal?.aborted) return;
      const idx = nextIdx;
      nextIdx += 1;
      const asset = uniqueAssets[idx]!;
      try {
        const { bytes } = await resolveAssetBytes(asset);
        if (options.signal?.aborted) return;
        const desired = options.organizeByCategory
          ? `${categoryFolderName(asset.category)}/${sanitizeFilename(asset.filename, 'asset')}`
          : asset.filename;
        const entryName = makeUniqueZipFilename(desired, usedNames);
        files[entryName] = bytes;
        exportedCount += 1;
        outcomes.push({
          assetId: asset.id,
          filename: entryName,
          ok: true,
          byteSize: bytes.byteLength,
        });
      } catch (err) {
        outcomes.push({
          assetId: asset.id,
          filename: asset.filename,
          ok: false,
          error: err instanceof Error ? err.message : 'Skipped due to error',
        });
      } finally {
        completed += 1;
        options.onProgress?.({
          completed,
          total: uniqueAssets.length,
          failedCount: outcomes.filter((o) => !o.ok).length,
          currentFilename: asset.filename,
        });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(maxConcurrency, uniqueAssets.length) }, () => worker()),
  );

  if (options.signal?.aborted) {
    return {
      ok: false,
      exportedCount: 0,
      failedCount: outcomes.filter((o) => !o.ok).length,
      duplicateSkippedCount,
      partialFailure: false,
      cancelled: true,
      outcomes,
      error: 'ZIP export cancelled by user.',
    };
  }

  const failedCount = outcomes.filter((o) => !o.ok).length;

  if (exportedCount === 0) {
    return {
      ok: false,
      exportedCount: 0,
      failedCount,
      duplicateSkippedCount,
      partialFailure: false,
      outcomes,
      error: 'None of the selected assets could be packaged (check CORS or unavailable URLs).',
    };
  }

  files['assets-manifest.json'] = new TextEncoder().encode(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        exportedCount,
        failedCount,
        duplicateSkippedCount,
        partialFailure: failedCount > 0,
        outcomes,
        assets: assets.map((a) => ({
          id: a.id,
          category: a.category,
          filename: a.filename,
          resolvedUrl: a.resolvedUrl,
          originRelation: a.originRelation,
        })),
      },
      null,
      2,
    ),
  );

  const zipped = zipSync(files, { level: 6 });
  const zipCopy = new Uint8Array(zipped.byteLength);
  zipCopy.set(zipped);
  const blob = new Blob([zipCopy], { type: 'application/zip' });
  if (!triggerBlobDownload(doc, zipFilename, blob)) {
    return {
      ok: false,
      exportedCount: 0,
      failedCount,
      duplicateSkippedCount,
      partialFailure: false,
      outcomes,
      error: 'Browser download trigger unavailable in current document.',
    };
  }

  return {
    ok: true,
    exportedCount,
    failedCount,
    duplicateSkippedCount,
    partialFailure: failedCount > 0,
    outcomes,
    ...(failedCount > 0
      ? {
          warning: `${failedCount} asset(s) failed or were skipped during ZIP export (${exportedCount} packaged).`,
        }
      : {}),
  };
}

function resolveSafeZipRelativePath(
  modelUrl: string,
  dependencyUri: string,
  resolvedDepUrl: string | null,
  usedPaths: Set<string>,
): string {
  const cleanSegments = (raw: string) =>
    raw
      .split(/[?#]/)[0]!
      .replace(/\\/g, '/')
      .split('/')
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .map((seg) => sanitizeFilename(seg, 'file'));

  if (
    !dependencyUri.startsWith('http://') &&
    !dependencyUri.startsWith('https://') &&
    !dependencyUri.startsWith('data:')
  ) {
    const segs = cleanSegments(dependencyUri);
    if (segs.length > 0 && !dependencyUri.startsWith('..') && !dependencyUri.startsWith('/')) {
      const joined = segs.join('/');
      if (!usedPaths.has(joined)) {
        usedPaths.add(joined);
        return joined;
      }
    }
  }

  if (resolvedDepUrl) {
    try {
      const baseDir = new URL('.', modelUrl);
      const dep = new URL(resolvedDepUrl);
      if (dep.origin === baseDir.origin && dep.pathname.startsWith(baseDir.pathname)) {
        const rel = cleanSegments(
          decodeURIComponent(dep.pathname.slice(baseDir.pathname.length)),
        ).join('/');
        if (rel && !usedPaths.has(rel)) {
          usedPaths.add(rel);
          return rel;
        }
      }
    } catch {
      // Fallback below
    }
  }

  const fallback = `deps/${cleanSegments(dependencyUri).pop() || 'resource.bin'}`;
  return makeUniqueZipFilename(fallback, usedPaths);
}

export async function download3DModelPackageZip(
  doc: Document,
  modelAsset: ExtractedAsset,
  gltfMeta: GltfParsedMetadata,
): Promise<{
  readonly ok: boolean;
  readonly exportedCount: number;
  readonly outcomes: readonly AssetDownloadItemOutcome[];
  readonly error?: string;
}> {
  if (gltfMeta.parseError) {
    return {
      ok: false,
      exportedCount: 0,
      outcomes: [],
      error: `Cannot package invalid model: ${gltfMeta.parseError}`,
    };
  }

  const files: Record<string, Uint8Array> = {};
  const usedPaths = new Set<string>(['3d-package-manifest.json']);
  const outcomes: AssetDownloadItemOutcome[] = [];

  try {
    const { bytes } = await resolveAssetBytes(modelAsset);
    const modelPath = makeUniqueZipFilename(modelAsset.filename, usedPaths);
    files[modelPath] = bytes;
    outcomes.push({
      assetId: modelAsset.id,
      filename: modelPath,
      ok: true,
      byteSize: bytes.byteLength,
    });
  } catch (err) {
    return {
      ok: false,
      exportedCount: 0,
      outcomes: [
        {
          assetId: modelAsset.id,
          filename: modelAsset.filename,
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to fetch model file',
        },
      ],
      error: err instanceof Error ? err.message : 'Failed to fetch primary 3D model file.',
    };
  }

  let incomplete = false;
  for (let i = 0; i < gltfMeta.externalDependencies.length; i += 1) {
    const dep = gltfMeta.externalDependencies[i]!;
    if (!dep.resolvedUrl || dep.missing || dep.accessible === false) {
      incomplete = true;
      outcomes.push({
        assetId: `${modelAsset.id}-dep-${i}`,
        filename: dep.uri,
        ok: false,
        error: dep.error ?? 'Missing or inaccessible dependency',
      });
      continue;
    }

    try {
      const resp = await fetch(dep.resolvedUrl, { mode: 'cors', credentials: 'same-origin' });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const contentType = resp.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
        throw new Error('Server returned HTML instead of dependency binary/image');
      }
      const depBytes = new Uint8Array(await resp.arrayBuffer());
      const relPath = resolveSafeZipRelativePath(
        modelAsset.resolvedUrl,
        dep.uri,
        dep.resolvedUrl,
        usedPaths,
      );
      files[relPath] = depBytes;
      outcomes.push({
        assetId: `${modelAsset.id}-dep-${i}`,
        filename: relPath,
        ok: true,
        byteSize: depBytes.byteLength,
      });
    } catch (err) {
      incomplete = true;
      outcomes.push({
        assetId: `${modelAsset.id}-dep-${i}`,
        filename: dep.uri,
        ok: false,
        error: err instanceof Error ? err.message : 'Blocked by CORS or network failure',
      });
    }
  }

  if (incomplete) {
    return {
      ok: false,
      exportedCount: 0,
      outcomes,
      error:
        'Model ZIP export aborted because one or more external .bin/texture dependencies are inaccessible.',
    };
  }

  files['3d-package-manifest.json'] = new TextEncoder().encode(
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        modelUrl: modelAsset.resolvedUrl,
        format: gltfMeta.format,
        isSelfContained: gltfMeta.isSelfContained,
        dependenciesIncluded: gltfMeta.externalDependencies.length,
        outcomes,
      },
      null,
      2,
    ),
  );

  const zipped = zipSync(files, { level: 6 });
  const zipCopy = new Uint8Array(zipped.byteLength);
  zipCopy.set(zipped);
  const blob = new Blob([zipCopy], { type: 'application/zip' });
  const stem = sanitizeFilename(modelAsset.filename.replace(/\.[^.]+$/, ''), 'model');
  if (!triggerBlobDownload(doc, `${stem}-3d-package.zip`, blob)) {
    return {
      ok: false,
      exportedCount: 0,
      outcomes,
      error: 'Browser download trigger unavailable in current document.',
    };
  }

  return {
    ok: true,
    exportedCount: outcomes.length,
    outcomes,
  };
}

export function buildAssetsJsonExport(
  result: AssetScanResult,
  extra?: {
    readonly collections?: readonly AssetCollection[];
    readonly duplicateGroups?: readonly AssetDuplicateGroup[];
  },
): string {
  if (!extra) {
    return JSON.stringify(result, null, 2);
  }
  return JSON.stringify(
    {
      ...result,
      ...(extra.collections ? { collections: extra.collections } : {}),
      ...(extra.duplicateGroups ? { duplicateGroups: extra.duplicateGroups } : {}),
    },
    null,
    2,
  );
}

function escapeCsvCell(value: string): string {
  const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildAssetsCsvExport(assets: readonly ExtractedAsset[]): string {
  const headers = [
    'id',
    'category',
    'subtype',
    'filename',
    'extension',
    'mimeType',
    'resolvedUrl',
    'width',
    'height',
    'byteSize',
    'occurrences',
    'status',
    'originRelation',
    'altOrLabel',
  ];
  const rows = [headers.join(',')];

  for (const asset of assets) {
    const dims = asset.naturalDimensions ?? asset.renderedDimensions;
    rows.push(
      [
        asset.id,
        asset.category,
        asset.subtype,
        asset.filename,
        asset.extension ?? '',
        asset.mimeType ?? '',
        asset.resolvedUrl,
        dims ? String(dims.width) : '',
        dims ? String(dims.height) : '',
        asset.byteSize !== null ? String(asset.byteSize) : '',
        String(asset.occurrences),
        asset.status,
        asset.originRelation,
        asset.altOrLabel ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  return rows.join('\n');
}
