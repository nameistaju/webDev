import type { AssetCategory, ExtractedAsset } from '@wis/shared-types';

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

export class AssetDeduplicator {
  private readonly items = new Map<string, ExtractedAsset>();

  add(candidate: ExtractedAsset, dedupKey: string): void {
    const compositeKey = `${candidate.category}::${dedupKey}`;
    const existing = this.items.get(compositeKey);
    if (!existing) {
      this.items.set(compositeKey, candidate);
      return;
    }

    this.items.set(compositeKey, {
      ...existing,
      occurrences: existing.occurrences + candidate.occurrences,
      naturalDimensions: existing.naturalDimensions ?? candidate.naturalDimensions,
      renderedDimensions: existing.renderedDimensions ?? candidate.renderedDimensions,
      mimeType: existing.mimeType ?? candidate.mimeType,
      byteSize: existing.byteSize ?? candidate.byteSize,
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
