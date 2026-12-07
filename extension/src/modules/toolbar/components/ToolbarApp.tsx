import type {
  AssetScanProgress,
  AssetScanResult,
  CaptureArtifact,
  CaptureMode,
  CaptureProgress,
  CaptureRegionRect,
  CaptureStorageListResult,
  CaptureStorageQuotaInfo,
  CaptureVisibleTabPayload,
  ColorExtractionResult,
  DesignSystemScanProgress,
  DesignSystemSnapshot,
  DimensionNormalizationStrategy,
  DomTreeSnapshot,
  EditHistoryStatus,
  ElementDimensions,
  ElementInspection,
  FixedHeaderHandling,
  LayoutScanResult,
  MeasurementSnapshot,
  ResponsiveAuditResult,
  ResponsivePreset,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  StudioSettings,
  StudioStateSnapshot,
  ThreeDRuntimeProbeResult,
  ToolDefinition,
  ToolId,
  ToolbarPosition,
  ToolbarUiState,
  TypographyExtractionResult,
  VisualComparisonResult,
  VisualDiffImageRef,
  WindowBoundsInfo,
} from '@wis/shared-types';
import {
  ADDITIONAL_TOOLS,
  DEFAULT_RESPONSIVE_PRESETS,
  MAIN_TOOLS,
  TOOL_REGISTRY,
  getDefaultToolbarPosition,
  getToolById,
  sanitizeResponsivePresets,
} from '@wis/shared-utils';
import {
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Maximize2,
  Minus,
  Moon,
  Paintbrush,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { EditManagerPort } from '../../editing-engine/index.js';
import type { InspectionServicePort } from '../../inspection-engine/index.js';
import {
  copyImageDataUrlToClipboard,
  estimateDataUrlByteSize,
} from '../../capture-engine/image-codec.js';
import { runResponsiveLayoutAudit } from '../../responsive-engine/index.js';
import {
  compareVisualImages,
  readLocalImageFileAsRef,
} from '../../visual-comparison-engine/index.js';
import { useDrag } from '../hooks/useDrag.js';
import { getStudioTokens } from '../styles/tokens.js';
import { CaptureRegionOverlay } from './CaptureRegionOverlay.js';
import { PlannedToolCard } from './PlannedToolCard.js';
import { SettingsView } from './SettingsView.js';
import { ToolIcon } from './ToolIcon.js';
import { ToolWorkspace, type ToolbarAnchorRect } from './ToolWorkspace.js';
import { AssetLibraryPanel } from './panels/AssetLibraryPanel.js';
import { CapturePanel } from './panels/CapturePanel.js';
import { ColorsPanel } from './panels/ColorsPanel.js';
import { DesignMdPanel } from './panels/DesignMdPanel.js';
import { DesignSystemPanel } from './panels/DesignSystemPanel.js';
import { DomLayersPanel } from './panels/DomLayersPanel.js';
import { EditTextPanel } from './panels/EditTextPanel.js';
import { FlexGridPanel } from './panels/FlexGridPanel.js';
import { InspectPanel, type InspectTab } from './panels/InspectPanel.js';
import { MeasurePanel } from './panels/MeasurePanel.js';
import { ResponsivePanel } from './panels/ResponsivePanel.js';
import { TypographyPanel } from './panels/TypographyPanel.js';
import { VisualDiffPanel } from './panels/VisualDiffPanel.js';

export interface ToolbarBridge {
  updateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings>;
  resetSettings(): Promise<StudioSettings>;
  updateUiState(patch: Partial<ToolbarUiState>): Promise<ToolbarUiState>;
  detect3DRuntime?: () => Promise<ThreeDRuntimeProbeResult | null>;
  captureVisibleTab?: (payload?: CaptureVisibleTabPayload) => Promise<string>;
  getWindowBounds?: () => Promise<WindowBoundsInfo>;
  setWindowBounds?: (width: number, height: number) => Promise<WindowBoundsInfo>;
  listCaptureStorage?: () => Promise<CaptureStorageListResult>;
  getCaptureRecord?: (id: string) => Promise<StoredCaptureRecord | null>;
  saveCaptureRecord?: (record: StoredCaptureRecord) => Promise<{
    readonly saved: StoredCaptureSummary;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  renameCaptureRecord?: (
    id: string,
    label: string,
  ) => Promise<{ readonly updated: StoredCaptureSummary | null }>;
  deleteCaptureRecord?: (id: string) => Promise<{
    readonly deleted: boolean;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  saveComparisonRecord?: (record: StoredComparisonRecord) => Promise<{
    readonly saved: StoredComparisonRecord;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  deleteComparisonRecord?: (id: string) => Promise<{
    readonly deleted: boolean;
    readonly quota: CaptureStorageQuotaInfo;
  }>;
  getResponsivePresets?: () => Promise<readonly ResponsivePreset[]>;
  setResponsivePresets?: (
    presets: readonly ResponsivePreset[],
  ) => Promise<readonly ResponsivePreset[]>;
}

interface ToolbarAppProps {
  readonly initialSnapshot: StudioStateSnapshot;
  readonly bridge: ToolbarBridge;
  readonly inspection: InspectionServicePort;
  readonly editManager: EditManagerPort;
  readonly onSetHostVisibility?: (visible: boolean) => void;
  readonly onRequestClose: () => void;
}

function getDefaultWorkspaceSize(toolId: ToolId | 'settings'): ElementDimensions {
  switch (toolId) {
    case 'capture':
    case 'responsive':
    case 'visual-diff':
      return { width: 820, height: 500 };
    case 'assets':
    case 'design-system':
    case 'design-md':
      return { width: 780, height: 470 };
    case 'inspect':
    case 'colors':
    case 'fonts':
    case 'dom-layers':
    case 'flex-grid':
    case 'edit-text':
      return { width: 520, height: 390 };
    case 'measure':
    case 'settings':
      return { width: 460, height: 340 };
    default:
      return { width: 440, height: 260 };
  }
}

export function ToolbarApp({
  initialSnapshot,
  bridge,
  inspection,
  editManager,
  onSetHostVisibility,
  onRequestClose,
}: ToolbarAppProps) {
  const [settings, setSettings] = useState<StudioSettings>(initialSnapshot.settings);
  const [uiState, setUiState] = useState<ToolbarUiState>(() => ({
    ...initialSnapshot.uiState,
    moreExpanded:
      initialSnapshot.uiState.moreExpanded ?? initialSnapshot.settings.defaultExpandedMore,
  }));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Phase 2 reactive inspection state
  const [pickerMode, setPickerMode] = useState(() => inspection.getPickerMode());
  const [selectedInspection, setSelectedInspection] = useState<ElementInspection | null>(() =>
    inspection.getSelectedInspection(),
  );
  const [colorsData, setColorsData] = useState<ColorExtractionResult | null>(() =>
    initialSnapshot.uiState.activeTool === 'colors' ? inspection.extractColors() : null,
  );
  const [typographyData, setTypographyData] = useState<TypographyExtractionResult | null>(() =>
    initialSnapshot.uiState.activeTool === 'fonts' ? inspection.extractTypography() : null,
  );
  const [measurementData, setMeasurementData] = useState<MeasurementSnapshot>(() =>
    inspection.getMeasurement(),
  );
  const [domTreeData, setDomTreeData] = useState<DomTreeSnapshot | null>(() =>
    initialSnapshot.uiState.activeTool === 'dom-layers' ? inspection.scanDomTree() : null,
  );
  const [layoutData, setLayoutData] = useState<LayoutScanResult | null>(() =>
    initialSnapshot.uiState.activeTool === 'flex-grid' ? inspection.scanLayouts() : null,
  );

  // Phase 3 reactive editing state
  const [inspectTab, setInspectTab] = useState<InspectTab>('overview');
  const [historyStatus, setHistoryStatus] = useState<EditHistoryStatus>(() =>
    editManager.getHistoryStatus(),
  );
  const [editVersion, setEditVersion] = useState(0);

  // Phase 4 reactive asset intelligence state
  const [assetsData, setAssetsData] = useState<AssetScanResult | null>(null);
  const [assetsProgress, setAssetsProgress] = useState<AssetScanProgress | null>(null);
  const [isScanningAssets, setIsScanningAssets] = useState(false);
  const assetScanControllerRef = useRef<AbortController | null>(null);

  // Phase 5 reactive design system intelligence state
  const [designSystemData, setDesignSystemData] = useState<DesignSystemSnapshot | null>(() =>
    inspection.getCachedDesignSystem(),
  );
  const [designSystemProgress, setDesignSystemProgress] = useState<DesignSystemScanProgress | null>(
    null,
  );
  const [isScanningDesignSystem, setIsScanningDesignSystem] = useState(false);
  const [designSystemError, setDesignSystemError] = useState<string | null>(null);
  const designSystemControllerRef = useRef<AbortController | null>(null);

  // Phase 6 reactive capture, responsive, and visual comparison state
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureProgress, setCaptureProgress] = useState<CaptureProgress | null>(null);
  const [activeCapture, setActiveCapture] = useState<{
    readonly artifact: CaptureArtifact;
    readonly thumbnailDataUrl: string;
  } | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [captureRegionPending, setCaptureRegionPending] = useState<{
    readonly hideStudioUi: boolean;
    readonly fixedHeaderHandling: FixedHeaderHandling;
  } | null>(null);
  const captureAbortRef = useRef<AbortController | null>(null);
  const [savedCaptures, setSavedCaptures] = useState<readonly StoredCaptureSummary[]>([]);
  const [savedComparisons, setSavedComparisons] = useState<readonly StoredComparisonRecord[]>([]);
  const [captureQuota, setCaptureQuota] = useState<CaptureStorageQuotaInfo | null>(null);

  const [responsivePresets, setResponsivePresets] = useState<readonly ResponsivePreset[]>(
    DEFAULT_RESPONSIVE_PRESETS,
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>('iphone-14');
  const [secondaryPresetId, setSecondaryPresetId] = useState<string>('desktop-1440');
  const [respEnvMode, setRespEnvMode] = useState<'real-tab' | 'simulated-frame'>('simulated-frame');
  const [respSideBySide, setRespSideBySide] = useState(false);
  const [respRotated, setRespRotated] = useState(false);
  const [simulationHtml, setSimulationHtml] = useState('');
  const [respAudit, setRespAudit] = useState<ResponsiveAuditResult | null>(null);
  const [respSecondaryAudit, setRespSecondaryAudit] = useState<ResponsiveAuditResult | null>(null);
  const [currentWindowBounds, setCurrentWindowBounds] = useState<WindowBoundsInfo | null>(null);
  const [originalWindowBounds, setOriginalWindowBounds] = useState<WindowBoundsInfo | null>(null);
  const [respResizeFeedback, setRespResizeFeedback] = useState<string | null>(null);

  const [diffBaseline, setDiffBaseline] = useState<VisualDiffImageRef | null>(null);
  const [diffCandidate, setDiffCandidate] = useState<VisualDiffImageRef | null>(null);
  const [diffResult, setDiffResult] = useState<VisualComparisonResult | null>(null);
  const [diffStrategy, setDiffStrategy] = useState<DimensionNormalizationStrategy>('crop-common');
  const [diffThreshold, setDiffThreshold] = useState<number>(24);
  const [isComparingDiff, setIsComparingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const childEscapeHandlerRef = useRef<(() => boolean) | null>(null);

  const isDark = settings.theme === 'dark';
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const moreExpanded = uiState.moreExpanded ?? settings.defaultExpandedMore;

  const registerEscapeHandler = useCallback((handler: (() => boolean) | null) => {
    childEscapeHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    return inspection.subscribeOverlay((overlay) => {
      setPickerMode(inspection.getPickerMode());
      setSelectedInspection(inspection.getSelectedInspection());
      setMeasurementData(overlay.measurement ?? { primary: null, target: null, distance: null });
    });
  }, [inspection]);

  useEffect(() => {
    return editManager.subscribe((nextStatus) => {
      setHistoryStatus(nextStatus);
      setEditVersion((v) => v + 1);
      setSelectedInspection(inspection.getSelectedInspection());
    });
  }, [editManager, inspection]);

  const editableSnapshot = useMemo(() => {
    void editVersion;
    return selectedInspection ? editManager.getEditableSnapshot(selectedInspection.nodeId) : null;
  }, [editManager, editVersion, selectedInspection]);

  const commitPosition = useCallback(
    async (position: ToolbarPosition) => {
      try {
        const next = await bridge.updateUiState({ position });
        setUiState(next);
        setErrorBanner(null);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to save position');
      }
    },
    [bridge],
  );

  const {
    containerRef,
    containerSize,
    viewport,
    position,
    announcement,
    dragHandlers,
    onHandleKeyDown,
    resetPosition,
  } = useDrag({
    initialPosition: uiState.position,
    label: 'Toolbar',
    onCommitPosition: commitPosition,
  });

  const handleUpdateSettings = useCallback(
    async (patch: Partial<StudioSettings>) => {
      const previousSettings = settings;
      const previousMoreExpanded = uiState.moreExpanded;
      setSettings((prev) => ({ ...prev, ...patch }));
      if (patch.defaultExpandedMore !== undefined) {
        setUiState((prev) => ({
          ...prev,
          moreExpanded: patch.defaultExpandedMore ?? prev.moreExpanded,
        }));
      }
      try {
        const next = await bridge.updateSettings(patch);
        setSettings(next);
        if (patch.defaultExpandedMore !== undefined) {
          setUiState((prev) => ({ ...prev, moreExpanded: next.defaultExpandedMore }));
        }
        setErrorBanner(null);
      } catch (err) {
        setSettings(previousSettings);
        if (patch.defaultExpandedMore !== undefined) {
          setUiState((prev) => ({ ...prev, moreExpanded: previousMoreExpanded }));
        }
        setErrorBanner(err instanceof Error ? err.message : 'Failed to save settings');
      }
    },
    [bridge, settings, uiState.moreExpanded],
  );

  const handleResetSettings = useCallback(async () => {
    try {
      const next = await bridge.resetSettings();
      setSettings(next);
      setUiState((prev) => ({ ...prev, moreExpanded: next.defaultExpandedMore }));
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reset settings');
    }
  }, [bridge]);

  const handleUpdateUi = useCallback(
    async (patch: Partial<ToolbarUiState>) => {
      setUiState((prev) => ({ ...prev, ...patch }));
      try {
        const next = await bridge.updateUiState(patch);
        setUiState(next);
        setErrorBanner(null);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to save toolbar state');
      }
    },
    [bridge],
  );

  const cancelAssetScan = useCallback(() => {
    assetScanControllerRef.current?.abort();
    setIsScanningAssets(false);
  }, []);

  const cancelDesignSystemScan = useCallback(() => {
    designSystemControllerRef.current?.abort();
    setIsScanningDesignSystem(false);
  }, []);

  const runDesignSystemScan = useCallback(
    async (forceRefresh: boolean = false) => {
      if (!forceRefresh) {
        const cached = inspection.getCachedDesignSystem();
        if (cached) {
          setDesignSystemData(cached);
          setDesignSystemError(null);
          return;
        }
      }
      designSystemControllerRef.current?.abort();
      const controller = new AbortController();
      designSystemControllerRef.current = controller;
      setIsScanningDesignSystem(true);
      setDesignSystemError(null);
      setDesignSystemProgress({ scannedNodes: 0, totalNodes: 0 });
      try {
        const snapshot = await inspection.scanDesignSystem({
          forceRefresh,
          signal: controller.signal,
          onProgress: (p) => {
            if (designSystemControllerRef.current === controller) {
              setDesignSystemProgress(p);
            }
          },
        });
        if (designSystemControllerRef.current === controller) {
          setDesignSystemData(snapshot);
        }
      } catch (err) {
        if (
          !(err instanceof DOMException && err.name === 'AbortError') &&
          designSystemControllerRef.current === controller
        ) {
          setDesignSystemError(err instanceof Error ? err.message : 'Design system scan failed');
        }
      } finally {
        if (designSystemControllerRef.current === controller) {
          designSystemControllerRef.current = null;
          setIsScanningDesignSystem(false);
        }
      }
    },
    [inspection],
  );

  const runAssetScan = useCallback(async () => {
    assetScanControllerRef.current?.abort();
    const controller = new AbortController();
    assetScanControllerRef.current = controller;
    setIsScanningAssets(true);
    setAssetsProgress({
      status: 'scanning',
      scannedNodes: 0,
      totalNodes: 0,
      foundAssets: 0,
    });
    try {
      const runtimeProbe = bridge.detect3DRuntime ? await bridge.detect3DRuntime() : null;
      if (assetScanControllerRef.current !== controller) return;
      const scanned = await inspection.scanAssets({
        signal: controller.signal,
        runtimeProbe,
        onProgress: (p) => {
          if (assetScanControllerRef.current === controller) {
            setAssetsProgress(p);
          }
        },
      });
      if (assetScanControllerRef.current === controller) {
        setAssetsData(scanned);
      }
    } catch (err) {
      if (assetScanControllerRef.current === controller) {
        setErrorBanner(err instanceof Error ? err.message : 'Asset scan failed');
      }
    } finally {
      if (assetScanControllerRef.current === controller) {
        assetScanControllerRef.current = null;
        setIsScanningAssets(false);
      }
    }
  }, [bridge, inspection]);

  const refreshCaptureLibrary = useCallback(async () => {
    if (!bridge.listCaptureStorage) return;
    try {
      const listed = await bridge.listCaptureStorage();
      setSavedCaptures(listed.captures);
      setSavedComparisons(listed.comparisons);
      setCaptureQuota(listed.quota);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Unable to read capture library');
    }
  }, [bridge]);

  const cancelCapture = useCallback(() => {
    captureAbortRef.current?.abort();
    captureAbortRef.current = null;
    setCaptureRegionPending(null);
    setIsCapturing(false);
    setCaptureProgress(null);
    onSetHostVisibility?.(true);
  }, [onSetHostVisibility]);

  const runCaptureWorkflow = useCallback(
    async (options: {
      readonly mode: CaptureMode;
      readonly hideStudioUi: boolean;
      readonly fixedHeaderHandling: FixedHeaderHandling;
      readonly region?: CaptureRegionRect;
      readonly label?: string;
      readonly autoSave?: boolean;
    }): Promise<{
      readonly artifact: CaptureArtifact;
      readonly thumbnailDataUrl: string;
    } | null> => {
      if (!bridge.captureVisibleTab) {
        setCaptureError('Chrome visible-tab capture bridge is unavailable.');
        return null;
      }
      if (options.mode === 'region' && !options.region) {
        setCaptureRegionPending({
          hideStudioUi: options.hideStudioUi,
          fixedHeaderHandling: options.fixedHeaderHandling,
        });
        setCaptureError(null);
        return null;
      }

      captureAbortRef.current?.abort();
      const controller = new AbortController();
      captureAbortRef.current = controller;
      setIsCapturing(true);
      setCaptureError(null);
      setCaptureProgress({
        stage: 'preparing',
        currentSlice: 0,
        totalSlices: 1,
        message: 'Starting capture…',
      });

      try {
        const result = await inspection.runCapture(options, {
          captureVisibleTab: () => bridge.captureVisibleTab!({ format: 'png' }),
          setStudioUiVisible: (visible) => onSetHostVisibility?.(visible),
          signal: controller.signal,
          onProgress: (p) => {
            if (captureAbortRef.current === controller) {
              setCaptureProgress(p);
            }
          },
        });
        if (captureAbortRef.current !== controller) return null;
        setActiveCapture(result);
        if (options.autoSave && bridge.saveCaptureRecord) {
          await bridge.saveCaptureRecord({
            metadata: result.artifact,
            mimeType: result.artifact.mimeType,
            dataUrl: result.artifact.dataUrl,
            thumbnailDataUrl: result.thumbnailDataUrl,
          });
          await refreshCaptureLibrary();
        }
        return result;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return null;
        }
        if (captureAbortRef.current === controller) {
          setCaptureError(err instanceof Error ? err.message : 'Capture failed');
        }
        return null;
      } finally {
        onSetHostVisibility?.(true);
        if (captureAbortRef.current === controller) {
          captureAbortRef.current = null;
          setIsCapturing(false);
        }
      }
    },
    [bridge, inspection, onSetHostVisibility, refreshCaptureLibrary],
  );

  const loadResponsiveWorkspace = useCallback(async () => {
    setSimulationHtml(inspection.buildResponsivePreviewHtml());
    if (bridge.getResponsivePresets) {
      try {
        const loaded = await bridge.getResponsivePresets();
        setResponsivePresets(sanitizeResponsivePresets(loaded));
      } catch {
        setResponsivePresets(DEFAULT_RESPONSIVE_PRESETS);
      }
    }
    if (bridge.getWindowBounds) {
      try {
        const bounds = await bridge.getWindowBounds();
        setCurrentWindowBounds(bounds);
        setOriginalWindowBounds((prev) => prev ?? bounds);
      } catch {
        // Window bounds query optional
      }
    }
    const activePreset =
      responsivePresets.find((p) => p.id === selectedPresetId) ?? responsivePresets[0]!;
    setRespAudit(inspection.runResponsiveAudit(activePreset, respEnvMode));
  }, [bridge, inspection, respEnvMode, responsivePresets, selectedPresetId]);

  const executeDiffCalculation = useCallback(
    async (
      base: VisualDiffImageRef | null,
      cand: VisualDiffImageRef | null,
      strat: DimensionNormalizationStrategy,
      tol: number,
    ) => {
      if (!base || !cand) {
        setDiffResult(null);
        return;
      }
      setIsComparingDiff(true);
      setDiffError(null);
      try {
        const res = await compareVisualImages(base, cand, {
          strategy: strat,
          threshold: tol,
        });
        setDiffResult(res);
      } catch (err) {
        setDiffError(err instanceof Error ? err.message : 'Visual comparison failed');
      } finally {
        setIsComparingDiff(false);
      }
    },
    [],
  );

  const updateDiffState = useCallback(
    (patch: {
      readonly baseline?: VisualDiffImageRef | null;
      readonly candidate?: VisualDiffImageRef | null;
      readonly strategy?: DimensionNormalizationStrategy;
      readonly threshold?: number;
    }) => {
      const nextBaseline = patch.baseline !== undefined ? patch.baseline : diffBaseline;
      const nextCandidate = patch.candidate !== undefined ? patch.candidate : diffCandidate;
      const nextStrategy = patch.strategy !== undefined ? patch.strategy : diffStrategy;
      const nextThreshold = patch.threshold !== undefined ? patch.threshold : diffThreshold;

      if (patch.baseline !== undefined) setDiffBaseline(patch.baseline);
      if (patch.candidate !== undefined) setDiffCandidate(patch.candidate);
      if (patch.strategy !== undefined) setDiffStrategy(patch.strategy);
      if (patch.threshold !== undefined) setDiffThreshold(patch.threshold);

      if (nextBaseline && nextCandidate) {
        void executeDiffCalculation(nextBaseline, nextCandidate, nextStrategy, nextThreshold);
      }
    },
    [diffBaseline, diffCandidate, diffStrategy, diffThreshold, executeDiffCalculation],
  );

  useEffect(() => {
    return () => {
      assetScanControllerRef.current?.abort();
      designSystemControllerRef.current?.abort();
      captureAbortRef.current?.abort();
      onSetHostVisibility?.(true);
    };
  }, [onSetHostVisibility]);

  const activateToolWorkflow = useCallback(
    (toolId: ToolId | null) => {
      if (toolId !== 'assets') {
        cancelAssetScan();
      }
      if (toolId !== 'design-system' && toolId !== 'design-md') {
        cancelDesignSystemScan();
      }
      if (toolId !== 'capture') {
        cancelCapture();
      }
      if (!toolId) {
        inspection.setPickerMode('idle');
        inspection.highlightLayoutContainer(null, false);
        return;
      }

      const def = getToolById(toolId);
      if (def.status === 'planned') {
        inspection.setPickerMode('idle');
        inspection.highlightLayoutContainer(null, false);
        return;
      }

      if (toolId !== 'flex-grid') {
        inspection.highlightLayoutContainer(null, false);
      }

      switch (toolId) {
        case 'inspect':
          inspection.setPickerMode('inspect');
          setSelectedInspection(inspection.getSelectedInspection());
          break;
        case 'edit-text':
          inspection.setPickerMode('inspect');
          setSelectedInspection(inspection.getSelectedInspection());
          break;
        case 'assets':
          inspection.setPickerMode('idle');
          void runAssetScan();
          break;
        case 'colors':
          inspection.setPickerMode('idle');
          setColorsData(inspection.extractColors());
          break;
        case 'fonts':
          inspection.setPickerMode('idle');
          setTypographyData(inspection.extractTypography());
          break;
        case 'measure':
          inspection.setPickerMode('measure-primary');
          setMeasurementData(inspection.getMeasurement());
          break;
        case 'dom-layers':
          inspection.setPickerMode('idle');
          setDomTreeData(inspection.scanDomTree());
          break;
        case 'flex-grid':
          inspection.setPickerMode('idle');
          setLayoutData(inspection.scanLayouts());
          break;
        case 'design-system':
        case 'design-md':
          inspection.setPickerMode('idle');
          void runDesignSystemScan(false);
          break;
        case 'capture':
          inspection.setPickerMode('idle');
          void refreshCaptureLibrary();
          break;
        case 'responsive':
          inspection.setPickerMode('idle');
          void loadResponsiveWorkspace();
          break;
        case 'visual-diff':
          inspection.setPickerMode('idle');
          void refreshCaptureLibrary();
          break;
      }
    },
    [
      cancelAssetScan,
      cancelCapture,
      cancelDesignSystemScan,
      inspection,
      loadResponsiveWorkspace,
      refreshCaptureLibrary,
      runAssetScan,
      runDesignSystemScan,
    ],
  );

  // Sync external picker mode or persisted asset scan on initial mount
  useEffect(() => {
    if (
      initialSnapshot.uiState.activeTool === 'inspect' ||
      initialSnapshot.uiState.activeTool === 'edit-text'
    ) {
      inspection.setPickerMode('inspect');
    } else if (initialSnapshot.uiState.activeTool === 'measure') {
      inspection.setPickerMode('measure-primary');
    } else if (initialSnapshot.uiState.activeTool === 'assets') {
      let active = true;
      const controller = new AbortController();
      assetScanControllerRef.current = controller;
      const startTimer = window.setTimeout(() => {
        if (active) setIsScanningAssets(true);
      }, 0);
      const probePromise = bridge.detect3DRuntime
        ? bridge.detect3DRuntime()
        : Promise.resolve(null);
      void probePromise
        .then((runtimeProbe) =>
          inspection.scanAssets({
            signal: controller.signal,
            runtimeProbe,
            onProgress: (p) => {
              if (active && assetScanControllerRef.current === controller) {
                setAssetsProgress(p);
              }
            },
          }),
        )
        .then((res) => {
          if (active && assetScanControllerRef.current === controller) {
            setAssetsData(res);
          }
        })
        .catch((err) => {
          if (active) {
            setErrorBanner(err instanceof Error ? err.message : 'Asset scan failed');
          }
        })
        .finally(() => {
          window.clearTimeout(startTimer);
          if (assetScanControllerRef.current === controller) {
            assetScanControllerRef.current = null;
            if (active) {
              setIsScanningAssets(false);
            }
          }
        });
      return () => {
        active = false;
        window.clearTimeout(startTimer);
        controller.abort();
        if (assetScanControllerRef.current === controller) {
          assetScanControllerRef.current = null;
        }
      };
    } else if (
      initialSnapshot.uiState.activeTool === 'design-system' ||
      initialSnapshot.uiState.activeTool === 'design-md'
    ) {
      let active = true;
      const controller = new AbortController();
      designSystemControllerRef.current = controller;
      const startTimer = window.setTimeout(() => {
        if (active) setIsScanningDesignSystem(true);
      }, 0);
      void inspection
        .scanDesignSystem({
          signal: controller.signal,
          onProgress: (p) => {
            if (active && designSystemControllerRef.current === controller) {
              setDesignSystemProgress(p);
            }
          },
        })
        .then((res) => {
          if (active && designSystemControllerRef.current === controller) {
            setDesignSystemData(res);
          }
        })
        .catch((err) => {
          if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
            setDesignSystemError(err instanceof Error ? err.message : 'Design system scan failed');
          }
        })
        .finally(() => {
          window.clearTimeout(startTimer);
          if (designSystemControllerRef.current === controller) {
            designSystemControllerRef.current = null;
            if (active) {
              setIsScanningDesignSystem(false);
            }
          }
        });
      return () => {
        active = false;
        window.clearTimeout(startTimer);
        controller.abort();
        if (designSystemControllerRef.current === controller) {
          designSystemControllerRef.current = null;
        }
      };
    } else if (
      initialSnapshot.uiState.activeTool === 'capture' ||
      initialSnapshot.uiState.activeTool === 'visual-diff'
    ) {
      let active = true;
      if (bridge.listCaptureStorage) {
        void bridge
          .listCaptureStorage()
          .then((listed) => {
            if (!active) return;
            setSavedCaptures(listed.captures);
            setSavedComparisons(listed.comparisons);
            setCaptureQuota(listed.quota);
          })
          .catch(() => {});
      }
      return () => {
        active = false;
      };
    } else if (initialSnapshot.uiState.activeTool === 'responsive') {
      let active = true;
      void Promise.resolve().then(async () => {
        if (!active) return;
        setSimulationHtml(inspection.buildResponsivePreviewHtml());
        if (bridge.getResponsivePresets) {
          try {
            const loaded = await bridge.getResponsivePresets();
            if (active) setResponsivePresets(sanitizeResponsivePresets(loaded));
          } catch {
            // keep defaults
          }
        }
        if (bridge.getWindowBounds) {
          try {
            const bounds = await bridge.getWindowBounds();
            if (active) {
              setCurrentWindowBounds(bounds);
              setOriginalWindowBounds((prev) => prev ?? bounds);
            }
          } catch {
            // ignore
          }
        }
      });
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [bridge, initialSnapshot.uiState.activeTool, inspection]);

  const handleSelectTool = useCallback(
    (toolId: ToolId) => {
      setSettingsOpen(false);
      const nextActive = uiState.activeTool === toolId ? null : toolId;
      activateToolWorkflow(nextActive);
      void handleUpdateUi({
        activeTool: nextActive,
        ...(nextActive ? { workspaceMinimized: false } : {}),
      });
    },
    [activateToolWorkflow, handleUpdateUi, uiState.activeTool],
  );

  const isEditableElement = (node: EventTarget | null): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || node.isContentEditable;
  };

  // Global Alt+Shift+<Key> & host-safe Escape fallback (works even with closed Shadow DOM)
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const topTarget = event.composedPath()[0] ?? event.target;
        const isClosedHost =
          topTarget instanceof Element &&
          topTarget.tagName.toLowerCase() === 'web-inspector-studio-host';
        if (!isClosedHost && isEditableElement(topTarget)) {
          return;
        }
        if (settingsOpen) {
          event.stopPropagation();
          event.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (inspection.getPickerMode() !== 'idle') {
          return;
        }
        if (childEscapeHandlerRef.current?.()) {
          event.stopPropagation();
          event.preventDefault();
          return;
        }
        if (uiState.activeTool) {
          event.stopPropagation();
          event.preventDefault();
          activateToolWorkflow(null);
          void handleUpdateUi({ activeTool: null, workspaceMinimized: false });
        }
        return;
      }

      if (!(event.altKey && event.shiftKey) || event.ctrlKey || event.metaKey) return;
      const keyUpper = event.key.toUpperCase();
      if (keyUpper === 'I') return;

      const matched = TOOL_REGISTRY.find(
        (tool) => tool.status === 'ready' && tool.shortcutHint?.toUpperCase() === keyUpper,
      );
      if (matched) {
        event.preventDefault();
        event.stopPropagation();
        handleSelectTool(matched.id);
      }
    };

    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [
    activateToolWorkflow,
    handleSelectTool,
    handleUpdateUi,
    inspection,
    settingsOpen,
    uiState.activeTool,
  ]);

  // Scoped single-key shortcuts inside Shadow DOM (works reliably in both open & closed mode)
  const handleStudioKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        if (settingsOpen) {
          event.stopPropagation();
          event.preventDefault();
          setSettingsOpen(false);
          return;
        }
        if (inspection.getPickerMode() !== 'idle') {
          return;
        }
        if (childEscapeHandlerRef.current?.()) {
          event.stopPropagation();
          event.preventDefault();
          return;
        }
        if (uiState.activeTool) {
          event.stopPropagation();
          event.preventDefault();
          activateToolWorkflow(null);
          void handleUpdateUi({ activeTool: null, workspaceMinimized: false });
        }
        return;
      }

      event.stopPropagation();
      if (isEditableElement(event.target)) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const keyUpper = event.key.toUpperCase();
      const matched = TOOL_REGISTRY.find(
        (tool) => tool.status === 'ready' && tool.shortcutHint?.toUpperCase() === keyUpper,
      );
      if (matched) {
        event.preventDefault();
        handleSelectTool(matched.id);
      }
    },
    [
      activateToolWorkflow,
      handleSelectTool,
      handleUpdateUi,
      inspection,
      settingsOpen,
      uiState.activeTool,
    ],
  );

  const handleToolbarGridKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const target = e.target as HTMLElement | null;
    const btn = target?.closest('button[data-testid^="wis-tool-"]');
    if (!btn) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-testid^="wis-tool-"]'),
    );
    const currentIdx = buttons.indexOf(btn as HTMLButtonElement);
    if (currentIdx === -1) return;

    e.preventDefault();
    let nextIdx = currentIdx;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = buttons.length - 1;
    buttons[nextIdx]?.focus();
  }, []);

  const activeTool: ToolDefinition | null = uiState.activeTool
    ? getToolById(uiState.activeTool)
    : null;

  const resolvedToolbarPos = position ?? getDefaultToolbarPosition(containerSize, viewport);
  const toolbarAnchorRect: ToolbarAnchorRect = {
    x: resolvedToolbarPos.x,
    y: resolvedToolbarPos.y,
    width: containerSize.width,
    height: containerSize.height,
  };

  const stylePos = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : { left: '50%', bottom: '24px', transform: 'translateX(-50%)' };

  const workspaceOpen = settingsOpen || activeTool !== null;
  const workspaceTitle = settingsOpen
    ? 'Studio Settings'
    : activeTool?.id === 'assets'
      ? 'Asset Library'
      : (activeTool?.label ?? '');

  const workspaceBadge = settingsOpen
    ? 'Local'
    : activeTool?.id === 'assets'
      ? assetsData
        ? `${assetsData.assets.length} assets`
        : isScanningAssets
          ? 'Scanning'
          : 'Ready'
      : activeTool?.status === 'planned'
        ? `Phase ${activeTool.plannedPhase}`
        : activeTool?.shortcutHint;

  const defaultWsSize = settingsOpen
    ? getDefaultWorkspaceSize('settings')
    : activeTool
      ? getDefaultWorkspaceSize(activeTool.id)
      : { width: 480, height: 340 };

  const renderToolButton = (tool: ToolDefinition) => {
    const selected = uiState.activeTool === tool.id && !settingsOpen;
    const isPlanned = tool.status === 'planned';
    const baseBtn = isDark
      ? 'border-zinc-800/80 bg-zinc-900/75 text-zinc-300 hover:border-violet-500/45 hover:bg-zinc-800/90 hover:text-white'
      : 'border-zinc-200/90 bg-zinc-50 text-zinc-700 hover:border-violet-400/70 hover:bg-violet-50/40 hover:text-zinc-950';
    const activeBtn = isDark
      ? 'border-violet-500/80 bg-violet-500/18 text-violet-200 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.28)]'
      : 'border-violet-600 bg-violet-50 text-violet-700 shadow-[inset_0_0_0_1px_rgba(124,58,237,0.18)]';

    const tooltip = isPlanned
      ? `${tool.label} · Planned (Phase ${tool.plannedPhase})`
      : `${tool.label}${tool.shortcutHint ? ` (${tool.shortcutHint})` : ''} · Ready`;

    return (
      <button
        key={tool.id}
        type="button"
        data-testid={`wis-tool-${tool.id}`}
        aria-pressed={selected}
        aria-label={tooltip}
        title={tooltip}
        onClick={() => handleSelectTool(tool.id)}
        className={`group relative flex h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400 ${
          selected ? activeBtn : baseBtn
        } ${isPlanned && !selected ? 'opacity-60 hover:opacity-95' : ''}`}
      >
        {tool.shortcutHint && !isPlanned && (
          <kbd
            aria-hidden="true"
            className={`pointer-events-none absolute top-0.5 right-0.5 hidden rounded px-1 font-mono text-[8px] leading-tight transition sm:inline-block ${
              selected
                ? isDark
                  ? 'bg-violet-500/25 text-violet-200 opacity-100'
                  : 'bg-violet-600/15 text-violet-700 opacity-100'
                : isDark
                  ? 'bg-zinc-800 text-zinc-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                  : 'bg-zinc-200 text-zinc-600 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            }`}
          >
            {tool.shortcutHint}
          </kbd>
        )}
        <ToolIcon id={tool.id} className="h-4 w-4 shrink-0" />
        <span className="max-w-full truncate text-[10px] leading-tight font-medium tracking-[-0.01em]">
          {tool.shortLabel}
        </span>
      </button>
    );
  };

  const closeWorkspace = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    activateToolWorkflow(null);
    void handleUpdateUi({ activeTool: null, workspaceMinimized: false });
  };

  return (
    <div
      ref={studioRootRef}
      data-wis-root="true"
      onKeyDown={handleStudioKeyDown}
      className="pointer-events-none fixed inset-0"
    >
      <div className={captureRegionPending ? 'pointer-events-none invisible' : undefined}>
        {/* Independent Detached Tool Workspace */}
        {workspaceOpen && (
          <ToolWorkspace
            key={settingsOpen ? 'ws-settings' : `ws-${activeTool?.id ?? 'none'}`}
            title={workspaceTitle}
            {...(workspaceBadge ? { badge: workspaceBadge } : {})}
            theme={settings.theme}
            toolbarRect={toolbarAnchorRect}
            defaultSize={defaultWsSize}
            initialPosition={uiState.workspacePosition ?? null}
            initialSize={uiState.workspaceSize ?? null}
            minimized={uiState.workspaceMinimized ?? false}
            maximized={uiState.workspaceMaximized ?? false}
            onCommitPosition={(workspacePosition) => handleUpdateUi({ workspacePosition })}
            onCommitSize={(workspaceSize, committedPos) =>
              handleUpdateUi({
                workspaceSize,
                ...(committedPos ? { workspacePosition: committedPos } : {}),
              })
            }
            onResetLayout={() =>
              handleUpdateUi({
                workspacePosition: null,
                workspaceSize: null,
                workspaceMaximized: false,
                workspaceMinimized: false,
              })
            }
            onToggleMinimize={() =>
              void handleUpdateUi({ workspaceMinimized: !(uiState.workspaceMinimized ?? false) })
            }
            onToggleMaximize={() =>
              void handleUpdateUi({
                workspaceMaximized: !(uiState.workspaceMaximized ?? false),
                workspaceMinimized: false,
              })
            }
            onClose={closeWorkspace}
          >
            {settingsOpen && (
              <SettingsView
                settings={settings}
                isDark={isDark}
                onUpdateSettings={handleUpdateSettings}
                onResetSettings={handleResetSettings}
                onResetPosition={async () => {
                  const pos = resetPosition();
                  await handleUpdateUi({
                    position: pos,
                    workspacePosition: null,
                    workspaceSize: null,
                    workspaceMaximized: false,
                    workspaceMinimized: false,
                  });
                }}
                onClose={() => setSettingsOpen(false)}
              />
            )}

            {!settingsOpen && activeTool?.status === 'planned' && (
              <PlannedToolCard
                tool={activeTool}
                isDark={isDark}
                onDismiss={() => {
                  activateToolWorkflow(null);
                  void handleUpdateUi({ activeTool: null });
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'inspect' && (
              <InspectPanel
                inspection={selectedInspection}
                editableSnapshot={editableSnapshot}
                historyStatus={historyStatus}
                activeTab={inspectTab}
                isPicking={pickerMode === 'inspect'}
                isDark={isDark}
                onTabChange={setInspectTab}
                onTogglePicker={() =>
                  inspection.setPickerMode(pickerMode === 'inspect' ? 'idle' : 'inspect')
                }
                onSelectNode={(nodeId) => setSelectedInspection(inspection.inspectNode(nodeId))}
                onToggleHide={(nodeId) => {
                  inspection.toggleNodeHidden(nodeId);
                  setSelectedInspection(inspection.getSelectedInspection());
                }}
                onRestoreHidden={() => {
                  inspection.restoreAllHidden();
                  setSelectedInspection(inspection.getSelectedInspection());
                }}
                onApplyStyle={(property, rawValue, groupKey) =>
                  selectedInspection
                    ? editManager.setStyleProperty(
                        selectedInspection.nodeId,
                        property,
                        rawValue,
                        groupKey,
                      )
                    : { ok: false, error: 'No element selected' }
                }
                onResetStyleProperty={(property) => {
                  if (selectedInspection) {
                    editManager.resetStyleProperty(selectedInspection.nodeId, property);
                  }
                }}
                onUndo={() => {
                  editManager.undo();
                }}
                onRedo={() => {
                  editManager.redo();
                }}
                onResetElement={() => {
                  if (selectedInspection) {
                    editManager.resetElement(selectedInspection.nodeId);
                  }
                }}
                onResetPage={() => {
                  editManager.resetAllPageEdits();
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'edit-text' && (
              <EditTextPanel
                snapshot={editableSnapshot}
                historyStatus={historyStatus}
                isPicking={pickerMode === 'inspect'}
                isDark={isDark}
                onTogglePicker={() =>
                  inspection.setPickerMode(pickerMode === 'inspect' ? 'idle' : 'inspect')
                }
                onUpdateTextNode={(textIndex, nextText) => {
                  if (editableSnapshot) {
                    editManager.setTextNode(editableSnapshot.nodeId, textIndex, nextText);
                  }
                }}
                onResetText={() => {
                  if (editableSnapshot) {
                    editManager.resetText(editableSnapshot.nodeId);
                  }
                }}
                onUndo={() => {
                  editManager.undo();
                }}
                onRedo={() => {
                  editManager.redo();
                }}
                onResetElement={() => {
                  if (editableSnapshot) {
                    editManager.resetElement(editableSnapshot.nodeId);
                  }
                }}
                onResetPage={() => {
                  editManager.resetAllPageEdits();
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'design-system' && (
              <DesignSystemPanel
                data={designSystemData}
                progress={designSystemProgress}
                isScanning={isScanningDesignSystem}
                error={designSystemError}
                isDark={isDark}
                onRescan={() => void runDesignSystemScan(true)}
                onCancelScan={cancelDesignSystemScan}
                onExportCss={(snap) => inspection.exportDesignSystemCss(snap)}
                onExportJson={(snap) => inspection.exportDesignSystemJson(snap)}
                onOpenDesignMd={() => handleSelectTool('design-md')}
                onInspectNode={(nodeId) => {
                  setInspectTab('overview');
                  setSelectedInspection(inspection.inspectNode(nodeId));
                  inspection.setPickerMode('inspect');
                  void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'design-md' && (
              <DesignMdPanel
                data={designSystemData}
                progress={designSystemProgress}
                isScanning={isScanningDesignSystem}
                error={designSystemError}
                isDark={isDark}
                onRescan={() => void runDesignSystemScan(true)}
                onCancelScan={cancelDesignSystemScan}
                onDownloadMarkdown={(snap, md) => inspection.exportDesignMarkdown(snap, md)}
                onOpenDesignSystem={() => handleSelectTool('design-system')}
              />
            )}

            {!settingsOpen && activeTool?.id === 'assets' && (
              <AssetLibraryPanel
                result={assetsData}
                progress={assetsProgress}
                isScanning={isScanningAssets}
                isDark={isDark}
                onRegisterEscapeHandler={registerEscapeHandler}
                onRescan={() => void runAssetScan()}
                onCancelScan={cancelAssetScan}
                onDownloadSingle={(asset) => inspection.downloadAsset(asset)}
                onInspect3DModel={(asset, signal) => inspection.inspect3DModel(asset, signal)}
                onDownload3DPackage={(asset, gltf) =>
                  inspection.download3DModelPackage(asset, gltf)
                }
                onExportJson={(res) => inspection.exportAssetsJson(res)}
                onExportCsv={(items) => inspection.exportAssetsCsv(items)}
                onDownloadZip={(items) => inspection.downloadAssetsZip(items)}
              />
            )}

            {!settingsOpen && activeTool?.id === 'colors' && (
              <ColorsPanel
                data={colorsData}
                isDark={isDark}
                onRescan={() => setColorsData(inspection.extractColors())}
              />
            )}

            {!settingsOpen && activeTool?.id === 'fonts' && (
              <TypographyPanel
                data={typographyData}
                isDark={isDark}
                onRescan={() => setTypographyData(inspection.extractTypography())}
              />
            )}

            {!settingsOpen && activeTool?.id === 'measure' && (
              <MeasurePanel
                snapshot={measurementData}
                pickerMode={pickerMode}
                isDark={isDark}
                onStartMeasure={() => inspection.setPickerMode('measure-primary')}
                onClear={() => {
                  inspection.clearMeasurement();
                  setMeasurementData(inspection.getMeasurement());
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'dom-layers' && (
              <DomLayersPanel
                snapshot={domTreeData}
                selectedNodeId={selectedInspection?.nodeId ?? null}
                isDark={isDark}
                onRefresh={() => setDomTreeData(inspection.scanDomTree())}
                onSelectNode={(nodeId) => setSelectedInspection(inspection.inspectNode(nodeId))}
                onHoverNode={(nodeId) => inspection.hoverNode(nodeId)}
                onToggleHide={(nodeId) => {
                  inspection.toggleNodeHidden(nodeId);
                  setDomTreeData(inspection.scanDomTree());
                }}
                onRestoreHidden={() => {
                  inspection.restoreAllHidden();
                  setDomTreeData(inspection.scanDomTree());
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'flex-grid' && (
              <FlexGridPanel
                data={layoutData}
                isDark={isDark}
                onRescan={() => setLayoutData(inspection.scanLayouts())}
                onHighlight={(container, showAll) =>
                  inspection.highlightLayoutContainer(container, showAll)
                }
                onInspectNode={(nodeId) => {
                  cancelAssetScan();
                  inspection.highlightLayoutContainer(null, false);
                  setSelectedInspection(inspection.inspectNode(nodeId));
                  void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'capture' && (
              <CapturePanel
                isDark={isDark}
                isCapturing={isCapturing}
                progress={captureProgress}
                activeCapture={activeCapture?.artifact ?? null}
                savedCaptures={savedCaptures}
                quota={captureQuota}
                error={captureError}
                captureBridgeAvailable={Boolean(bridge.captureVisibleTab)}
                onStartCapture={(opts) => void runCaptureWorkflow({ ...opts })}
                onCancelCapture={cancelCapture}
                onDownloadPng={(dataUrl, filename) => {
                  inspection.downloadCapturePng(dataUrl, filename);
                }}
                onCopyPng={(dataUrl) => copyImageDataUrlToClipboard(dataUrl)}
                onSaveActiveCapture={async () => {
                  if (!activeCapture || !bridge.saveCaptureRecord) return;
                  try {
                    await bridge.saveCaptureRecord({
                      metadata: activeCapture.artifact,
                      mimeType: activeCapture.artifact.mimeType,
                      dataUrl: activeCapture.artifact.dataUrl,
                      thumbnailDataUrl: activeCapture.thumbnailDataUrl,
                    });
                    await refreshCaptureLibrary();
                  } catch (err) {
                    setCaptureError(err instanceof Error ? err.message : 'Unable to save capture');
                  }
                }}
                onLoadSavedCapture={async (id) => {
                  if (!bridge.getCaptureRecord) return;
                  const rec = await bridge.getCaptureRecord(id);
                  if (!rec) return;
                  setActiveCapture({
                    artifact: {
                      ...rec.metadata,
                      mimeType: rec.mimeType,
                      dataUrl: rec.dataUrl,
                    },
                    thumbnailDataUrl: rec.thumbnailDataUrl,
                  });
                }}
                onRenameSavedCapture={async (id, nextLabel) => {
                  if (!bridge.renameCaptureRecord) return;
                  await bridge.renameCaptureRecord(id, nextLabel);
                  await refreshCaptureLibrary();
                }}
                onDeleteSavedCapture={async (id) => {
                  if (!bridge.deleteCaptureRecord) return;
                  await bridge.deleteCaptureRecord(id);
                  await refreshCaptureLibrary();
                }}
                onExportAllZip={async () => {
                  if (!bridge.getCaptureRecord || savedCaptures.length === 0) return;
                  const fullRecords: StoredCaptureRecord[] = [];
                  for (const item of savedCaptures) {
                    const full = await bridge.getCaptureRecord(item.metadata.id);
                    if (full) fullRecords.push(full);
                  }
                  await inspection.exportCapturesArchive(fullRecords);
                }}
                onSendToVisualDiff={async (slot, capture) => {
                  let dataUrl = 'dataUrl' in capture ? capture.dataUrl : '';
                  const meta = 'metadata' in capture ? capture.metadata : capture;
                  if (!dataUrl && bridge.getCaptureRecord) {
                    const full = await bridge.getCaptureRecord(meta.id);
                    dataUrl = full?.dataUrl ?? '';
                  }
                  if (!dataUrl) return;
                  const ref: VisualDiffImageRef = {
                    id: meta.id,
                    label: meta.label,
                    source: 'metadata' in capture ? 'saved-capture' : 'studio-capture',
                    width: meta.width,
                    height: meta.height,
                    byteSize: meta.byteSize,
                    createdAt: meta.createdAt,
                    url: meta.url,
                    dataUrl,
                  };
                  updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
                  activateToolWorkflow('visual-diff');
                  void handleUpdateUi({ activeTool: 'visual-diff', workspaceMinimized: false });
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'responsive' && (
              <ResponsivePanel
                isDark={isDark}
                presets={responsivePresets}
                selectedPresetId={selectedPresetId}
                secondaryPresetId={secondaryPresetId}
                environmentMode={respEnvMode}
                sideBySide={respSideBySide}
                rotated={respRotated}
                simulationHtml={simulationHtml}
                audit={respAudit}
                secondaryAudit={respSecondaryAudit}
                currentWindowBounds={currentWindowBounds}
                originalWindowBounds={originalWindowBounds}
                resizeFeedback={respResizeFeedback}
                captureAvailable={Boolean(bridge.captureVisibleTab)}
                onSelectPreset={(id) => {
                  setSelectedPresetId(id);
                  const chosen =
                    responsivePresets.find((p) => p.id === id) ?? responsivePresets[0]!;
                  const effective = respRotated
                    ? { ...chosen, width: chosen.height, height: chosen.width }
                    : chosen;
                  if (respEnvMode === 'real-tab') {
                    setRespAudit(inspection.runResponsiveAudit(effective, 'real-tab'));
                  }
                }}
                onSelectSecondaryPreset={setSecondaryPresetId}
                onChangeEnvironmentMode={(nextMode) => {
                  setRespEnvMode(nextMode);
                  const chosen =
                    responsivePresets.find((p) => p.id === selectedPresetId) ??
                    responsivePresets[0]!;
                  const effective = respRotated
                    ? { ...chosen, width: chosen.height, height: chosen.width }
                    : chosen;
                  if (nextMode === 'simulated-frame') {
                    setSimulationHtml(inspection.buildResponsivePreviewHtml());
                  } else {
                    setRespAudit(inspection.runResponsiveAudit(effective, 'real-tab'));
                  }
                }}
                onToggleSideBySide={setRespSideBySide}
                onToggleRotate={() => setRespRotated((r) => !r)}
                onRunAudit={() => {
                  const chosen =
                    responsivePresets.find((p) => p.id === selectedPresetId) ??
                    responsivePresets[0]!;
                  const effective = respRotated
                    ? { ...chosen, width: chosen.height, height: chosen.width }
                    : chosen;
                  setSimulationHtml(inspection.buildResponsivePreviewHtml());
                  setRespAudit(inspection.runResponsiveAudit(effective, respEnvMode));
                }}
                onApplyWindowResize={async (preset) => {
                  if (!bridge.setWindowBounds) {
                    setRespResizeFeedback('Window resizing bridge unavailable.');
                    return;
                  }
                  if (bridge.getWindowBounds && !originalWindowBounds) {
                    try {
                      const before = await bridge.getWindowBounds();
                      setOriginalWindowBounds(before);
                    } catch {
                      // ignore
                    }
                  }
                  const updated = await bridge.setWindowBounds(preset.width, preset.height);
                  setCurrentWindowBounds(updated);
                  setRespResizeFeedback(
                    updated.note ?? `Resized window to ${updated.width}×${updated.height}.`,
                  );
                  window.setTimeout(() => {
                    setRespAudit(inspection.runResponsiveAudit(preset, 'real-tab'));
                  }, 120);
                }}
                onRestoreWindowResize={async () => {
                  if (!bridge.setWindowBounds || !originalWindowBounds) return;
                  const restored = await bridge.setWindowBounds(
                    originalWindowBounds.width,
                    originalWindowBounds.height,
                  );
                  setCurrentWindowBounds(restored);
                  setRespResizeFeedback(
                    `Restored browser window to ${restored.width}×${restored.height}.`,
                  );
                }}
                onAddPreset={async (name, width, height) => {
                  const next: ResponsivePreset = {
                    id: `custom-${Date.now().toString(36)}`,
                    name,
                    width,
                    height,
                    category: width < 640 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop',
                    builtIn: false,
                  };
                  const merged = sanitizeResponsivePresets([...responsivePresets, next]);
                  setResponsivePresets(merged);
                  setSelectedPresetId(next.id);
                  if (bridge.setResponsivePresets) {
                    await bridge.setResponsivePresets(merged);
                  }
                }}
                onDeletePreset={async (id) => {
                  const merged = sanitizeResponsivePresets(
                    responsivePresets.filter((p) => p.id !== id),
                  );
                  setResponsivePresets(merged);
                  if (selectedPresetId === id && merged[0]) {
                    setSelectedPresetId(merged[0].id);
                  }
                  if (bridge.setResponsivePresets) {
                    await bridge.setResponsivePresets(merged);
                  }
                }}
                onResetPresets={async () => {
                  setResponsivePresets(DEFAULT_RESPONSIVE_PRESETS);
                  if (bridge.setResponsivePresets) {
                    await bridge.setResponsivePresets(DEFAULT_RESPONSIVE_PRESETS);
                  }
                }}
                onInspectNode={(nodeId) => {
                  setInspectTab('overview');
                  setSelectedInspection(inspection.inspectNode(nodeId));
                  inspection.setPickerMode('inspect');
                  void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
                }}
                onCapturePresetComparison={async (primary, secondary) => {
                  if (!bridge.captureVisibleTab) return;
                  const original = bridge.getWindowBounds
                    ? await bridge.getWindowBounds().catch(() => null)
                    : null;
                  try {
                    if (bridge.setWindowBounds) {
                      await bridge.setWindowBounds(primary.width, primary.height);
                      await new Promise((r) => setTimeout(r, 150));
                    }
                    const capA = await runCaptureWorkflow({
                      mode: 'visible',
                      hideStudioUi: true,
                      fixedHeaderHandling: 'keep-all',
                      label: `${primary.name} (${primary.width}×${primary.height})`,
                    });
                    if (bridge.setWindowBounds) {
                      await bridge.setWindowBounds(secondary.width, secondary.height);
                      await new Promise((r) => setTimeout(r, 150));
                    }
                    const capB = await runCaptureWorkflow({
                      mode: 'visible',
                      hideStudioUi: true,
                      fixedHeaderHandling: 'keep-all',
                      label: `${secondary.name} (${secondary.width}×${secondary.height})`,
                    });
                    if (capA && capB) {
                      updateDiffState({
                        baseline: {
                          id: capA.artifact.id,
                          label: capA.artifact.label,
                          source: 'studio-capture',
                          width: capA.artifact.width,
                          height: capA.artifact.height,
                          byteSize: capA.artifact.byteSize,
                          createdAt: capA.artifact.createdAt,
                          dataUrl: capA.artifact.dataUrl,
                        },
                        candidate: {
                          id: capB.artifact.id,
                          label: capB.artifact.label,
                          source: 'studio-capture',
                          width: capB.artifact.width,
                          height: capB.artifact.height,
                          byteSize: capB.artifact.byteSize,
                          createdAt: capB.artifact.createdAt,
                          dataUrl: capB.artifact.dataUrl,
                        },
                      });
                      activateToolWorkflow('visual-diff');
                      void handleUpdateUi({ activeTool: 'visual-diff', workspaceMinimized: false });
                    }
                  } finally {
                    if (bridge.setWindowBounds && original) {
                      await bridge.setWindowBounds(original.width, original.height).catch(() => {});
                    }
                  }
                }}
                onAuditIframeDocument={(frameDoc, frameWin, preset, slot) => {
                  const res = runResponsiveLayoutAudit(
                    frameDoc,
                    frameWin,
                    preset,
                    'simulated-frame',
                  );
                  if (slot === 'primary') setRespAudit(res);
                  else setRespSecondaryAudit(res);
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'visual-diff' && (
              <VisualDiffPanel
                isDark={isDark}
                baseline={diffBaseline}
                candidate={diffCandidate}
                result={diffResult}
                savedCaptures={savedCaptures}
                savedComparisons={savedComparisons}
                strategy={diffStrategy}
                threshold={diffThreshold}
                isComparing={isComparingDiff}
                error={diffError}
                captureBridgeAvailable={Boolean(bridge.captureVisibleTab)}
                onSetSlotFromSavedCapture={async (slot, id) => {
                  if (!bridge.getCaptureRecord) return;
                  const rec = await bridge.getCaptureRecord(id);
                  if (!rec) return;
                  const ref: VisualDiffImageRef = {
                    id: rec.metadata.id,
                    label: rec.metadata.label,
                    source: 'saved-capture',
                    width: rec.metadata.width,
                    height: rec.metadata.height,
                    byteSize: rec.metadata.byteSize,
                    createdAt: rec.metadata.createdAt,
                    url: rec.metadata.url,
                    dataUrl: rec.dataUrl,
                  };
                  updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
                }}
                onCaptureLiveIntoSlot={async (slot) => {
                  const captured = await runCaptureWorkflow({
                    mode: 'visible',
                    hideStudioUi: true,
                    fixedHeaderHandling: 'keep-all',
                    label: `Live ${slot === 'baseline' ? 'Baseline' : 'Candidate'}`,
                  });
                  if (!captured) return;
                  const ref: VisualDiffImageRef = {
                    id: captured.artifact.id,
                    label: captured.artifact.label,
                    source: 'studio-capture',
                    width: captured.artifact.width,
                    height: captured.artifact.height,
                    byteSize: captured.artifact.byteSize,
                    createdAt: captured.artifact.createdAt,
                    url: captured.artifact.url,
                    dataUrl: captured.artifact.dataUrl,
                  };
                  updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
                }}
                onUploadFileToSlot={async (slot, file) => {
                  try {
                    setDiffError(null);
                    const ref = await readLocalImageFileAsRef(file);
                    if (slot === 'baseline') setDiffBaseline(ref);
                    else setDiffCandidate(ref);
                  } catch (err) {
                    setDiffError(err instanceof Error ? err.message : 'Unable to load image file');
                  }
                }}
                onChangeStrategy={(nextStrategy) => updateDiffState({ strategy: nextStrategy })}
                onChangeThreshold={(nextThreshold) => updateDiffState({ threshold: nextThreshold })}
                onRunComparison={async () => {
                  if (diffBaseline && diffCandidate) {
                    await executeDiffCalculation(
                      diffBaseline,
                      diffCandidate,
                      diffStrategy,
                      diffThreshold,
                    );
                  }
                }}
                onSaveComparison={async () => {
                  if (!diffResult || !bridge.saveComparisonRecord) return;
                  await bridge.saveComparisonRecord({
                    id: diffResult.id,
                    label: diffResult.label,
                    createdAt: diffResult.createdAt,
                    baselineId: diffResult.baseline.id,
                    baselineLabel: diffResult.baseline.label,
                    candidateId: diffResult.candidate.id,
                    candidateLabel: diffResult.candidate.label,
                    metrics: diffResult.metrics,
                    diffDataUrl: diffResult.diffDataUrl,
                    byteSize: estimateDataUrlByteSize(diffResult.diffDataUrl),
                  });
                  await refreshCaptureLibrary();
                }}
                onDeleteComparison={async (id) => {
                  if (!bridge.deleteComparisonRecord) return;
                  await bridge.deleteComparisonRecord(id);
                  await refreshCaptureLibrary();
                }}
                onDownloadDiffPng={(dataUrl, filename) => {
                  inspection.downloadCapturePng(dataUrl, filename);
                }}
              />
            )}
          </ToolWorkspace>
        )}

        {/* Compact Primary Floating Toolbar Dock */}
        {uiState.minimized ? (
          <div
            ref={containerRef}
            role="toolbar"
            aria-label="Web Inspector Studio (Minimized)"
            data-testid="wis-toolbar-minimized"
            data-wis-ui="true"
            data-theme={settings.theme}
            style={{ ...stylePos, pointerEvents: 'auto' }}
            {...dragHandlers}
            onPointerDown={(e) => {
              e.stopPropagation();
              dragHandlers.onPointerDown(e);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyUp={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className={`wis-surface fixed flex items-center gap-2 rounded-full border px-3 py-1.5 backdrop-blur-md select-none ${tokens.shellSurface}`}
          >
            <div className="wis-visually-hidden" aria-live="polite">
              {announcement}
            </div>
            <button
              type="button"
              data-drag-handle="true"
              aria-label="Move minimized toolbar. Use arrow keys to reposition."
              onKeyDown={onHandleKeyDown}
              className={`wis-drag-handle rounded-full p-0.5 ${tokens.iconBtn}`}
            >
              <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="h-2 w-2 rounded-full bg-violet-500" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Inspector Studio</span>
            {activeTool && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-medium ${tokens.badgeAccent}`}
              >
                {activeTool.shortLabel}
              </span>
            )}
            <button
              type="button"
              data-testid="wis-restore-btn"
              aria-label="Restore toolbar"
              title="Restore toolbar"
              onClick={() => void handleUpdateUi({ minimized: false })}
              className={`rounded-full p-1 transition ${tokens.iconBtn}`}
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="wis-close-btn"
              aria-label="Close toolbar"
              title="Close extension"
              onClick={onRequestClose}
              className={`rounded-full p-1 transition ${tokens.iconBtn}`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div
            ref={containerRef}
            role="toolbar"
            aria-label="Web Inspector Studio"
            data-testid="wis-toolbar"
            data-wis-ui="true"
            data-theme={settings.theme}
            style={{ ...stylePos, pointerEvents: 'auto' }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onKeyUp={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onKeyDown={handleToolbarGridKeyDown}
            className={`wis-surface fixed w-[548px] max-w-[calc(100vw-24px)] rounded-xl border p-2.5 backdrop-blur-md ${tokens.shellSurface}`}
          >
            <div className="wis-visually-hidden" aria-live="polite">
              {announcement}
            </div>

            {/* Header / Drag Handle */}
            <div
              data-testid="wis-drag-handle"
              className="wis-drag-handle mb-2 flex items-center justify-between gap-2 px-0.5 py-0.5"
              {...dragHandlers}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  data-drag-handle="true"
                  aria-label="Move toolbar. Use arrow keys to reposition."
                  title="Drag or use arrow keys to move toolbar"
                  onKeyDown={onHandleKeyDown}
                  className={`wis-drag-handle inline-flex h-5 w-5 shrink-0 items-center justify-center rounded ${tokens.iconBtn}`}
                >
                  <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" aria-hidden="true" />
                <span className="truncate text-[11px] font-semibold tracking-tight">
                  Web Inspector Studio
                </span>
                <span
                  className={`hidden rounded-full px-1.5 py-0.5 text-[9px] font-medium sm:inline-block ${tokens.badgeAccent}`}
                >
                  Studio
                </span>
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  data-testid="wis-style-editor-toggle"
                  aria-label="Toggle Visual Style Editor"
                  aria-pressed={uiState.activeTool === 'inspect' && inspectTab === 'edit'}
                  title="Visual Style Editor"
                  onClick={() => {
                    setSettingsOpen(false);
                    if (uiState.activeTool === 'inspect' && inspectTab === 'edit') {
                      setInspectTab('overview');
                      return;
                    }
                    setInspectTab('edit');
                    if (uiState.activeTool !== 'inspect') {
                      if (uiState.activeTool === 'assets') {
                        cancelAssetScan();
                      }
                      inspection.highlightLayoutContainer(null, false);
                      if (!inspection.getSelectedInspection()) {
                        inspection.setPickerMode('inspect');
                      } else if (pickerMode.startsWith('measure')) {
                        inspection.setPickerMode('idle');
                      }
                      void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition ${
                    uiState.activeTool === 'inspect' && inspectTab === 'edit'
                      ? tokens.pillActive
                      : tokens.iconBtn
                  }`}
                >
                  <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Style Editor</span>
                </button>

                <button
                  type="button"
                  data-testid="wis-theme-toggle"
                  aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                  title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                  onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
                  className={`rounded-md p-1 transition ${tokens.iconBtn}`}
                >
                  {isDark ? (
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="wis-settings-toggle"
                  aria-label="Toggle settings"
                  aria-pressed={settingsOpen}
                  title="Studio Settings"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className={`rounded-md p-1 transition ${
                    settingsOpen ? tokens.pillActive : tokens.iconBtn
                  }`}
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="wis-minimize-btn"
                  aria-label="Minimize toolbar"
                  title="Minimize toolbar"
                  onClick={() => void handleUpdateUi({ minimized: true })}
                  className={`rounded-md p-1 transition ${tokens.iconBtn}`}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="wis-close-btn"
                  aria-label="Close toolbar"
                  title="Close extension"
                  onClick={onRequestClose}
                  className={`rounded-md p-1 transition ${tokens.iconBtn}`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Main 14 Original Tools */}
            <div data-testid="wis-main-tools" className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {MAIN_TOOLS.map(renderToolButton)}
            </div>

            {/* Expandable 7 Additional Tools */}
            <div className="mt-2">
              <button
                type="button"
                data-testid="wis-more-toggle"
                aria-expanded={moreExpanded}
                onClick={() => void handleUpdateUi({ moreExpanded: !moreExpanded })}
                className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1 text-[10px] font-medium transition focus-visible:outline-2 focus-visible:outline-violet-400 ${
                  isDark
                    ? 'border-zinc-800/90 bg-zinc-900/60 text-zinc-400 hover:border-violet-500/40 hover:bg-zinc-800/80 hover:text-zinc-200'
                    : 'border-zinc-200 bg-zinc-100/80 text-zinc-600 hover:border-violet-400/60 hover:bg-zinc-200/70 hover:text-zinc-900'
                }`}
              >
                <span>More Tools (7)</span>
                {moreExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {moreExpanded && (
                <div
                  data-testid="wis-more-tools"
                  className="mt-1.5 grid grid-cols-4 gap-1.5 sm:grid-cols-7"
                >
                  {ADDITIONAL_TOOLS.map(renderToolButton)}
                </div>
              )}
            </div>

            {pickerMode !== 'idle' && (
              <div
                data-testid="wis-picker-status-pill"
                className={`mt-2 flex items-center justify-between rounded-md border px-2 py-1 text-[10px] ${tokens.badgeAccent}`}
              >
                <span>
                  {pickerMode === 'inspect'
                    ? 'Picking active · Click any webpage element (Esc to stop)'
                    : 'Measure active · Select reference & target element (Esc to stop)'}
                </span>
                <button
                  type="button"
                  onClick={() => inspection.setPickerMode('idle')}
                  className="underline hover:no-underline"
                >
                  Stop
                </button>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className={`mt-2 rounded border px-2 py-1 text-[10px] ${tokens.bannerError}`}
              >
                {errorBanner}
              </div>
            )}
          </div>
        )}
      </div>

      {captureRegionPending && (
        <CaptureRegionOverlay
          isDark={isDark}
          onSelectRegion={(rect) => {
            const opts = captureRegionPending;
            setCaptureRegionPending(null);
            void runCaptureWorkflow({
              mode: 'region',
              hideStudioUi: opts.hideStudioUi,
              fixedHeaderHandling: opts.fixedHeaderHandling,
              region: rect,
            });
          }}
          onCancel={() => setCaptureRegionPending(null)}
        />
      )}
    </div>
  );
}
