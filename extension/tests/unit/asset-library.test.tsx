import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { unzipSync } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ASSET_LIBRARY_MAX_COLLECTIONS,
  createInMemoryAssetStore,
} from '../../src/background/asset-store.js';
import { handleExtensionMessage, type BackgroundAdapter } from '../../src/background/controller.js';
import { createEditManager } from '../../src/modules/editing-engine/index.js';
import {
  buildAssetsJsonExport,
  buildDuplicateGroups,
  createInspectionService,
  downloadSelectedAssetsZip,
  filterAndSortAssets,
} from '../../src/modules/inspection-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let hostContainer: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  hostContainer?.remove();
  hostContainer = null;
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 10 — Advanced Asset Library & Collections Workspace', () => {
  it('resolves same-document SVG sprites, records multi-DOM duplicate selectors, avoids filename-only merges, and filters cleanly', async () => {
    document.body.innerHTML = `
      <svg style="display:none">
        <symbol id="sprite-star" viewBox="0 0 24 24">
          <path d="M12 2L15 9H22L16 14L18 21L12 17L6 21L8 14L2 9H9L12 2Z" />
          <script>window.pwned = true;</script>
        </symbol>
      </svg>
      <main>
        <svg id="use-star" width="24" height="24"><use href="#sprite-star" /></svg>
        <img id="dup-img-1" src="https://cdn.example.com/assets/banner.png" width="120" height="60" />
        <img id="dup-img-2" src="https://cdn.example.com/assets/banner.png" width="120" height="60" />
        <img id="variant-a" src="https://cdn.example.com/v1/icon.png?t=1" width="32" height="32" />
        <img id="variant-b" src="https://cdn.example.com/v2/icon.png?t=2" width="32" height="32" />
        <img id="param-1" src="https://cdn.example.com/card.webp?w=100" width="100" height="100" />
        <img id="param-2" src="https://cdn.example.com/card.webp?w=200" width="200" height="200" />
        <img id="inline-data" src="data:image/png;base64,iVBORw0KGgo=" width="10" height="10" />
      </main>
    `;

    const service = createInspectionService(document, window);
    const result = await service.scanAssets();

    // Sprite symbol resolved safely without <script>
    const spriteAsset = result.assets.find((a) => a.discoveryMethod === 'svg-sprite-use');
    expect(spriteAsset).toBeTruthy();
    expect(spriteAsset?.metadata.inlineMarkup).not.toContain('<script');

    // Duplicate exact URL retains all distinct DOM selectors
    const dupBanner = result.assets.find((a) => a.resolvedUrl.endsWith('/banner.png'));
    expect(dupBanner?.occurrences).toBe(2);
    expect(dupBanner?.additionalUsageRefs?.map((r) => r.selector)).toEqual([
      '#dup-img-1',
      '#dup-img-2',
    ]);

    const groups = buildDuplicateGroups(result.assets);
    expect(groups.some((g) => g.matchKind === 'multi-dom-reference')).toBe(true);
    expect(groups.some((g) => g.matchKind === 'normalized-url')).toBe(true);
    // Different paths with identical filenames (/v1/icon.png vs /v2/icon.png) MUST NOT merge!
    const vIcons = result.assets.filter((a) => a.filename === 'icon.png');
    expect(vIcons).toHaveLength(2);
    expect(
      groups.find((g) => g.matchKind === 'normalized-url' && g.assetIds.includes(vIcons[0]!.id)),
    ).toBeUndefined();

    // Origin scope & selector search filters work accurately
    const inlineOnly = filterAndSortAssets(result.assets, {
      category: 'all',
      search: '',
      sortBy: 'discovery',
      originScope: 'inline',
    });
    expect(
      inlineOnly.every((a) => a.originRelation === 'inline' || a.originRelation === 'data'),
    ).toBe(true);

    const bySelector = filterAndSortAssets(result.assets, {
      category: 'all',
      search: '#dup-img-1',
      sortBy: 'discovery',
    });
    expect(bySelector.map((a) => a.id)).toContain(dupBanner!.id);

    service.destroy();
  });

  it('persists collections in asset store, separates URL references from cached previews, handles cache clear & limits, and exports categorized ZIPs with cancellation', async () => {
    const store = createInMemoryAssetStore();
    const rawMem: Record<string, unknown> = {};
    const adapter: BackgroundAdapter = {
      storage: {
        get: vi.fn((keys: string[]) => {
          const out: Record<string, unknown> = {};
          for (const k of keys) {
            if (k in rawMem) out[k] = rawMem[k];
          }
          return Promise.resolve(out);
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          Object.assign(rawMem, items);
          return Promise.resolve();
        }),
      },
      assetStore: store,
      queryActiveTab: vi.fn(),
      sendTabCommand: vi.fn(),
      injectContentScript: vi.fn(),
      setTabWarningBadge: vi.fn(),
      clearTabBadge: vi.fn(),
      probe3DRuntime: vi.fn(),
    };

    const colRes = await handleExtensionMessage(adapter, {
      type: 'ASSET_LIBRARY_CREATE_COLLECTION',
      requestId: 'req-1',
      payload: { name: 'Hero Brand Kit' },
    });
    expect(colRes.ok).toBe(true);
    if (!colRes.ok) throw new Error('Expected success');
    const colId = (colRes.data as { collections: { id: string }[] }).collections[0]!.id;

    const service = createInspectionService(document, window);
    document.body.innerHTML = `<svg id="svg1" width="16" height="16"><rect width="10" height="10" /></svg>`;
    const scanned = await service.scanAssets();
    const inlineSvg = scanned.assets[0]!;

    const addRes = await handleExtensionMessage(adapter, {
      type: 'ASSET_LIBRARY_ADD_TO_COLLECTION',
      requestId: 'req-2',
      payload: {
        collectionId: colId,
        records: [
          {
            id: inlineSvg.id,
            asset: inlineSvg,
            storageOriginType: 'cached-preview',
            savedAt: new Date().toISOString(),
            byteSize: 200,
            hasOfflineBytes: true,
            cachedDataUrl: 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E',
          },
        ],
      },
    });
    expect(addRes.ok).toBe(true);

    const cleared = await handleExtensionMessage(adapter, {
      type: 'ASSET_LIBRARY_CLEAR_CACHE',
      requestId: 'req-3',
    });
    expect(cleared.ok).toBe(true);
    if (cleared.ok) {
      const state = cleared.data as {
        savedAssets: { storageOriginType: string; hasOfflineBytes: boolean }[];
        quota: { cachedPreviewCount: number };
      };
      expect(state.quota.cachedPreviewCount).toBe(0);
      expect(state.savedAssets[0]?.storageOriginType).toBe('url-reference');
      expect(state.savedAssets[0]?.hasOfflineBytes).toBe(false);
    }

    // Collection limit protection
    for (let i = 1; i < ASSET_LIBRARY_MAX_COLLECTIONS; i += 1) {
      await store.createCollection(`Col ${i}`);
    }
    const overLimit = await handleExtensionMessage(adapter, {
      type: 'ASSET_LIBRARY_CREATE_COLLECTION',
      requestId: 'req-cap',
      payload: { name: 'Over' },
    });
    expect(overLimit.ok).toBe(false);

    // Categorized ZIP export + collision safety + binary exclusion in JSON
    let capturedBlob: Blob | null = null;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj: Blob | MediaSource) => {
      capturedBlob = obj as Blob;
      return 'blob:mock-zip';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const progressEvents: number[] = [];
    const zipOutcome = await downloadSelectedAssetsZip(document, [inlineSvg], 'test.zip', {
      organizeByCategory: true,
      onProgress: (p) => progressEvents.push(p.completed),
    });
    expect(zipOutcome.ok).toBe(true);
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(capturedBlob).toBeTruthy();

    const buf = new Uint8Array(await capturedBlob!.arrayBuffer());
    const entries = unzipSync(buf);
    const keys = Object.keys(entries);
    expect(keys.some((k) => k.startsWith('icons/') || k.startsWith('svgs/'))).toBe(true);

    // Cancelled ZIP aborts cleanly
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    const cancelledZip = await downloadSelectedAssetsZip(document, [inlineSvg], 'test.zip', {
      signal: abortCtrl.signal,
    });
    expect(cancelledZip.ok).toBe(false);
    expect(cancelledZip.cancelled).toBe(true);

    // JSON export includes collections & duplicates cleanly without cachedDataUrl binary bloat
    const listed = await store.list();
    const jsonText = buildAssetsJsonExport(scanned, {
      collections: listed.collections,
      duplicateGroups: [],
    });
    expect(jsonText).toContain('Hero Brand Kit');
    expect(jsonText).not.toContain('cachedDataUrl');

    service.destroy();
  });

  it('mounts Advanced Asset Library via ToolbarApp (B), creates collections, zooms previews, and hands off to Inspect cleanly', async () => {
    document.body.innerHTML = `
      <main id="p10-main">
        <img id="p10-img" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" width="20" height="20" />
      </main>
    `;

    const store = createInMemoryAssetStore();
    let settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
    let uiState = { ...DEFAULT_STUDIO_SNAPSHOT.uiState };
    const bridge: ToolbarBridge = {
      updateSettings: vi.fn<ToolbarBridge['updateSettings']>((p) => {
        settings = { ...settings, ...p };
        return Promise.resolve(settings);
      }),
      resetSettings: vi.fn<ToolbarBridge['resetSettings']>(() => {
        settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
        return Promise.resolve(settings);
      }),
      updateUiState: vi.fn<ToolbarBridge['updateUiState']>((p) => {
        uiState = { ...uiState, ...p };
        return Promise.resolve(uiState);
      }),
      listAssetLibrary: () => store.list(),
      createAssetCollection: (name) => store.createCollection(name),
      renameAssetCollection: (id, name) => store.renameCollection(id, name),
      deleteAssetCollection: (id) => store.deleteCollection(id),
      addAssetsToCollection: (colId, recs) => store.addToCollection(colId, recs),
      removeAssetFromCollection: (colId, assetId) => store.removeFromCollection(colId, assetId),
      deleteStoredAssetRecord: (assetId) => store.deleteAssetRecord(assetId),
      clearAssetPreviewCache: () => store.clearPreviewCache(),
    };

    hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const service = createInspectionService(document, window);
    const editManager = createEditManager(service.getRegistry(), () => {});

    root = createRoot(hostContainer);
    act(() => {
      root?.render(
        <ToolbarApp
          initialSnapshot={DEFAULT_STUDIO_SNAPSHOT}
          bridge={bridge}
          inspection={service}
          editManager={editManager}
          onRequestClose={() => {}}
        />,
      );
    });

    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-more-toggle"]')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-asset-library"]')?.click();
      await new Promise((r) => setTimeout(r, 80));
    });

    expect(hostContainer.querySelector('[data-testid="wis-asset-library-header"]')).toBeTruthy();

    // Open Collections tab and create a collection
    await act(async () => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-assets-tab-collections"]')
        ?.click();
      await Promise.resolve();
    });

    await act(async () => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-collection-create-btn"]')
        ?.click();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(hostContainer.querySelector('[data-testid^="wis-collection-card-"]')).toBeTruthy();

    // Back to Browser -> Select all -> Save to collection
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-assets-tab-browser"]')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-assets-select-all"]')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-assets-bulk-save-collection"]')
        ?.click();
      await new Promise((r) => setTimeout(r, 40));
    });

    // Open Detail Drawer -> test 2x Zoom -> Inspect Source Element handoff
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-asset-open-detail-0"]')?.click();
      await Promise.resolve();
    });
    expect(hostContainer.querySelector('[data-testid="wis-detail-zoom-2"]')).toBeTruthy();
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-detail-zoom-2"]')?.click();
      await Promise.resolve();
    });

    const hostBefore = document.querySelector('#p10-main')?.outerHTML;
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-detail-inspect-node"]')?.click();
      await Promise.resolve();
    });
    expect(hostContainer.querySelector('[data-testid="wis-panel-inspect"]')).toBeTruthy();
    expect(document.querySelector('#p10-main')?.outerHTML).toBe(hostBefore);

    editManager.destroy();
    service.destroy();
  });
});
