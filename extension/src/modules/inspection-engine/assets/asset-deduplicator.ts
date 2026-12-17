import type {
  AssetCategory,
  AssetDuplicateGroup,
  AssetUsageReference,
  ExtractedAsset,
} from '@wis/shared-types';

const ALL_CATEGORIES: readonly AssetCategory[] = [
  'raster-image',
  'svg',
  'icon',
  'font',
  'video',
  'audio',
  'background-image',
  'document',
  '3d-model',
];

function toUsageRef(asset: ExtractedAsset): AssetUsageReference {
  return {
    selector: asset.sourceElement.selector,
    ...(asset.sourceElement.nodeId ? { nodeId: asset.sourceElement.nodeId } : {}),
    tagName: asset.sourceElement.tagName,
    ...(asset.discoveryMethod ? { discoveryMethod: asset.discoveryMethod } : {}),
    inShadowDom: asset.sourceElement.inShadowDom,
    inIframe: asset.sourceElement.inIframe,
  };
}

function mergeUsageRefs(
  existingRefs: readonly AssetUsageReference[] | undefined,
  primary: AssetUsageReference,
  incoming: AssetUsageReference,
): readonly AssetUsageReference[] {
  const list = existingRefs ? [...existingRefs] : [primary];
  if (list.length < 50 && !list.some((r) => r.selector === incoming.selector)) {
    list.push(incoming);
  }
  return list;
}

function normalizeUrlWithoutSearch(url: string): string | null {
  if (
    url.startsWith('data:') ||
    url.startsWith('blob:') ||
    url.startsWith('inline://') ||
    url.startsWith('icon-font://')
  ) {
    return null;
  }
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export function buildDuplicateGroups(
  assets: readonly ExtractedAsset[],
): readonly AssetDuplicateGroup[] {
  const groups: AssetDuplicateGroup[] = [];

  // 1. Multi-DOM-element or exact deduplicated URL references
  for (const asset of assets) {
    if (asset.occurrences > 1) {
      const refs = asset.additionalUsageRefs ?? [toUsageRef(asset)];
      const selectors = Array.from(new Set(refs.map((r) => r.selector)));
      groups.push({
        groupId: `dup-ref-${asset.id}`,
        matchKind: selectors.length > 1 ? 'multi-dom-reference' : 'exact-url',
        keyLabel: asset.resolvedUrl,
        assetIds: [asset.id],
        totalOccurrences: asset.occurrences,
        selectors,
      });
    }
  }

  // 2. Content-hash equivalence across distinct assets (never merges by filename alone)
  const byHash = new Map<string, ExtractedAsset[]>();
  for (const asset of assets) {
    if (!asset.contentHash) continue;
    const key = `${asset.category}::${asset.contentHash}`;
    const list = byHash.get(key) ?? [];
    list.push(asset);
    byHash.set(key, list);
  }
  for (const [key, list] of byHash.entries()) {
    if (list.length < 2) continue;
    groups.push({
      groupId: `dup-hash-${key}`,
      matchKind: 'content-hash',
      keyLabel: `Hash ${list[0]?.contentHash ?? ''}`,
      assetIds: list.map((a) => a.id),
      totalOccurrences: list.reduce((sum, a) => sum + a.occurrences, 0),
      selectors: Array.from(new Set(list.map((a) => a.sourceElement.selector))),
    });
  }

  // 3. Normalized URL equivalence (same path with differing query tokens/variants)
  const byNormPath = new Map<string, ExtractedAsset[]>();
  for (const asset of assets) {
    const base = normalizeUrlWithoutSearch(asset.resolvedUrl);
    if (!base) continue;
    const key = `${asset.category}::${base}`;
    const list = byNormPath.get(key) ?? [];
    list.push(asset);
    byNormPath.set(key, list);
  }
  for (const [key, list] of byNormPath.entries()) {
    if (list.length < 2) continue;
    groups.push({
      groupId: `dup-norm-${key}`,
      matchKind: 'normalized-url',
      keyLabel: key.split('::')[1] ?? key,
      assetIds: list.map((a) => a.id),
      totalOccurrences: list.reduce((sum, a) => sum + a.occurrences, 0),
      selectors: Array.from(new Set(list.map((a) => a.sourceElement.selector))),
    });
  }

  return groups;
}

export class AssetDeduplicator {
  private readonly items = new Map<string, ExtractedAsset>();

  add(candidate: ExtractedAsset, dedupKey: string): void {
    const compositeKey = `${candidate.category}::${dedupKey}`;
    const existing = this.items.get(compositeKey);
    if (!existing) {
      this.items.set(compositeKey, candidate);
      return;
    }

    const mergedRefs = mergeUsageRefs(
      existing.additionalUsageRefs,
      toUsageRef(existing),
      toUsageRef(candidate),
    );

    const mergedHash = existing.contentHash ?? candidate.contentHash;
    this.items.set(compositeKey, {
      ...existing,
      occurrences: existing.occurrences + candidate.occurrences,
      additionalUsageRefs: mergedRefs,
      naturalDimensions: existing.naturalDimensions ?? candidate.naturalDimensions,
      renderedDimensions: existing.renderedDimensions ?? candidate.renderedDimensions,
      mimeType: existing.mimeType ?? candidate.mimeType,
      byteSize: existing.byteSize ?? candidate.byteSize,
      ...(mergedHash ? { contentHash: mergedHash } : {}),
      altOrLabel: existing.altOrLabel ?? candidate.altOrLabel,
      status: existing.status === 'loaded' ? 'loaded' : candidate.status,
      metadata: {
        ...candidate.metadata,
        ...existing.metadata,
      },
    });
  }

  getAll(): readonly ExtractedAsset[] {
    return Array.from(this.items.values());
  }

  getSize(): number {
    return this.items.size;
  }

  getCountsByCategory(): Readonly<Record<AssetCategory, number>> {
    const counts: Record<AssetCategory, number> = {
      'raster-image': 0,
      svg: 0,
      icon: 0,
      font: 0,
      video: 0,
      audio: 0,
      'background-image': 0,
      document: 0,
      '3d-model': 0,
    };
    for (const item of this.items.values()) {
      if (ALL_CATEGORIES.includes(item.category)) {
        counts[item.category] += 1;
      }
    }
    return counts;
  }

  getTotalOccurrences(): number {
    let total = 0;
    for (const item of this.items.values()) {
      total += item.occurrences;
    }
    return total;
  }
}
