import type {
  A11yAuditOptions,
  A11yAuditProgress,
  A11yAuditReport,
  AiInterpretationResult,
  AiSlopAuditReport,
  AnimationControlResult,
  AnimationKeyframeRuleInfo,
  AnimationLiveTimelineSample,
  AnimationPlaybackCommand,
  AnimationScanOptions,
  AnimationScanResult,
  ArrangeLayoutSnapshot,
  AssetCollection,
  AssetDownloadItemOutcome,
  AssetDuplicateGroup,
  AssetScanResult,
  CaptureArtifact,
  CaptureOptions,
  CloneJobSnapshot,
  ColorExtractionResult,
  DesignMdMatchResult,
  DesignSystemSnapshot,
  DetectedAnimationEntry,
  DomTreeSnapshot,
  EffectRecreationBrief,
  ElementInspection,
  ExtractedAsset,
  GeneratedProjectFileEntry,
  GltfParsedMetadata,
  HoverHighlightState,
  LayoutContainerInfo,
  LayoutScanResult,
  MeasurementSnapshot,
  MotionFrameReference,
  RectBox,
  ResponsiveAuditResult,
  ResponsivePreset,
  StoredCaptureRecord,
  SwapFontDetectionResult,
  SwapFontTargetScope,
  TechStackAuditReport,
  TypographyExtractionResult,
  WebsiteIntelligencePackage,
  WebsiteIntelligenceScreenshotRef,
} from '@wis/shared-types';
import {
  downloadDataUrlFile,
  executePageCapture,
  exportCapturesZip,
  type CaptureExecutionHooks,
} from '../capture-engine/index.js';
import {
  downloadBase64Zip,
  downloadFilesAsProjectZip,
  downloadStandaloneHtml,
  runStandaloneCurrentPageClone,
} from '../cloning-engine/index.js';
import { buildStaticSimulationHtml, runResponsiveLayoutAudit } from '../responsive-engine/index.js';
import {
  downloadA11yTextReport,
  formatA11yReportCsv,
  formatA11yReportJson,
  formatA11yReportMarkdown,
  runAccessibilityAudit,
  type AxeRunnerAdapter,
} from '../accessibility-engine/index.js';
import {
  createAnimationEngine,
  downloadAnimationTextFile,
  formatAnimationCssExport,
  formatAnimationsJsonExport,
  formatAnimationsMarkdownExport,
  type AnimationEngineController,
} from '../animation-engine/index.js';
import { runAiSlopAudit } from '../ai-slop-engine/index.js';
import { createArrangePreviewController, inspectArrangeLayout } from '../arrange-engine/index.js';
import type { EditManagerPort } from '../editing-engine/index.js';
import {
  checkFontAvailability,
  createSwapFontPreviewController,
  detectSwapFontCandidates,
  resolveSwapFontTargets,
} from '../swap-font-engine/index.js';
import { runTechStackAudit } from '../tech-stack-engine/index.js';
import {
  DomNodeRegistry,
  ElementSelectionService,
  VisibilityManager,
  getViewportRect,
} from '../dom-engine/index.js';
import {
  assembleWebsiteIntelligencePackage,
  buildEffectRecreationBrief,
  downloadWebsiteIntelligenceZip,
} from '../intelligence-engine/index.js';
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
  type ZipExportOptions,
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
  clearSelection(): void;
  clearMeasurement(): void;
  scanDomTree(): DomTreeSnapshot;
  scanLayouts(): LayoutScanResult;
  scanAssets(options?: AssetScanOptions): Promise<AssetScanResult>;
  downloadAsset(asset: ExtractedAsset): Promise<AssetDownloadItemOutcome>;
  downloadAssetsZip(
    assets: readonly ExtractedAsset[],
    options?: ZipExportOptions,
  ): Promise<SelectedAssetsZipResult>;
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
  exportAssetsJson(
    result: AssetScanResult,
    extra?: {
      readonly collections?: readonly AssetCollection[];
      readonly duplicateGroups?: readonly AssetDuplicateGroup[];
    },
  ): boolean;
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
  getCurrentPageUrl(): string;
  runStandaloneClone(): CloneJobSnapshot;
  downloadCloneFilesZip(files: readonly GeneratedProjectFileEntry[], filename?: string): boolean;
  downloadBase64ZipFile(filename: string, base64: string): boolean;
  downloadCloneHtmlFile(htmlContent: string, filename?: string): boolean;
  scrollToNode(nodeId: string): boolean;
  runA11yAudit(hooks?: {
    readonly options?: A11yAuditOptions;
    readonly signal?: AbortSignal;
    readonly onProgress?: (p: A11yAuditProgress) => void;
    readonly loadRunner?: () => Promise<AxeRunnerAdapter | null>;
    readonly ensureEngineLoaded?: () => Promise<void>;
  }): Promise<A11yAuditReport>;
  exportA11yJson(report: A11yAuditReport): boolean;
  exportA11yMarkdown(report: A11yAuditReport, reviewedIds?: ReadonlySet<string>): boolean;
  exportA11yCsv(report: A11yAuditReport, reviewedIds?: ReadonlySet<string>): boolean;
  scanAnimations(options?: AnimationScanOptions): AnimationScanResult;
  sampleAnimationTimelines(ids: readonly string[]): readonly AnimationLiveTimelineSample[];
  controlAnimation(
    id: string,
    command: AnimationPlaybackCommand,
    value?: number,
  ): AnimationControlResult;
  controlAllAnimations(
    command: 'pause' | 'resume' | 'set-rate',
    rate?: number,
  ): { readonly ok: boolean; readonly affectedCount: number; readonly message: string };
  clearAnimationSession(): void;
  exportAnimationCss(
    entry: DetectedAnimationEntry,
    keyframeRules: readonly AnimationKeyframeRuleInfo[],
  ): boolean;
  exportAnimationsJson(
    result: AnimationScanResult,
    selectedEntry?: DetectedAnimationEntry | null,
  ): boolean;
  exportAnimationsMarkdown(
    result: AnimationScanResult,
    selectedEntry?: DetectedAnimationEntry | null,
  ): boolean;
  createEffectRecreationBrief(input: {
    readonly inspection: ElementInspection;
    readonly motion: AnimationScanResult | null;
    readonly frames?: readonly MotionFrameReference[];
  }): EffectRecreationBrief;
  buildWebsiteIntelligence(input: {
    readonly designSystem: DesignSystemSnapshot | null;
    readonly motion: AnimationScanResult | null;
    readonly assets: AssetScanResult | null;
    readonly responsive: ResponsiveAuditResult | null;
    readonly accessibility: A11yAuditReport | null;
    readonly selectedElement: ElementInspection | null;
    readonly screenshots?: readonly WebsiteIntelligenceScreenshotRef[];
    readonly motionFrames?: readonly MotionFrameReference[];
    readonly effectBriefs?: readonly EffectRecreationBrief[];
    readonly referenceMatches?: readonly DesignMdMatchResult[];
    readonly aiInterpretation?: AiInterpretationResult | null;
    readonly techStackReport?: TechStackAuditReport | null;
    readonly aiSlopReport?: AiSlopAuditReport | null;
  }): WebsiteIntelligencePackage;
  exportWebsiteIntelligenceZip(pkg: WebsiteIntelligencePackage, filename?: string): boolean;
  inspectArrange(nodeId: string): ArrangeLayoutSnapshot | null;
  previewArrangeStyles(nodeId: string, styles: Readonly<Record<string, string>>): boolean;
  clearArrangePreview(): void;
  applyArrangeStyles(
    nodeId: string,
    styles: Readonly<Record<string, string>>,
    editManager: EditManagerPort,
  ): { readonly ok: boolean; readonly errors: readonly string[] };
  detectSwapFonts(selectedNodeId: string | null): SwapFontDetectionResult;
  checkCustomFontAvailability(family: string): ReturnType<typeof checkFontAvailability>;
  previewSwapFont(
    scope: SwapFontTargetScope,
    selectedNodeId: string | null,
    cssFontFamily: string,
  ): number;
  clearSwapFontPreview(): void;
  applySwapFont(
    scope: SwapFontTargetScope,
    selectedNodeId: string | null,
    cssFontFamily: string,
    editManager: EditManagerPort,
  ): { readonly ok: boolean; readonly appliedCount: number; readonly error?: string };
  scanAiSlop(): AiSlopAuditReport;
  scanTechStack(): TechStackAuditReport;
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
  const arrangePreview = createArrangePreviewController(registry);
  const swapFontPreview = createSwapFontPreviewController(registry);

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
  let animationEngine: AnimationEngineController | null = null;

  const getAnimationEngine = (): AnimationEngineController => {
    if (!animationEngine) {
      animationEngine = createAnimationEngine(topDocument, topWindow, registry);
    }
    return animationEngine;
  };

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
    clearSelection() {
      if (destroyed) return;
      selectedEl = null;
      hoveredEl = null;
      emitOverlay();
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
    downloadAssetsZip(assets, options) {
      return downloadSelectedAssetsZip(topDocument, assets, 'web-inspector-assets.zip', options);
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
    exportAssetsJson(result, extra) {
      const json = buildAssetsJsonExport(result, extra);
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
    getCurrentPageUrl() {
      return topWindow.location.href;
    },
    runStandaloneClone() {
      return runStandaloneCurrentPageClone(topDocument, topWindow);
    },
    downloadCloneFilesZip(files, filename) {
      return downloadFilesAsProjectZip(topDocument, files, filename);
    },
    downloadBase64ZipFile(filename, base64) {
      return downloadBase64Zip(topDocument, filename, base64);
    },
    downloadCloneHtmlFile(htmlContent, filename) {
      return downloadStandaloneHtml(topDocument, htmlContent, filename);
    },
    scrollToNode(nodeId) {
      if (destroyed) return false;
      const el = registry.getElement(nodeId);
      if (!el) return false;
      selectedEl = el;
      if (typeof el.scrollIntoView === 'function') {
        try {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
        } catch {
          el.scrollIntoView();
        }
      }
      emitOverlay();
      return true;
    },
    runA11yAudit(hooks = {}) {
      return runAccessibilityAudit(topDocument, topWindow, registry, hooks);
    },
    exportA11yJson(report) {
      return downloadA11yTextReport(
        topDocument,
        formatA11yReportJson(report),
        'application/json;charset=utf-8',
        'accessibility-report.json',
      );
    },
    exportA11yMarkdown(report, reviewedIds) {
      return downloadA11yTextReport(
        topDocument,
        formatA11yReportMarkdown(report, reviewedIds),
        'text/markdown;charset=utf-8',
        'accessibility-report.md',
      );
    },
    exportA11yCsv(report, reviewedIds) {
      return downloadA11yTextReport(
        topDocument,
        formatA11yReportCsv(report, reviewedIds),
        'text/csv;charset=utf-8',
        'accessibility-report.csv',
      );
    },
    scanAnimations(options) {
      return getAnimationEngine().scan(options);
    },
    sampleAnimationTimelines(ids) {
      return animationEngine ? animationEngine.sampleTimelines(ids) : [];
    },
    controlAnimation(id, command, value) {
      return getAnimationEngine().controlAnimation(id, command, value);
    },
    controlAllAnimations(command, rate) {
      return getAnimationEngine().controlAllAnimations(command, rate);
    },
    clearAnimationSession() {
      animationEngine?.clear();
    },
    exportAnimationCss(entry, keyframeRules) {
      return downloadAnimationTextFile(
        topDocument,
        formatAnimationCssExport(entry, keyframeRules),
        'text/css;charset=utf-8',
        `${entry.name.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'animation'}.css`,
      );
    },
    exportAnimationsJson(result, selectedEntry) {
      return downloadAnimationTextFile(
        topDocument,
        formatAnimationsJsonExport(result, selectedEntry),
        'application/json;charset=utf-8',
        'animations-report.json',
      );
    },
    exportAnimationsMarkdown(result, selectedEntry) {
      return downloadAnimationTextFile(
        topDocument,
        formatAnimationsMarkdownExport(result, selectedEntry),
        'text/markdown;charset=utf-8',
        'animations-report.md',
      );
    },
    createEffectRecreationBrief(input) {
      return buildEffectRecreationBrief({
        doc: topDocument,
        inspection: input.inspection,
        motionResult: input.motion,
        ...(input.frames ? { frames: input.frames } : {}),
        targetUrl: topWindow.location?.href || '',
      });
    },
    buildWebsiteIntelligence(input) {
      return assembleWebsiteIntelligencePackage({
        doc: topDocument,
        win: topWindow,
        ...input,
      });
    },
    exportWebsiteIntelligenceZip(pkg, filename) {
      return downloadWebsiteIntelligenceZip(topDocument, pkg, filename);
    },
    inspectArrange(nodeId) {
      return inspectArrangeLayout(nodeId, registry, topWindow);
    },
    previewArrangeStyles(nodeId, styles) {
      const ok = arrangePreview.previewPatch(nodeId, styles);
      if (ok) performGeometryUpdate();
      return ok;
    },
    clearArrangePreview() {
      arrangePreview.clearPreview();
      performGeometryUpdate();
    },
    applyArrangeStyles(nodeId, styles, editManager) {
      const res = arrangePreview.applyPatch(nodeId, styles, editManager);
      performGeometryUpdate();
      return res;
    },
    detectSwapFonts(selectedNodeId) {
      return detectSwapFontCandidates(topDocument, topWindow, selectedNodeId, registry);
    },
    checkCustomFontAvailability(family) {
      return checkFontAvailability(topDocument, family, 'custom-input');
    },
    previewSwapFont(scope, selectedNodeId, cssFontFamily) {
      const ids = resolveSwapFontTargets(topDocument, scope, selectedNodeId, registry);
      const count = swapFontPreview.previewFont(ids, cssFontFamily);
      if (count > 0) performGeometryUpdate();
      return count;
    },
    clearSwapFontPreview() {
      swapFontPreview.clearPreview();
      performGeometryUpdate();
    },
    applySwapFont(scope, selectedNodeId, cssFontFamily, editManager) {
      const ids = resolveSwapFontTargets(topDocument, scope, selectedNodeId, registry);
      const res = swapFontPreview.applyFont(ids, cssFontFamily, editManager);
      performGeometryUpdate();
      return res;
    },
    scanAiSlop() {
      return runAiSlopAudit(topDocument, topWindow, registry);
    },
    scanTechStack() {
      return runTechStackAudit(topDocument, topWindow);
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
      animationEngine?.clear();
      animationEngine = null;
      arrangePreview.clearPreview();
      swapFontPreview.clearPreview();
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
