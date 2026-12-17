import type {
  AssetDimensionBucket,
  AssetFileSizeBucket,
  AssetFilterCriteria,
  ExtractedAsset,
} from '@wis/shared-types';
import { canAttemptAssetDownload } from './asset-exporter.js';

function dimensionArea(asset: ExtractedAsset): number {
  const dims = asset.naturalDimensions ?? asset.renderedDimensions;
  return dims ? dims.width * dims.height : 0;
}

export function getAssetFormatLabel(asset: ExtractedAsset): string {
  if (asset.extension) {
    return asset.extension.toUpperCase();
  }
  switch (asset.subtype) {
    case 'inline-svg':
    case 'external-svg':
    case 'svg-use':
    case 'svg-icon':
      return 'SVG';
    case 'css-background':
      return 'BG';
    case 'icon-font':
      return 'GLYPH';
    default:
      return asset.subtype.toUpperCase();
  }
}

export function getAssetDimensionBucket(asset: ExtractedAsset): AssetDimensionBucket {
  const dims = asset.naturalDimensions ?? asset.renderedDimensions;
  if (!dims || (dims.width <= 0 && dims.height <= 0)) {
    return 'unknown';
  }
  const maxSide = Math.max(dims.width, dims.height);
  if (maxSide >= 400) return 'large';
  if (maxSide >= 64) return 'medium';
  return 'small';
}

function matchesFileSizeBucket(
  byteSize: number | null,
  bucket: AssetFileSizeBucket | undefined,
): boolean {
  if (!bucket || bucket === 'all') return true;
  if (byteSize === null || !Number.isFinite(byteSize)) return false;
  switch (bucket) {
    case 'known':
      return true;
    case 'lt50kb':
      return byteSize < 50 * 1024;
    case '50kb-500kb':
      return byteSize >= 50 * 1024 && byteSize <= 500 * 1024;
    case 'gt500kb':
      return byteSize > 500 * 1024;
  }
}

export function collectAvailableFormats(assets: readonly ExtractedAsset[]): readonly string[] {
  const counts = new Map<string, number>();
  for (const asset of assets) {
    const label = getAssetFormatLabel(asset);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);
}

export function filterAndSortAssets(
  assets: readonly ExtractedAsset[],
  criteria: AssetFilterCriteria,
): readonly ExtractedAsset[] {
  const query = criteria.search.trim().toLowerCase();
  const formatFilter =
    criteria.format && criteria.format !== 'all' ? criteria.format.toUpperCase() : null;

  const filteredWithIndex = assets
    .map((asset, index) => ({ asset, index }))
    .filter(({ asset }) => {
      if (criteria.category !== 'all' && asset.category !== criteria.category) {
        return false;
      }
      if (criteria.onlyLoaded && asset.status !== 'loaded' && asset.status !== 'inline') {
        return false;
      }
      if (formatFilter && getAssetFormatLabel(asset) !== formatFilter) {
        return false;
      }
      if (
        criteria.dimensionBucket &&
        criteria.dimensionBucket !== 'all' &&
        getAssetDimensionBucket(asset) !== criteria.dimensionBucket
      ) {
        return false;
      }
      if (!matchesFileSizeBucket(asset.byteSize, criteria.fileSizeBucket)) {
        return false;
      }
      if (criteria.duplicateStatus === 'duplicates' && asset.occurrences <= 1) {
        return false;
      }
      if (criteria.duplicateStatus === 'unique' && asset.occurrences !== 1) {
        return false;
      }
      if (criteria.originScope === 'inline') {
        if (asset.originRelation !== 'inline' && asset.originRelation !== 'data') {
          return false;
        }
      } else if (criteria.originScope === 'external') {
        if (asset.originRelation === 'inline' || asset.originRelation === 'data') {
          return false;
        }
      }
      if (criteria.statusScope === 'downloadable') {
        if (!canAttemptAssetDownload(asset).supported || asset.status === 'error') {
          return false;
        }
      } else if (criteria.statusScope === 'failed') {
        if (asset.status !== 'error' && asset.status !== 'restricted') {
          return false;
        }
      }
      if (!query) return true;

      const searchable = [
        asset.filename,
        asset.resolvedUrl,
        asset.originalUrl,
        asset.category,
        asset.altOrLabel ?? '',
        asset.extension ?? '',
        asset.mimeType ?? '',
        asset.subtype,
        asset.sourceElement.selector,
        asset.discoveryMethod ?? '',
        asset.metadata.fontFamily ?? '',
        asset.metadata.linkText ?? '',
        asset.metadata.svgTitle ?? '',
        asset.metadata.accessibleLabel ?? '',
        asset.metadata.cssProperty ?? '',
      ]
        .join(' ')
        .toLowerCase();

      return searchable.includes(query);
    });

  const sorted = [...filteredWithIndex];
  sorted.sort((a, b) => {
    switch (criteria.sortBy) {
      case 'discovery':
        return a.index - b.index;
      case 'occurrences':
        return (
          b.asset.occurrences - a.asset.occurrences ||
          a.asset.filename.localeCompare(b.asset.filename)
        );
      case 'category':
        return (
          a.asset.category.localeCompare(b.asset.category) ||
          a.asset.filename.localeCompare(b.asset.filename)
        );
      case 'filename':
        return a.asset.filename.localeCompare(b.asset.filename);
      case 'dimensions':
        return (
          dimensionArea(b.asset) - dimensionArea(a.asset) ||
          a.asset.filename.localeCompare(b.asset.filename)
        );
      case 'size':
        return (
          (b.asset.byteSize ?? -1) - (a.asset.byteSize ?? -1) ||
          a.asset.filename.localeCompare(b.asset.filename)
        );
    }
  });

  return sorted.map((entry) => entry.asset);
}
