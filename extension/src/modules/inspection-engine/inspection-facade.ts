import type {
  AssetDownloadItemOutcome,
  AssetScanResult,
  CaptureArtifact,
  CaptureOptions,
  ColorExtractionResult,
  DesignSystemSnapshot,
  DomTreeSnapshot,
  ElementInspection,
  ExtractedAsset,
  GltfParsedMetadata,
  HoverHighlightState,
  LayoutContainerInfo,
  LayoutScanResult,
  MeasurementSnapshot,
  RectBox,
  ResponsiveAuditResult,
  ResponsivePreset,
  StoredCaptureRecord,
  TypographyExtractionResult,
} from '@wis/shared-types';
import {
  downloadDataUrlFile,
  executePageCapture,
  exportCapturesZip,
  type CaptureExecutionHooks,
} from '../capture-engine/index.js';
import { buildStaticSimulationHtml, runResponsiveLayoutAudit } from '../responsive-engine/index.js';
import {
  DomNodeRegistry,
  ElementSelectionService,
  VisibilityManager,
  getViewportRect,
} from '../dom-engine/index.js';
import {
  buildAssetsCsvExport,
  buildAssetsJsonExport,
  download3DModelPackageZip,
  downloadSelectedAssetsZip,
  downloadSingleAsset,
  inspectAndParse3DModelAsset,
  scanPageAssets,
  triggerBlobDownload,
  type AssetScanOptions,
  type Inspect3DModelResult,
  type SelectedAssetsZipResult,
} from './assets/index.js';
import {
  downloadDesignCssVariablesFile,
  downloadDesignMarkdownFile,
  downloadDesignTokensJsonFile,
  scanDesignSystem as runDesignSystemScan,
  type DesignSystemScanOptions,
} from '../design-system-engine/index.js';
import { extractPageColors } from './color-service.js';
import { buildDomTreeSnapshot } from './dom-layers-service.js';
import { buildHoverHighlight, inspectElementDetails } from './inspect-service.js';
import { scanLayoutContainers } from './layout-service.js';
import { measureSelectionPair } from './measurement-service.js';
import { extractPageTypography } from './typography-service.js';

export interface OverlayState {
  readonly hover: HoverHighlightState | null;
  readonly selected: HoverHighlightState | null;
  readonly measurement: MeasurementSnapshot | null;
  readonly activeLayoutContainer: LayoutContainerInfo | null;
  readonly allLayoutContainers: readonly LayoutContainerInfo[];
}

export type InspectionStateListener = (overlay: OverlayState) => void;

export interface InspectionServicePort {
  setPickerMode(mode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target'): void;
  getPickerMode(): 'idle' | 'inspect' | 'measure-primary' | 'measure-target';
  inspectNode(nodeId: string): ElementInspection | null;
  getSelectedInspection(): ElementInspection | null;
  toggleNodeHidden(nodeId: string): boolean;
  restoreAllHidden(): void;
  hoverNode(nodeId: string | null): void;
  extractColors(): ColorExtractionResult;
  extractTypography(): TypographyExtractionResult;
  getMeasurement(): MeasurementSnapshot;
  clearMeasurement(): void;
  scanDomTree(): DomTreeSnapshot;
  scanLayouts(): LayoutScanResult;
  scanAssets(options?: AssetScanOptions): Promise<AssetScanResult>;
  downloadAsset(asset: ExtractedAsset): Promise<AssetDownloadItemOutcome>;
  downloadAssetsZip(assets: readonly ExtractedAsset[]): Promise<SelectedAssetsZipResult>;
  inspect3DModel(asset: ExtractedAsset, signal?: AbortSignal): Promise<Inspect3DModelResult>;
  download3DModelPackage(
    asset: ExtractedAsset,
    gltf: GltfParsedMetadata,
  ): Promise<{
    readonly ok: boolean;
    readonly exportedCount: number;
    readonly outcomes: readonly AssetDownloadItemOutcome[];
    readonly error?: string;
  }>;
  exportAssetsJson(result: AssetScanResult): boolean;
  exportAssetsCsv(assets: readonly ExtractedAsset[]): boolean;
  getCachedDesignSystem(): DesignSystemSnapshot | null;
  scanDesignSystem(
    options?: DesignSystemScanOptions & { readonly forceRefresh?: boolean },
  ): Promise<DesignSystemSnapshot>;
  exportDesignSystemCss(snapshot: DesignSystemSnapshot): boolean;
  exportDesignSystemJson(snapshot: DesignSystemSnapshot): boolean;
  exportDesignMarkdown(snapshot: DesignSystemSnapshot, markdown: string): boolean;
  runCapture(
    options: CaptureOptions,
    hooks: CaptureExecutionHooks,
  ): Promise<{ readonly artifact: CaptureArtifact; readonly thumbnailDataUrl: string }>;
  downloadCapturePng(dataUrl: string, filename: string): boolean;
  exportCapturesArchive(
    records: readonly StoredCaptureRecord[],
    zipFilename?: string,
  ): Promise<number>;
  runResponsiveAudit(
    preset: ResponsivePreset,
    environmentMode: 'real-tab' | 'simulated-frame',
  ): ResponsiveAuditResult;
  buildResponsivePreviewHtml(): string;
  getViewportDimensions(): { readonly width: number; readonly height: number };
  highlightLayoutContainer(container: LayoutContainerInfo | null, showAll?: boolean): void;
  subscribeOverlay(listener: InspectionStateListener): () => void;
  refreshGeometry(): void;
  getRegistry(): DomNodeRegistry;
  destroy(): void;
}

export function createInspectionService(
  topDocument: Document,
  topWindow: Window,
): InspectionServicePort {
  const registry = new DomNodeRegistry();
  const visibility = new VisibilityManager();
  const listeners = new Set<InspectionStateListener>();

  let destroyed = false;
  let pickerMode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target' = 'idle';
  let selectedEl: Element | null = null;
  let hoveredEl: Element | null = null;
  let measurePrimaryEl: Element | null = null;
  let measureTargetEl: Element | null = null;
  let activeLayout: LayoutContainerInfo | null = null;
  let allLayouts: readonly LayoutContainerInfo[] = [];
  let cachedLayouts: readonly LayoutContainerInfo[] | null = null;
  let viewportRafId: number | null = null;
  let activeAssetScanController: AbortController | null = null;
  let activeDesignSystemController: AbortController | null = null;
  let cachedDesignSystem: DesignSystemSnapshot | null = null;

  const pruneStaleRefs = () => {
    if (selectedEl && !selectedEl.isConnected) selectedEl = null;
    if (hoveredEl && !hoveredEl.isConnected) hoveredEl = null;
    if (measurePrimaryEl && !measurePrimaryEl.isConnected) {
      measurePrimaryEl = null;
      measureTargetEl = null;
    }
    if (measureTargetEl && !measureTargetEl.isConnected) measureTargetEl = null;
  };

  const refreshContainerGeometry = (container: LayoutContainerInfo): LayoutContainerInfo | null => {
    const el = registry.getElement(container.nodeId);
    if (!el || !el.isConnected) return null;
    const rect = getViewportRect(el, topWindow);
    const childRects: RectBox[] = [];
    for (const child of Array.from(el.children)) {
      if (getComputedStyle(child).display === 'none') continue;
      const cRect = getViewportRect(child, topWindow);
      if (cRect.width > 0 && cRect.height > 0) {
        childRects.push(cRect);
      }
    }
    return { ...container, rect, childRects };
  };

  const emitOverlay = () => {
    if (destroyed) return;
    pruneStaleRefs();
    const hover = hoveredEl
      ? buildHoverHighlight(hoveredEl, registry, topDocument, topWindow)
      : null;
    const selected = selectedEl
      ? buildHoverHighlight(selectedEl, registry, topDocument, topWindow)
      : null;
    const measurement =
      measurePrimaryEl || pickerMode.startsWith('measure')
        ? measureSelectionPair(
            measurePrimaryEl,
            measureTargetEl ?? (pickerMode === 'measure-target' ? hoveredEl : null),
            registry,
            topWindow,
          )
        : null;

    const snapshot: OverlayState = {
      hover,
      selected,
      measurement,
      activeLayoutContainer: activeLayout,
      allLayoutContainers: allLayouts,
    };

    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const selectionService = new ElementSelectionService(topDocument, {
    onHover(el) {
      hoveredEl = el;
      emitOverlay();
    },
    onSelect(el) {
      if (pickerMode === 'inspect') {
        selectedEl = el;
        selectionService.stop();
        pickerMode = 'idle';
      } else if (pickerMode === 'measure-primary') {
        measurePrimaryEl = el;
        measureTargetEl = null;
        pickerMode = 'measure-target';
      } else if (pickerMode === 'measure-target') {
        measureTargetEl = el;
        selectionService.stop();
        pickerMode = 'idle';
      }
      hoveredEl = null;
      emitOverlay();
    },
    onCancel() {
      pickerMode = 'idle';
      hoveredEl = null;
      emitOverlay();
    },
  });

  const performGeometryUpdate = () => {
    if (destroyed) return;
    pruneStaleRefs();
    if (
      !selectedEl &&
      !hoveredEl &&
      !measurePrimaryEl &&
      !activeLayout &&
      allLayouts.length === 0
    ) {
      return;
    }

    if (allLayouts.length > 0) {
      allLayouts = allLayouts
        .map(refreshContainerGeometry)
        .filter((c): c is LayoutContainerInfo => c !== null);
      cachedLayouts = allLayouts;
    }
    if (activeLayout) {
      activeLayout = refreshContainerGeometry(activeLayout);
    }
    emitOverlay();
  };

  const onViewportChange = () => {
    if (destroyed) return;
    if (
      !selectedEl &&
      !hoveredEl &&
      !measurePrimaryEl &&
      !activeLayout &&
      allLayouts.length === 0
    ) {
      return;
    }
    if (viewportRafId === null) {
      viewportRafId = topWindow.requestAnimationFrame(() => {
        viewportRafId = null;
        performGeometryUpdate();
      });
    }
  };

  topWindow.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
  topWindow.addEventListener('resize', onViewportChange, { passive: true });

  return {
    setPickerMode(mode) {
      if (destroyed) return;
      pickerMode = mode;
      if (mode === 'idle') {
        selectionService.stop();
      } else {
        selectionService.start();
      }
      emitOverlay();
    },
    getPickerMode() {
      return pickerMode;
    },
    inspectNode(nodeId) {
      if (destroyed) return null;
      const el = registry.getElement(nodeId);
      if (!el) return null;
      selectedEl = el;
      emitOverlay();
      return inspectElementDetails(el, registry, visibility, topDocument, topWindow);
    },
    getSelectedInspection() {
      if (destroyed) return null;
      pruneStaleRefs();
      if (!selectedEl) return null;
      return inspectElementDetails(selectedEl, registry, visibility, topDocument, topWindow);
    },
    toggleNodeHidden(nodeId) {
      if (destroyed) return false;
      const el = registry.getElement(nodeId);
      if (!el) return false;
      const hidden = visibility.toggle(el);
      emitOverlay();
      return hidden;
    },
    restoreAllHidden() {
      if (destroyed) return;
      visibility.restoreAll();
      emitOverlay();
    },
    hoverNode(nodeId) {
      if (destroyed) return;
      hoveredEl = nodeId ? registry.getElement(nodeId) : null;
      emitOverlay();
    },
    extractColors() {
      return extractPageColors(topDocument);
    },
    extractTypography() {
      return extractPageTypography(topDocument);
    },
    getMeasurement() {
      pruneStaleRefs();
      return measureSelectionPair(
        measurePrimaryEl ?? selectedEl,
        measureTargetEl,
        registry,
        topWindow,
      );
    },
    clearMeasurement() {
      if (destroyed) return;
      measurePrimaryEl = null;
      measureTargetEl = null;
      emitOverlay();
    },
    scanDomTree() {
      return buildDomTreeSnapshot(topDocument, registry, visibility);
    },
    scanLayouts() {
      const result = scanLayoutContainers(topDocument, topWindow, registry);
      cachedLayouts = result.containers;
      return result;
    },
    async scanAssets(options = {}) {
      if (destroyed) {
        return {
          status: 'cancelled',
          assets: [],
          countsByCategory: {
            'raster-image': 0,
            svg: 0,
            icon: 0,
            font: 0,
            video: 0,
            audio: 0,
            'background-image': 0,
            document: 0,
            '3d-model': 0,
          },
          totalOccurrences: 0,
          totalNodesScanned: 0,
          truncatedByLimit: false,
          inaccessibleStylesheets: [],
          limitations: ['Inspection service has been destroyed.'],
          threeDFrameworks: [],
          threeDNotices: [],
          scannedAt: Date.now(),
        };
      }
      activeAssetScanController?.abort();
      const localController = new AbortController();
      activeAssetScanController = localController;

      const forwardAbort = () => localController.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          localController.abort();
        } else {
          options.signal.addEventListener('abort', forwardAbort, { once: true });
        }
      }

      try {
        return await scanPageAssets(topDocument, registry, {
          ...options,
          signal: localController.signal,
        });
      } finally {
        options.signal?.removeEventListener('abort', forwardAbort);
        if (activeAssetScanController === localController) {
          activeAssetScanController = null;
        }
      }
    },
    downloadAsset(asset) {
      return downloadSingleAsset(topDocument, asset);
    },
    downloadAssetsZip(assets) {
      return downloadSelectedAssetsZip(topDocument, assets);
    },
    inspect3DModel(asset, signal) {
      const origin =
        topWindow?.location?.origin && topWindow.location.origin !== 'null'
          ? topWindow.location.origin
          : '';
      return inspectAndParse3DModelAsset(asset, origin, signal);
    },
    download3DModelPackage(asset, gltf) {
      return download3DModelPackageZip(topDocument, asset, gltf);
    },
    exportAssetsJson(result) {
      const json = buildAssetsJsonExport(result);
      return triggerBlobDownload(
        topDocument,
        'web-inspector-assets.json',
        new Blob([json], { type: 'application/json;charset=utf-8' }),
      );
    },
    exportAssetsCsv(assets) {
      const csv = buildAssetsCsvExport(assets);
      return triggerBlobDownload(
        topDocument,
        'web-inspector-assets.csv',
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      );
    },
    getCachedDesignSystem() {
      const currentUrl = topDocument.location?.href || topDocument.URL || '';
      if (cachedDesignSystem && currentUrl && cachedDesignSystem.pageUrl !== currentUrl) {
        cachedDesignSystem = null;
      }
      return cachedDesignSystem;
    },
    async scanDesignSystem(options = {}) {
      const currentUrl = topDocument.location?.href || topDocument.URL || '';
      if (cachedDesignSystem && currentUrl && cachedDesignSystem.pageUrl !== currentUrl) {
        cachedDesignSystem = null;
      }
      if (!options.forceRefresh && cachedDesignSystem) {
        return cachedDesignSystem;
      }
      if (destroyed) {
        throw new Error('Inspection service has been destroyed.');
      }
      activeDesignSystemController?.abort();
      const localController = new AbortController();
      activeDesignSystemController = localController;

      const forwardAbort = () => localController.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          localController.abort();
        } else {
          options.signal.addEventListener('abort', forwardAbort, { once: true });
        }
      }

      try {
        const snapshot = await runDesignSystemScan(topDocument, registry, {
          ...options,
          signal: localController.signal,
        });
        if (!destroyed && !localController.signal.aborted) {
          cachedDesignSystem = snapshot;
        }
        return snapshot;
      } finally {
        options.signal?.removeEventListener('abort', forwardAbort);
        if (activeDesignSystemController === localController) {
          activeDesignSystemController = null;
        }
      }
    },
    exportDesignSystemCss(snapshot) {
      return downloadDesignCssVariablesFile(topDocument, snapshot);
    },
    exportDesignSystemJson(snapshot) {
      return downloadDesignTokensJsonFile(topDocument, snapshot);
    },
    exportDesignMarkdown(snapshot, markdown) {
      return downloadDesignMarkdownFile(topDocument, snapshot, markdown);
    },
    runCapture(options, hooks) {
      if (destroyed) {
        return Promise.reject(new Error('Inspection service destroyed'));
      }
      return executePageCapture(topDocument, topWindow, options, hooks);
    },
    downloadCapturePng(dataUrl, filename) {
      return downloadDataUrlFile(topDocument, dataUrl, filename);
    },
    exportCapturesArchive(records, zipFilename) {
      return exportCapturesZip(topDocument, records, zipFilename);
    },
    runResponsiveAudit(preset, environmentMode) {
      return runResponsiveLayoutAudit(topDocument, topWindow, preset, environmentMode, registry);
    },
    buildResponsivePreviewHtml() {
      return buildStaticSimulationHtml(topDocument);
    },
    getViewportDimensions() {
      return {
        width: Math.max(1, Math.round(topWindow.innerWidth)),
        height: Math.max(1, Math.round(topWindow.innerHeight)),
      };
    },
    highlightLayoutContainer(container, showAll = false) {
      if (destroyed) return;
      activeLayout = container;
      if (showAll) {
        if (!cachedLayouts) {
          cachedLayouts = scanLayoutContainers(topDocument, topWindow, registry).containers;
        }
        allLayouts = cachedLayouts;
      } else {
        allLayouts = [];
      }
      emitOverlay();
    },
    subscribeOverlay(listener) {
      listeners.add(listener);
      emitOverlay();
      return () => {
        listeners.delete(listener);
      };
    },
    refreshGeometry() {
      performGeometryUpdate();
    },
    getRegistry() {
      return registry;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      activeAssetScanController?.abort();
      activeAssetScanController = null;
      activeDesignSystemController?.abort();
      activeDesignSystemController = null;
      cachedDesignSystem = null;
      if (viewportRafId !== null) {
        topWindow.cancelAnimationFrame(viewportRafId);
        viewportRafId = null;
      }
      selectionService.stop();
      visibility.restoreAll();
      topWindow.removeEventListener('scroll', onViewportChange, true);
      topWindow.removeEventListener('resize', onViewportChange);
      selectedEl = null;
      hoveredEl = null;
      measurePrimaryEl = null;
      measureTargetEl = null;
      activeLayout = null;
      allLayouts = [];
      cachedLayouts = null;
      listeners.clear();
      registry.clear();
    },
  };
}
