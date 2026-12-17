import type {
  A11yAuditOptions,
  A11yAuditProgress,
  A11yAuditReport,
  AiInterpretationRequest,
  AiInterpretationResult,
  AiRouterStatusResponse,
  AiRoutingPreferences,
  AiSlopAuditReport,
  AnimationScanOptions,
  AnimationScanResult,
  AssetLibraryStorageState,
  AssetScanProgress,
  AssetScanResult,
  CaptureArtifact,
  CaptureBackend,
  CaptureImageFormat,
  CaptureMode,
  CaptureOversizeHandling,
  CaptureProgress,
  CaptureRegionRect,
  CaptureStorageListResult,
  CaptureStorageQuotaInfo,
  CaptureVisibleTabPayload,
  CloneDiscoverRequest,
  CloneDiscoverResult,
  CloneJobSnapshot,
  CloneStartRequest,
  ColabConfigUpdateRequest,
  ColabRuntimeConfigStatus,
  ColabTestConnectionResult,
  ColorExtractionResult,
  CompanionCaptureRequest,
  CompanionCaptureResult,
  CompanionConfig,
  CompanionHealthInfo,
  DesignMdReferenceDoc,
  DesignSystemScanProgress,
  DesignSystemSnapshot,
  DetectedAnimationEntry,
  DimensionNormalizationStrategy,
  DomTreeSnapshot,
  EditHistoryStatus,
  EffectRecreationBrief,
  ElementDimensions,
  GeminiConfigUpdateRequest,
  GeminiRuntimeConfigStatus,
  GeminiTestConnectionResult,
  ElementInspection,
  ExtractedAsset,
  FixedHeaderHandling,
  LayoutScanResult,
  MeasurementSnapshot,
  ResponsiveAuditResult,
  ResponsivePreset,
  StoredAssetRecord,
  StoredCaptureRecord,
  StoredCaptureSummary,
  StoredComparisonRecord,
  StudioSettings,
  StudioStateSnapshot,
  SwapFontDetectionResult,
  TechStackAuditReport,
  ThreeDRuntimeProbeResult,
  ToolDefinition,
  ToolId,
  ToolbarPosition,
  ToolbarUiState,
  TypographyExtractionResult,
  VisualComparisonResult,
  VisualDiffImageRef,
  WebsiteIntelligencePackage,
  WebsiteIntelligenceScreenshotRef,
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
  GripHorizontal,
  LayoutGrid,
  Maximize2,
  Minus,
  Moon,
  Paintbrush,
  Search,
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
  createThumbnailFromDataUrl,
  estimateDataUrlByteSize,
} from '../../capture-engine/image-codec.js';
import { buildCaptureLabel } from '../../capture-engine/capture-coordinator.js';
import { runResponsiveLayoutAudit } from '../../responsive-engine/index.js';
import {
  compareVisualImages,
  readLocalImageFileAsRef,
} from '../../visual-comparison-engine/index.js';
import { useDrag } from '../hooks/useDrag.js';
import { getStudioTokens } from '../styles/tokens.js';
import { copyText } from '../utils/clipboard.js';
import { CaptureRegionOverlay } from './CaptureRegionOverlay.js';
import { CommandPalette, type PaletteQuickActionId } from './CommandPalette.js';
import { PlannedToolCard } from './PlannedToolCard.js';
import { SettingsView, type SettingsTabId } from './SettingsView.js';
import { ToastStack, type ToastKind, type ToastNotice } from './ToastStack.js';
import { ToolIcon } from './ToolIcon.js';
import { ToolWorkspace, type ToolbarAnchorRect } from './ToolWorkspace.js';
import { AssetLibraryPanel } from './panels/AssetLibraryPanel.js';
import { CapturePanel } from './panels/CapturePanel.js';
import { A11yPanel } from './panels/A11yPanel.js';
import { AiSlopPanel } from './panels/AiSlopPanel.js';
import { AnimationPanel } from './panels/AnimationPanel.js';
import { ArrangePanel } from './panels/ArrangePanel.js';
import { ClonePagePanel } from './panels/ClonePagePanel.js';
import { ColorsPanel } from './panels/ColorsPanel.js';
import { DesignMdPanel } from './panels/DesignMdPanel.js';
import { DesignSystemPanel } from './panels/DesignSystemPanel.js';
import { DomLayersPanel } from './panels/DomLayersPanel.js';
import { EditTextPanel } from './panels/EditTextPanel.js';
import { FlexGridPanel } from './panels/FlexGridPanel.js';
import { InspectPanel, type InspectTab } from './panels/InspectPanel.js';
import { MeasurePanel } from './panels/MeasurePanel.js';
import { ResponsivePanel } from './panels/ResponsivePanel.js';
import { SwapFontPanel } from './panels/SwapFontPanel.js';
import { TechStackPanel } from './panels/TechStackPanel.js';
import { TypographyPanel } from './panels/TypographyPanel.js';
import { VisualDiffPanel } from './panels/VisualDiffPanel.js';

export interface ToolbarBridge {
  updateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings>;
  resetSettings(): Promise<StudioSettings>;
  updateUiState(patch: Partial<ToolbarUiState>): Promise<ToolbarUiState>;
  detect3DRuntime?: () => Promise<ThreeDRuntimeProbeResult | null>;
  loadA11yEngine?: () => Promise<{ readonly loaded: boolean; readonly note?: string }>;
  captureVisibleTab?: (payload?: CaptureVisibleTabPayload) => Promise<string>;
  getWindowBounds?: () => Promise<WindowBoundsInfo>;
  openResponsiveFullTab?: (payload: {
    readonly url: string;
    readonly title: string;
    readonly html: string;
  }) => Promise<void>;
  setWindowBounds?: (
    width: number,
    height: number,
    options?: { readonly left?: number; readonly top?: number },
  ) => Promise<WindowBoundsInfo>;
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
  checkCompanionPermission?: () => Promise<{ readonly granted: boolean }>;
  requestCompanionPermission?: () => Promise<{ readonly granted: boolean }>;
  getCompanionConfig?: () => Promise<CompanionConfig>;
  setCompanionConfig?: (patch: Partial<CompanionConfig>) => Promise<CompanionConfig>;
  checkCompanionHealth?: () => Promise<CompanionHealthInfo>;
  discoverClonePages?: (request: CloneDiscoverRequest) => Promise<CloneDiscoverResult>;
  startCloneJob?: (request: CloneStartRequest) => Promise<CloneJobSnapshot>;
  getCloneJobStatus?: (jobId: string) => Promise<CloneJobSnapshot>;
  cancelCloneJob?: (jobId: string) => Promise<CloneJobSnapshot>;
  cancelCloneJobPage?: (jobId: string) => Promise<CloneJobSnapshot>;
  retryCloneJobFailed?: (jobId: string) => Promise<CloneJobSnapshot>;
  downloadCloneJobZipBase64?: (
    jobId: string,
  ) => Promise<{ readonly filename: string; readonly base64: string }>;
  captureWithCompanion?: (request: CompanionCaptureRequest) => Promise<CompanionCaptureResult>;
  listAssetLibrary?: () => Promise<AssetLibraryStorageState>;
  createAssetCollection?: (name: string) => Promise<AssetLibraryStorageState>;
  renameAssetCollection?: (id: string, name: string) => Promise<AssetLibraryStorageState>;
  deleteAssetCollection?: (id: string) => Promise<AssetLibraryStorageState>;
  addAssetsToCollection?: (
    collectionId: string,
    records: readonly StoredAssetRecord[],
  ) => Promise<AssetLibraryStorageState>;
  removeAssetFromCollection?: (
    collectionId: string,
    assetId: string,
  ) => Promise<AssetLibraryStorageState>;
  deleteStoredAssetRecord?: (assetId: string) => Promise<AssetLibraryStorageState>;
  clearAssetPreviewCache?: () => Promise<AssetLibraryStorageState>;
  publishIntelligenceSnapshot?: (
    snapshot: WebsiteIntelligencePackage,
  ) => Promise<{ readonly ok: boolean; readonly id: string; readonly snapshotDir: string }>;
  getAiRouterStatus?: () => Promise<AiRouterStatusResponse>;
  setAiRouterPrefs?: (patch: Partial<AiRoutingPreferences>) => Promise<AiRoutingPreferences>;
  interpretWithAi?: (request: AiInterpretationRequest) => Promise<AiInterpretationResult>;
  setColabConfig?: (patch: ColabConfigUpdateRequest) => Promise<ColabRuntimeConfigStatus>;
  testColabConnection?: () => Promise<ColabTestConnectionResult>;
  clearColabConfig?: () => Promise<ColabRuntimeConfigStatus>;
  setGeminiConfig?: (patch: GeminiConfigUpdateRequest) => Promise<GeminiRuntimeConfigStatus>;
  testGeminiConnection?: () => Promise<GeminiTestConnectionResult>;
  clearGeminiConfig?: () => Promise<GeminiRuntimeConfigStatus>;
  getDesignMdReference?: (id: string, allowNetworkFetch?: boolean) => Promise<DesignMdReferenceDoc>;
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
    case 'clone-page':
      return { width: 1020, height: 640 };
    case 'responsive':
      return { width: 1240, height: 760 };
    case 'asset-library':
      return { width: 1040, height: 650 };
    case 'a11y':
    case 'animations':
      return { width: 960, height: 620 };
    case 'capture':
    case 'visual-diff':
      return { width: 820, height: 500 };
    case 'assets':
    case 'design-system':
    case 'design-md':
      return { width: 880, height: 600 };
    case 'inspect':
    case 'colors':
    case 'fonts':
    case 'dom-layers':
    case 'flex-grid':
    case 'edit-text':
      return { width: 420, height: 560 };
    case 'measure':
      return { width: 400, height: 420 };
    case 'arrange':
    case 'swap-font':
    case 'ai-slop':
    case 'tech-stack':
      return { width: 460, height: 560 };
    case 'settings':
      return { width: 720, height: 540 };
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
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('general');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [toasts, setToasts] = useState<readonly ToastNotice[]>([]);
  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef<number[]>([]);
  const [aiStatus, setAiStatus] = useState<AiRouterStatusResponse | null>(null);
  const [aiStatusError, setAiStatusError] = useState<string | null>(null);
  const [latestAiInterpretation, setLatestAiInterpretation] =
    useState<AiInterpretationResult | null>(null);
  const [isRunningIntelligence, setIsRunningIntelligence] = useState(false);
  const [effectBriefs, setEffectBriefs] = useState<readonly EffectRecreationBrief[]>([]);
  const [swapFontData, setSwapFontData] = useState<SwapFontDetectionResult | null>(null);
  const [aiSlopReport, setAiSlopReport] = useState<AiSlopAuditReport | null>(null);
  const [aiSlopDismissedIds, setAiSlopDismissedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [aiSlopCritique, setAiSlopCritique] = useState<AiInterpretationResult | null>(null);
  const [techStackReport, setTechStackReport] = useState<TechStackAuditReport | null>(null);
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
    readonly format?: CaptureImageFormat;
    readonly quality?: number;
    readonly oversizeHandling?: CaptureOversizeHandling;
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

  // Phase 7 reactive website cloning state
  const [companionConfig, setCompanionConfig] = useState<CompanionConfig>({
    port: settings.companionPort,
    token: '',
    outputDir: '',
    allowPrivateNetworks: false,
  });
  const [companionHealth, setCompanionHealth] = useState<CompanionHealthInfo | null>(null);
  const [companionPermissionGranted, setCompanionPermissionGranted] = useState(false);
  const [isCheckingCompanion, setIsCheckingCompanion] = useState(false);
  const [cloneDiscovery, setCloneDiscovery] = useState<CloneDiscoverResult | null>(null);
  const [isDiscoveringClone, setIsDiscoveringClone] = useState(false);
  const [activeCloneJob, setActiveCloneJob] = useState<CloneJobSnapshot | null>(null);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const clonePollTimerRef = useRef<number | null>(null);

  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const childEscapeHandlerRef = useRef<(() => boolean) | null>(null);
  const windowModifiedByRespRef = useRef(false);
  const originalWindowBoundsRef = useRef<WindowBoundsInfo | null>(null);

  // Phase 8 accessibility audit state
  const [a11yReport, setA11yReport] = useState<A11yAuditReport | null>(null);
  const [a11yProgress, setA11yProgress] = useState<A11yAuditProgress | null>(null);
  const [a11yOptions, setA11yOptions] = useState<A11yAuditOptions>({
    includeBestPractices: true,
    includePassed: true,
    includeAaaContrast: false,
  });
  const [isAuditingA11y, setIsAuditingA11y] = useState(false);
  const [a11yError, setA11yError] = useState<string | null>(null);
  const [a11yReviewedIds, setA11yReviewedIds] = useState<ReadonlySet<string>>(() => new Set());
  const a11yAbortRef = useRef<AbortController | null>(null);

  // Phase 9 animation inspector state
  const [animResult, setAnimResult] = useState<AnimationScanResult | null>(null);
  const [animOptions, setAnimOptions] = useState<AnimationScanOptions>({
    includeConfiguredTransitions: true,
    includeDocumentRootAnimations: true,
  });
  const [selectedAnimId, setSelectedAnimId] = useState<string | null>(null);

  // Phase 10 asset library collections state
  const [assetCollectionsState, setAssetCollectionsState] =
    useState<AssetLibraryStorageState | null>(null);
  const [directPanelExpanded, setDirectPanelExpanded] = useState(false);

  const isDark = settings.theme === 'dark';
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const moreExpanded = uiState.moreExpanded ?? settings.defaultExpandedMore;

  const registerEscapeHandler = useCallback((handler: (() => boolean) | null) => {
    childEscapeHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    return () => {
      inspection.clearAnimationSession();
    };
  }, [inspection]);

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

  const arrangeSnapshot = useMemo(() => {
    void editVersion;
    return selectedInspection ? inspection.inspectArrange(selectedInspection.nodeId) : null;
  }, [editVersion, inspection, selectedInspection]);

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
        if (patch.companionPort !== undefined) {
          setCompanionConfig((prev) => ({ ...prev, port: next.companionPort }));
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
      setCompanionConfig((prev) => ({ ...prev, port: next.companionPort }));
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

  const refreshAssetCollections = useCallback(async () => {
    if (!bridge.listAssetLibrary) return;
    try {
      const state = await bridge.listAssetLibrary();
      setAssetCollectionsState(state);
    } catch {
      // Storage unavailable cleanly ignored until write
    }
  }, [bridge]);

  const toStoredAssetRecord = useCallback(
    (asset: ExtractedAsset, cachePreview: boolean): StoredAssetRecord => {
      const now = new Date().toISOString();
      if (cachePreview && asset.originRelation === 'inline' && asset.metadata.inlineMarkup) {
        const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.metadata.inlineMarkup)}`;
        if (uri.length <= 512 * 1024) {
          return {
            id: asset.id,
            asset,
            storageOriginType: 'cached-preview',
            savedAt: now,
            byteSize: uri.length,
            hasOfflineBytes: true,
            cachedDataUrl: uri,
          };
        }
      }
      if (
        cachePreview &&
        asset.originRelation === 'data' &&
        asset.resolvedUrl.length <= 512 * 1024
      ) {
        return {
          id: asset.id,
          asset,
          storageOriginType: 'cached-preview',
          savedAt: now,
          byteSize: asset.resolvedUrl.length,
          hasOfflineBytes: true,
          cachedDataUrl: asset.resolvedUrl,
        };
      }
      return {
        id: asset.id,
        asset,
        storageOriginType: 'url-reference',
        savedAt: now,
        byteSize: asset.byteSize ?? 0,
        hasOfflineBytes: false,
      };
    },
    [],
  );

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
      readonly format?: CaptureImageFormat;
      readonly quality?: number;
      readonly oversizeHandling?: CaptureOversizeHandling;
      readonly backend?: CaptureBackend;
      readonly companionDeviceScaleFactor?: number;
      readonly companionViewportWidth?: number;
      readonly companionViewportHeight?: number;
      readonly region?: CaptureRegionRect;
      readonly label?: string;
      readonly autoSave?: boolean;
    }): Promise<{
      readonly artifact: CaptureArtifact;
      readonly thumbnailDataUrl: string;
    } | null> => {
      if (options.backend === 'companion-playwright') {
        if (!bridge.captureWithCompanion) {
          setCaptureError('Companion capture bridge is unavailable.');
          return null;
        }
        captureAbortRef.current?.abort();
        const controller = new AbortController();
        captureAbortRef.current = controller;
        setIsCapturing(true);
        setCaptureError(null);
        setCaptureProgress({
          stage: 'capturing-slices',
          currentSlice: 1,
          totalSlices: 1,
          message: 'Capturing high-resolution frame via Playwright Companion…',
        });
        try {
          const vp = inspection.getViewportDimensions();
          const res = await bridge.captureWithCompanion({
            url: inspection.getCurrentPageUrl(),
            mode: options.mode === 'full-page' ? 'full-page' : 'visible',
            viewportWidth: options.companionViewportWidth ?? vp.width,
            viewportHeight: options.companionViewportHeight ?? vp.height,
            deviceScaleFactor: options.companionDeviceScaleFactor ?? 2,
            format: options.format ?? 'png',
            ...(typeof options.quality === 'number'
              ? { quality: Math.round(options.quality * 100) }
              : {}),
            allowPrivateNetworks: companionConfig.allowPrivateNetworks,
          });
          if (captureAbortRef.current !== controller) return null;
          const thumbnailDataUrl = await createThumbnailFromDataUrl(res.dataUrl);
          if (captureAbortRef.current !== controller) return null;
          const id =
            typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `cap-${Date.now().toString(36)}`;
          const artifact: CaptureArtifact = {
            id,
            label:
              options.label?.trim() ||
              `${buildCaptureLabel(res.mode, res.title)} (${res.deviceScaleFactor}x Companion)`,
            mode: res.mode,
            url: res.url,
            title: res.title,
            width: res.width,
            height: res.height,
            viewportWidth: res.viewportWidth,
            viewportHeight: res.viewportHeight,
            devicePixelRatio: res.deviceScaleFactor,
            byteSize: res.byteSize,
            createdAt: new Date().toISOString(),
            sliceCount: 1,
            downscaled: res.downscaled,
            fixedElementsHidden: 0,
            scrollContainerSelector: null,
            limitations: res.limitations,
            mimeType: res.mimeType,
            backend: 'companion-playwright',
            isComplete: res.isComplete,
            exceededSafeLimits: !res.isComplete,
            intendedWidth: res.width,
            intendedHeight: res.height,
            captureDurationMs: res.captureDurationMs,
            memoryEstimateBytes: res.width * res.height * 4,
            dataUrl: res.dataUrl,
          };
          const out = { artifact, thumbnailDataUrl };
          setActiveCapture(out);
          setCaptureProgress({
            stage: 'complete',
            currentSlice: 1,
            totalSlices: 1,
            message: 'Companion capture complete.',
          });
          return out;
        } catch (err) {
          if (captureAbortRef.current === controller) {
            setCaptureError(err instanceof Error ? err.message : 'Companion capture failed');
          }
          return null;
        } finally {
          if (captureAbortRef.current === controller) {
            captureAbortRef.current = null;
            setIsCapturing(false);
          }
        }
      }

      if (!bridge.captureVisibleTab) {
        setCaptureError('Chrome visible-tab capture bridge is unavailable.');
        return null;
      }
      if (options.mode === 'region' && !options.region) {
        setCaptureRegionPending({
          hideStudioUi: options.hideStudioUi,
          fixedHeaderHandling: options.fixedHeaderHandling,
          ...(options.format ? { format: options.format } : {}),
          ...(options.quality !== undefined ? { quality: options.quality } : {}),
          ...(options.oversizeHandling ? { oversizeHandling: options.oversizeHandling } : {}),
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
    [
      bridge,
      companionConfig.allowPrivateNetworks,
      inspection,
      onSetHostVisibility,
      refreshCaptureLibrary,
    ],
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
        setOriginalWindowBounds((prev) => {
          const resolved = prev ?? bounds;
          originalWindowBoundsRef.current = resolved;
          return resolved;
        });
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

  const stopClonePolling = useCallback(() => {
    if (clonePollTimerRef.current !== null) {
      window.clearInterval(clonePollTimerRef.current);
      clonePollTimerRef.current = null;
    }
  }, []);

  const scheduleClonePoll = useCallback(
    (jobId: string) => {
      stopClonePolling();
      if (!bridge.getCloneJobStatus) return;
      clonePollTimerRef.current = window.setInterval(() => {
        void bridge.getCloneJobStatus!(jobId)
          .then((snap) => {
            setActiveCloneJob(snap);
            if (
              snap.status === 'completed' ||
              snap.status === 'failed' ||
              snap.status === 'cancelled'
            ) {
              stopClonePolling();
            }
          })
          .catch((err) => {
            setCloneError(
              err instanceof Error ? err.message : 'Lost connection while polling clone status',
            );
            stopClonePolling();
          });
      }, 650);
    },
    [bridge, stopClonePolling],
  );

  const checkCompanionHealth = useCallback(async () => {
    if (!bridge.checkCompanionHealth) return;
    setIsCheckingCompanion(true);
    try {
      if (bridge.checkCompanionPermission) {
        const perm = await bridge.checkCompanionPermission();
        setCompanionPermissionGranted(perm.granted);
      }
      const health = await bridge.checkCompanionHealth();
      setCompanionHealth(health);
      setCloneError(null);
    } catch {
      setCompanionHealth(null);
    } finally {
      setIsCheckingCompanion(false);
    }
  }, [bridge]);

  const loadCloneWorkspace = useCallback(async () => {
    if (bridge.getCompanionConfig) {
      try {
        const cfg = await bridge.getCompanionConfig();
        setCompanionConfig(cfg);
      } catch {
        // use defaults
      }
    }
    await checkCompanionHealth();
  }, [bridge, checkCompanionHealth]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((kind: ToastKind, message: string) => {
    const id = `toast-${++toastSeqRef.current}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    const timer = window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
      toastTimersRef.current = toastTimersRef.current.filter((t) => t !== timer);
    }, 4200);
    toastTimersRef.current.push(timer);
  }, []);

  const refreshAiStatus = useCallback(async () => {
    if (!bridge.getAiRouterStatus) return;
    try {
      const status = await bridge.getAiRouterStatus();
      setAiStatus(status);
      setAiStatusError(null);
    } catch (err) {
      setAiStatusError(
        err instanceof Error ? err.message : 'Unable to reach Local Companion on 127.0.0.1:47832.',
      );
    }
  }, [bridge]);

  const collectCurrentIntelligencePackage =
    useCallback(async (): Promise<WebsiteIntelligencePackage> => {
      const ds = designSystemData ?? (await inspection.scanDesignSystem().catch(() => null));
      if (ds && !designSystemData) {
        setDesignSystemData(ds);
      }
      const motion = animResult ?? inspection.scanAnimations(animOptions);
      if (!animResult) {
        setAnimResult(motion);
      }
      const screenshots: WebsiteIntelligenceScreenshotRef[] = activeCapture
        ? [
            {
              id: activeCapture.artifact.id,
              label: activeCapture.artifact.label,
              width: activeCapture.artifact.width,
              height: activeCapture.artifact.height,
              devicePixelRatio: activeCapture.artifact.devicePixelRatio,
              capturedAt: activeCapture.artifact.createdAt,
              mimeType: activeCapture.artifact.mimeType,
              relativePath: `screenshots/${activeCapture.artifact.id}.${activeCapture.artifact.mimeType === 'image/jpeg' ? 'jpg' : 'png'}`,
              dataUrl: activeCapture.artifact.dataUrl,
            },
          ]
        : [];
      return inspection.buildWebsiteIntelligence({
        designSystem: ds,
        motion,
        assets: assetsData,
        responsive: respAudit,
        accessibility: a11yReport,
        selectedElement: selectedInspection,
        screenshots,
        effectBriefs,
        aiInterpretation: latestAiInterpretation,
        techStackReport: techStackReport ?? inspection.scanTechStack(),
        aiSlopReport,
      });
    }, [
      a11yReport,
      activeCapture,
      aiSlopReport,
      animOptions,
      animResult,
      assetsData,
      designSystemData,
      effectBriefs,
      inspection,
      latestAiInterpretation,
      respAudit,
      selectedInspection,
      techStackReport,
    ]);

  const handlePublishIntelligence = useCallback(async () => {
    setIsRunningIntelligence(true);
    try {
      const pkg = await collectCurrentIntelligencePackage();
      if (!bridge.publishIntelligenceSnapshot) {
        pushToast(
          'warning',
          'Companion MCP bridge unavailable in this context. Export Website Intelligence ZIP instead.',
        );
        return;
      }
      const res = await bridge.publishIntelligenceSnapshot(pkg);
      await refreshAiStatus();
      pushToast('success', `Published snapshot ${res.id} to local Antigravity MCP.`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Failed to publish Website Intelligence snapshot.',
      );
    } finally {
      setIsRunningIntelligence(false);
    }
  }, [bridge, collectCurrentIntelligencePackage, pushToast, refreshAiStatus]);

  const handleExportIntelligenceZip = useCallback(async () => {
    setIsRunningIntelligence(true);
    try {
      const pkg = await collectCurrentIntelligencePackage();
      const ok = inspection.exportWebsiteIntelligenceZip(pkg);
      pushToast(
        ok ? 'success' : 'error',
        ok
          ? 'Downloaded website-intelligence.zip package.'
          : 'Unable to export website-intelligence.zip.',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Failed to export website-intelligence.zip.',
      );
    } finally {
      setIsRunningIntelligence(false);
    }
  }, [collectCurrentIntelligencePackage, inspection, pushToast]);

  const handleGenerateEffectBrief = useCallback(
    async (targetInspection?: ElementInspection | null, _entry?: DetectedAnimationEntry) => {
      if (!targetInspection) {
        pushToast(
          'info',
          'Select an inspected element or animation first to build an effect brief.',
        );
        return;
      }
      try {
        const motion = animResult ?? inspection.scanAnimations(animOptions);
        if (!animResult) {
          setAnimResult(motion);
        }
        const brief = inspection.createEffectRecreationBrief({
          inspection: targetInspection,
          motion,
        });
        setEffectBriefs((prev) => [brief, ...prev.slice(0, 9)]);
        const copied = await copyText(
          brief.antigravityPrompt,
          studioRootRef.current?.getRootNode(),
        );
        pushToast(
          'success',
          copied
            ? `Copied Recreate Effect prompt for ${brief.selector}`
            : `Generated Recreate Effect brief for ${brief.selector}`,
        );
      } catch (err) {
        pushToast(
          'error',
          err instanceof Error ? err.message : 'Failed to generate Recreate Effect brief.',
        );
      }
    },
    [animOptions, animResult, inspection, pushToast],
  );

  const handleRunAiWebsiteAnalysis = useCallback(async () => {
    setIsRunningIntelligence(true);
    try {
      const pkg = await collectCurrentIntelligencePackage();
      if (!bridge.interpretWithAi) {
        pushToast(
          'warning',
          'AI router bridge unavailable. Deterministic summary generated inside Intelligence ZIP.',
        );
        return;
      }
      const evidenceLines = [
        `URL: ${pkg.pageUrl}`,
        `Viewport: ${pkg.viewport.width}x${pkg.viewport.height} @ ${pkg.viewport.devicePixelRatio}x`,
        `Colors: ${pkg.designSystem?.colors.tokens.length ?? 0}, Typography tokens: ${pkg.designSystem?.typography.hierarchy.length ?? 0}`,
        `Animations/Transitions: ${pkg.motion?.summary.totalDetected ?? 0}, Interactions: ${pkg.interactions.length}`,
        `Technologies: ${pkg.technologies.map((t) => t.name).join(', ') || 'None detected'}`,
      ];
      const allowScreenshot = Boolean(aiStatus?.preferences.allowScreenshotTransmission);
      const hasScreenshot = Boolean(activeCapture?.artifact.dataUrl);
      const sendScreenshot = hasScreenshot && allowScreenshot;
      const task = sendScreenshot ? 'vision' : 'reasoning';

      // Ensure latest deterministic snapshot is published before AI enrichment when companion is connected
      if (bridge.publishIntelligenceSnapshot) {
        await bridge.publishIntelligenceSnapshot(pkg).catch(() => undefined);
      }

      const result = await bridge.interpretWithAi({
        task,
        pageUrl: pkg.pageUrl,
        prompt: pkg.recreationPrompt.slice(0, 3500),
        evidenceSummary: evidenceLines.join('\n'),
        ...(sendScreenshot && activeCapture?.artifact.dataUrl
          ? { screenshotDataUrl: activeCapture.artifact.dataUrl }
          : {}),
      });
      setLatestAiInterpretation(result);
      await refreshAiStatus();
      pushToast(
        result.ok ? 'success' : 'warning',
        result.ok
          ? `AI analysis complete via ${result.provider} (${result.model}).`
          : (result.warning ?? 'AI analysis returned fallback notes.'),
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setIsRunningIntelligence(false);
    }
  }, [
    activeCapture,
    aiStatus,
    bridge,
    collectCurrentIntelligencePackage,
    pushToast,
    refreshAiStatus,
  ]);

  useEffect(() => {
    if (!settingsOpen) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      await Promise.allSettled([
        refreshAiStatus(),
        refreshCaptureLibrary(),
        refreshAssetCollections(),
      ]);
    });
    return () => {
      active = false;
    };
  }, [settingsOpen, refreshAiStatus, refreshCaptureLibrary, refreshAssetCollections]);

  useEffect(() => {
    return () => {
      assetScanControllerRef.current?.abort();
      designSystemControllerRef.current?.abort();
      captureAbortRef.current?.abort();
      a11yAbortRef.current?.abort();
      toastTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      toastTimersRef.current = [];
      stopClonePolling();
      onSetHostVisibility?.(true);
      const restoreTarget = originalWindowBoundsRef.current;
      if (windowModifiedByRespRef.current && restoreTarget && bridge.setWindowBounds) {
        windowModifiedByRespRef.current = false;
        void bridge
          .setWindowBounds(restoreTarget.width, restoreTarget.height, {
            ...(restoreTarget.left !== undefined ? { left: restoreTarget.left } : {}),
            ...(restoreTarget.top !== undefined ? { top: restoreTarget.top } : {}),
          })
          .catch(() => {});
      }
    };
  }, [bridge, onSetHostVisibility, stopClonePolling]);

  const activateToolWorkflow = useCallback(
    (toolId: ToolId | null) => {
      if (toolId !== 'assets' && toolId !== 'asset-library') {
        cancelAssetScan();
      }
      if (toolId !== 'design-system' && toolId !== 'design-md') {
        cancelDesignSystemScan();
      }
      if (toolId !== 'capture') {
        cancelCapture();
      }
      if (toolId !== 'a11y') {
        a11yAbortRef.current?.abort();
        a11yAbortRef.current = null;
        setIsAuditingA11y(false);
        inspection.hoverNode(null);
      }
      if (toolId !== 'animations') {
        inspection.clearAnimationSession();
        inspection.hoverNode(null);
      }
      if (toolId !== 'arrange') {
        inspection.clearArrangePreview();
      }
      if (toolId !== 'swap-font') {
        inspection.clearSwapFontPreview();
      }
      if (
        toolId !== 'responsive' &&
        windowModifiedByRespRef.current &&
        originalWindowBounds &&
        bridge.setWindowBounds
      ) {
        windowModifiedByRespRef.current = false;
        void bridge
          .setWindowBounds(originalWindowBounds.width, originalWindowBounds.height, {
            ...(originalWindowBounds.left !== undefined ? { left: originalWindowBounds.left } : {}),
            ...(originalWindowBounds.top !== undefined ? { top: originalWindowBounds.top } : {}),
          })
          .then((restored) => setCurrentWindowBounds(restored))
          .catch(() => {});
      }
      if (
        !toolId ||
        toolId === 'capture' ||
        toolId === 'responsive' ||
        toolId === 'clone-page' ||
        toolId === 'assets' ||
        toolId === 'asset-library' ||
        toolId === 'visual-diff' ||
        toolId === 'design-md' ||
        toolId === 'design-system' ||
        toolId === 'tech-stack'
      ) {
        inspection.hoverNode(null);
        inspection.clearSelection();
        setSelectedInspection(null);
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

      if (toolId !== 'responsive') {
        setSimulationHtml('');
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
          void refreshAssetCollections();
          void runAssetScan();
          break;
        case 'asset-library':
          inspection.setPickerMode('idle');
          void refreshAssetCollections();
          if (!assetsData) {
            void runAssetScan();
          }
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
          if (bridge.checkCompanionPermission && bridge.checkCompanionHealth) {
            void bridge
              .checkCompanionPermission()
              .then((perm) => {
                setCompanionPermissionGranted(perm.granted);
                if (perm.granted) {
                  return bridge.checkCompanionHealth!().then(setCompanionHealth);
                }
                return undefined;
              })
              .catch(() => undefined);
          }
          break;
        case 'responsive':
          inspection.setPickerMode('idle');
          void loadResponsiveWorkspace();
          break;
        case 'visual-diff':
          inspection.setPickerMode('idle');
          void refreshCaptureLibrary();
          break;
        case 'clone-page':
          inspection.setPickerMode('idle');
          void loadCloneWorkspace();
          break;
        case 'a11y':
        case 'animations':
          inspection.setPickerMode('idle');
          break;
        case 'arrange':
          inspection.setPickerMode(inspection.getSelectedInspection() ? 'idle' : 'inspect');
          setSelectedInspection(inspection.getSelectedInspection());
          break;
        case 'swap-font':
          inspection.setPickerMode('idle');
          setSwapFontData(
            inspection.detectSwapFonts(inspection.getSelectedInspection()?.nodeId ?? null),
          );
          break;
        case 'ai-slop':
          inspection.setPickerMode('idle');
          setAiSlopReport(inspection.scanAiSlop());
          break;
        case 'tech-stack':
          inspection.setPickerMode('idle');
          setTechStackReport(inspection.scanTechStack());
          break;
      }
    },
    [
      assetsData,
      bridge,
      cancelAssetScan,
      cancelCapture,
      cancelDesignSystemScan,
      inspection,
      loadCloneWorkspace,
      loadResponsiveWorkspace,
      originalWindowBounds,
      refreshAssetCollections,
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
    } else if (
      initialSnapshot.uiState.activeTool === 'assets' ||
      initialSnapshot.uiState.activeTool === 'asset-library'
    ) {
      let active = true;
      const controller = new AbortController();
      assetScanControllerRef.current = controller;
      if (bridge.listAssetLibrary) {
        void bridge
          .listAssetLibrary()
          .then((state) => {
            if (active) setAssetCollectionsState(state);
          })
          .catch(() => {});
      }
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
    } else if (initialSnapshot.uiState.activeTool === 'clone-page') {
      let active = true;
      void Promise.resolve().then(async () => {
        if (!active) return;
        if (bridge.getCompanionConfig) {
          try {
            const cfg = await bridge.getCompanionConfig();
            if (active) setCompanionConfig(cfg);
          } catch {
            // ignore
          }
        }
        if (bridge.checkCompanionHealth) {
          try {
            const health = await bridge.checkCompanionHealth();
            if (active) setCompanionHealth(health);
          } catch {
            if (active) setCompanionHealth(null);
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

  const handoffToInspect = useCallback(
    (nodeId: string, tab: InspectTab = 'overview') => {
      setSettingsOpen(false);
      activateToolWorkflow('inspect');
      setInspectTab(tab);
      setSelectedInspection(inspection.inspectNode(nodeId));
      inspection.setPickerMode('inspect');
      void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
    },
    [activateToolWorkflow, handleUpdateUi, inspection],
  );

  const isEditableElement = (node: EventTarget | null): boolean => {
    if (!(node instanceof HTMLElement)) return false;
    const tag = node.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || node.isContentEditable;
  };

  // Global Alt+Shift+<Key> & host-safe Escape fallback (works even with closed Shadow DOM)
  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (event.key.toLowerCase() === 'k') {
          const topTarget = event.composedPath()[0] ?? event.target;
          const isClosedHost =
            topTarget instanceof Element &&
            topTarget.tagName.toLowerCase() === 'web-inspector-studio-host';
          if (isClosedHost || !isEditableElement(topTarget)) {
            event.preventDefault();
            event.stopPropagation();
            setCommandPaletteOpen((prev) => !prev);
            return;
          }
        }
      }

      if (event.key === 'Escape') {
        const topTarget = event.composedPath()[0] ?? event.target;
        const isClosedHost =
          topTarget instanceof Element &&
          topTarget.tagName.toLowerCase() === 'web-inspector-studio-host';
        if (commandPaletteOpen) {
          event.stopPropagation();
          event.preventDefault();
          setCommandPaletteOpen(false);
          return;
        }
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
    commandPaletteOpen,
    handleSelectTool,
    handleUpdateUi,
    inspection,
    settingsOpen,
    uiState.activeTool,
  ]);

  // Scoped single-key shortcuts inside Shadow DOM (works reliably in both open & closed mode)
  const handleStudioKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        event.stopPropagation();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (event.key === 'Escape') {
        if (commandPaletteOpen) {
          event.stopPropagation();
          event.preventDefault();
          setCommandPaletteOpen(false);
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
      commandPaletteOpen,
      handleSelectTool,
      handleUpdateUi,
      inspection,
      settingsOpen,
      uiState.activeTool,
    ],
  );

  const hiddenToolSet = useMemo(
    () => new Set<ToolId>(settings.hiddenTools ?? []),
    [settings.hiddenTools],
  );
  const visibleMainTools = useMemo(
    () =>
      hiddenToolSet.size === 0 ? MAIN_TOOLS : MAIN_TOOLS.filter((t) => !hiddenToolSet.has(t.id)),
    [hiddenToolSet],
  );
  const visibleAdditionalTools = useMemo(
    () =>
      hiddenToolSet.size === 0
        ? ADDITIONAL_TOOLS
        : ADDITIONAL_TOOLS.filter((t) => !hiddenToolSet.has(t.id)),
    [hiddenToolSet],
  );

  const handlePaletteAction = useCallback(
    (action: PaletteQuickActionId) => {
      setCommandPaletteOpen(false);
      switch (action) {
        case 'toggle-theme':
          void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' });
          break;
        case 'open-settings':
          setSettingsTab('general');
          setSettingsOpen(true);
          break;
        case 'open-ai-mcp':
          setSettingsTab('ai-mcp');
          setSettingsOpen(true);
          break;
        case 'publish-intelligence':
          void handlePublishIntelligence();
          break;
        case 'export-intelligence-zip':
          void handleExportIntelligenceZip();
          break;
        case 'recreate-effect':
          void handleGenerateEffectBrief(selectedInspection);
          break;
        case 'reset-position': {
          const pos = resetPosition();
          void handleUpdateUi({
            position: pos,
            workspacePosition: null,
            workspaceSize: null,
            workspaceMaximized: false,
            workspaceMinimized: false,
          });
          pushToast('info', 'Reset toolbar & workspace layout.');
          break;
        }
      }
    },
    [
      handleExportIntelligenceZip,
      handleGenerateEffectBrief,
      handlePublishIntelligence,
      handleUpdateSettings,
      handleUpdateUi,
      isDark,
      pushToast,
      resetPosition,
      selectedInspection,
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

  // Direct on-page inline text editing when Edit Text tool is active
  useEffect(() => {
    if (uiState.activeTool !== 'edit-text' || settingsOpen) return undefined;

    let activeEditableEl: HTMLElement | null = null;
    let cleanupActiveEdit: (() => void) | null = null;

    const isHostUiTarget = (node: EventTarget | null): boolean => {
      if (!(node instanceof Element)) return false;
      return Boolean(node.closest('#wis-shadow-host') || node.closest('[data-wis-ui="true"]'));
    };

    const handleDirectTextClick = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || isHostUiTarget(target)) return;
      if (target === activeEditableEl || activeEditableEl?.contains(target)) return;
      const tag = target.tagName.toUpperCase();
      if (
        [
          'HTML',
          'BODY',
          'INPUT',
          'TEXTAREA',
          'SELECT',
          'SCRIPT',
          'STYLE',
          'SVG',
          'IMG',
          'CANVAS',
          'VIDEO',
          'AUDIO',
          'IFRAME',
        ].includes(tag)
      ) {
        return;
      }

      const nodeId = inspection.getRegistry().getOrAssignId(target);
      const snap = editManager.getEditableSnapshot(nodeId);
      if (!snap || snap.textNodes.length === 0) return;

      e.preventDefault();
      e.stopPropagation();
      inspection.inspectNode(nodeId);
      setSelectedInspection(inspection.getSelectedInspection());

      cleanupActiveEdit?.();

      const prevContentEditable = target.getAttribute('contenteditable');
      const prevOutline = target.style.outline;
      const prevOutlineOffset = target.style.outlineOffset;
      const prevCursor = target.style.cursor;
      const beforeText = snap.textNodes[0]?.currentText ?? target.textContent ?? '';

      activeEditableEl = target;
      target.setAttribute('contenteditable', 'true');
      target.style.outline = '2px dashed #a855f7';
      target.style.outlineOffset = '2px';
      target.style.cursor = 'text';
      target.focus();

      const commitAndCleanup = (cancel: boolean) => {
        if (activeEditableEl !== target) return;
        const nextText = target.textContent ?? '';
        target.removeEventListener('blur', onBlur);
        target.removeEventListener('keydown', onKeyDown);
        if (prevContentEditable === null) target.removeAttribute('contenteditable');
        else target.setAttribute('contenteditable', prevContentEditable);
        target.style.outline = prevOutline;
        target.style.outlineOffset = prevOutlineOffset;
        target.style.cursor = prevCursor;
        activeEditableEl = null;
        cleanupActiveEdit = null;

        if (cancel) {
          if (snap.textNodes.length === 1) {
            editManager.setTextNode(nodeId, 0, beforeText);
          }
          return;
        }
        if (nextText !== beforeText) {
          const res = editManager.setTextNode(nodeId, 0, nextText);
          if (res.ok) {
            pushToast('success', 'Updated text inline (Ctrl+Z to undo).');
          }
        }
      };

      const onBlur = () => commitAndCleanup(false);
      const onKeyDown = (ke: KeyboardEvent) => {
        if (ke.key === 'Escape') {
          ke.preventDefault();
          ke.stopPropagation();
          commitAndCleanup(true);
        } else if (ke.key === 'Enter' && !ke.shiftKey) {
          ke.preventDefault();
          ke.stopPropagation();
          target.blur();
        }
      };

      target.addEventListener('blur', onBlur);
      target.addEventListener('keydown', onKeyDown);
      cleanupActiveEdit = () => commitAndCleanup(false);
    };

    document.addEventListener('click', handleDirectTextClick, true);
    return () => {
      document.removeEventListener('click', handleDirectTextClick, true);
      cleanupActiveEdit?.();
    };
  }, [editManager, inspection, pushToast, settingsOpen, uiState.activeTool]);

  // Direct on-page drag-to-move when Arrange tool is active
  useEffect(() => {
    if (uiState.activeTool !== 'arrange' || settingsOpen) return undefined;

    const isHostUiTarget = (node: EventTarget | null): boolean => {
      if (!(node instanceof Element)) return false;
      return Boolean(node.closest('#wis-shadow-host') || node.closest('[data-wis-ui="true"]'));
    };

    let draggingEl: HTMLElement | null = null;
    let draggingNodeId: string | null = null;
    let startClientX = 0;
    let startClientY = 0;
    let baseLeft = 0;
    let baseTop = 0;
    let targetPosition = 'relative';
    let origPosition = '';
    let origLeft = '';
    let origTop = '';
    let origOutline = '';
    let origCursor = '';
    let moved = false;

    const cleanupDragVisuals = () => {
      if (!draggingEl) return;
      draggingEl.style.outline = origOutline;
      draggingEl.style.cursor = origCursor;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingEl) return;
      const dx = Math.round(e.clientX - startClientX);
      const dy = Math.round(e.clientY - startClientY);
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      moved = true;
      e.preventDefault();
      draggingEl.style.position = targetPosition;
      draggingEl.style.left = `${baseLeft + dx}px`;
      draggingEl.style.top = `${baseTop + dy}px`;
      draggingEl.style.outline = '2px solid #a855f7';
      draggingEl.style.cursor = 'grabbing';
      inspection.refreshGeometry();
    };

    const onPointerUp = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      if (!draggingEl || !draggingNodeId) return;
      const el = draggingEl;
      const nodeId = draggingNodeId;
      const dx = Math.round(e.clientX - startClientX);
      const dy = Math.round(e.clientY - startClientY);
      cleanupDragVisuals();

      if (moved) {
        // Restore inline props briefly so editManager captures the true pre-drag snapshot for Undo
        el.style.position = origPosition;
        el.style.left = origLeft;
        el.style.top = origTop;
        const res = editManager.setStylePropertiesBatch(
          nodeId,
          {
            position: targetPosition,
            left: `${baseLeft + dx}px`,
            top: `${baseTop + dy}px`,
          },
          'Drag move element',
        );
        if (res.ok) {
          inspection.refreshGeometry();
          pushToast(
            'success',
            `Moved element (${baseLeft + dx}px, ${baseTop + dy}px) · Ctrl+Z undo`,
          );
        }
      }

      draggingEl = null;
      draggingNodeId = null;
      moved = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target;
      if (!(target instanceof HTMLElement) || isHostUiTarget(target)) return;
      const tag = target.tagName.toUpperCase();
      if (tag === 'HTML' || tag === 'BODY') return;

      e.preventDefault();
      e.stopPropagation();

      const nodeId = inspection.getRegistry().getOrAssignId(target);
      inspection.inspectNode(nodeId);
      setSelectedInspection(inspection.getSelectedInspection());

      const cs = window.getComputedStyle(target);
      const parsedLeft = Number.parseFloat(target.style.left || cs.left);
      const parsedTop = Number.parseFloat(target.style.top || cs.top);

      draggingEl = target;
      draggingNodeId = nodeId;
      startClientX = e.clientX;
      startClientY = e.clientY;
      baseLeft = Number.isFinite(parsedLeft) ? Math.round(parsedLeft) : 0;
      baseTop = Number.isFinite(parsedTop) ? Math.round(parsedTop) : 0;
      targetPosition = cs.position === 'static' ? 'relative' : cs.position;
      origPosition = target.style.position;
      origLeft = target.style.left;
      origTop = target.style.top;
      origOutline = target.style.outline;
      origCursor = target.style.cursor;
      moved = false;

      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
    };

    const onContextMenu = (e: MouseEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement) || isHostUiTarget(target)) return;
      const tag = target.tagName.toUpperCase();
      if (tag === 'HTML' || tag === 'BODY') return;
      e.preventDefault();
      e.stopPropagation();
      const nodeId = inspection.getRegistry().getOrAssignId(target);
      editManager.setStyleProperty(nodeId, 'display', 'none');
      pushToast('info', 'Element hidden · Ctrl+Z to undo');
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      cleanupDragVisuals();
    };
  }, [editManager, inspection, pushToast, settingsOpen, uiState.activeTool]);

  // Keyboard shortcuts: Ctrl+C in Capture/Inspect; Arrow-key nudge in Arrange; Ctrl+Z/Y in Edit Text/Arrange
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) return;

      // VisBug-style arrow-key pixel nudging (1px / Shift+Arrow = 8px) in Arrange mode
      if (
        uiState.activeTool === 'arrange' &&
        !settingsOpen &&
        selectedInspection &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        const step = e.shiftKey ? 8 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const el = inspection.getRegistry().getElement(selectedInspection.nodeId);
        if (el instanceof HTMLElement) {
          e.preventDefault();
          const cs = window.getComputedStyle(el);
          const curLeft = Number.parseFloat(el.style.left || cs.left);
          const curTop = Number.parseFloat(el.style.top || cs.top);
          const nextLeft = `${Math.round((Number.isFinite(curLeft) ? curLeft : 0) + dx)}px`;
          const nextTop = `${Math.round((Number.isFinite(curTop) ? curTop : 0) + dy)}px`;
          editManager.setStylePropertiesBatch(selectedInspection.nodeId, {
            position: cs.position === 'static' ? 'relative' : cs.position,
            left: nextLeft,
            top: nextTop,
          });
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (
        e.key.toLowerCase() === 'c' &&
        uiState.activeTool === 'capture' &&
        activeCapture &&
        !settingsOpen
      ) {
        const sel = window.getSelection()?.toString();
        if (sel && sel.trim().length > 0) return;
        e.preventDefault();
        void copyImageDataUrlToClipboard(activeCapture.artifact.dataUrl)
          .then(() => pushToast('success', 'Copied screenshot to clipboard (Ctrl+C).'))
          .catch(() => pushToast('warning', 'Clipboard image copy blocked by browser.'));
        return;
      }

      if (
        (uiState.activeTool === 'edit-text' || uiState.activeTool === 'arrange') &&
        !settingsOpen
      ) {
        if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
          if (editManager.undo()) {
            e.preventDefault();
            pushToast('info', 'Undid last change.');
          }
        } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
          if (editManager.redo()) {
            e.preventDefault();
            pushToast('info', 'Redid change.');
          }
        }
      }
    };

    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [
    activeCapture,
    editManager,
    inspection,
    pushToast,
    selectedInspection,
    settingsOpen,
    uiState.activeTool,
  ]);

  const resolvedToolbarPos = position ?? getDefaultToolbarPosition(containerSize, viewport);
  const toolbarAnchorRect: ToolbarAnchorRect = {
    x: resolvedToolbarPos.x,
    y: resolvedToolbarPos.y,
    width: containerSize.width,
    height: containerSize.height,
  };

  const stylePos = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : { left: '50%', bottom: '18px', transform: 'translateX(-50%)' };

  const isDirectArrange = !settingsOpen && activeTool?.id === 'arrange';
  const isDirectEditText = !settingsOpen && activeTool?.id === 'edit-text';
  const showDirectFloatingOnly =
    (isDirectArrange && !directPanelExpanded) ||
    (isDirectEditText && !directPanelExpanded && selectedInspection === null);
  const workspaceOpen = (settingsOpen || activeTool !== null) && !showDirectFloatingOnly;
  const workspaceTitle = settingsOpen
    ? 'Studio Settings'
    : activeTool?.id === 'assets'
      ? 'Asset Library'
      : (activeTool?.label ?? '');

  const workspaceBadge = settingsOpen
    ? 'Local'
    : activeTool?.id === 'assets' || activeTool?.id === 'asset-library'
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
      ? 'border-transparent bg-transparent text-zinc-400 hover:border-zinc-700/80 hover:bg-zinc-800/75 hover:text-zinc-100'
      : 'border-transparent bg-transparent text-zinc-600 hover:border-zinc-200 hover:bg-zinc-100/90 hover:text-zinc-950';
    const activeBtn = isDark
      ? 'border-violet-500/75 bg-violet-500/18 text-violet-200 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.28)]'
      : 'border-violet-600/80 bg-violet-50 text-violet-700 shadow-[inset_0_0_0_1px_rgba(124,58,237,0.16)]';

    const tooltip = isPlanned
      ? `${tool.label} · Planned (Phase ${tool.plannedPhase})`
      : `${tool.label}${tool.shortcutHint ? ` (${tool.shortcutHint})` : ''}`;

    return (
      <button
        key={tool.id}
        type="button"
        data-testid={`wis-tool-${tool.id}`}
        aria-pressed={selected}
        aria-label={tooltip}
        title={tooltip}
        onClick={() => handleSelectTool(tool.id)}
        className={`group relative flex h-[46px] min-w-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400 ${
          selected ? activeBtn : baseBtn
        } ${isPlanned && !selected ? 'opacity-60 hover:opacity-95' : ''}`}
      >
        {tool.shortcutHint && !isPlanned && (
          <kbd
            aria-hidden="true"
            className={`pointer-events-none absolute top-0.5 right-0.5 hidden rounded px-1 font-mono text-[8px] leading-tight transition sm:inline-block ${
              selected
                ? isDark
                  ? 'bg-violet-500/30 text-violet-200 opacity-100'
                  : 'bg-violet-600/15 text-violet-700 opacity-100'
                : isDark
                  ? 'bg-zinc-800/90 text-zinc-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                  : 'bg-zinc-200/90 text-zinc-600 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            }`}
          >
            {tool.shortcutHint}
          </kbd>
        )}
        <ToolIcon id={tool.id} className="h-[15px] w-[15px] shrink-0" />
        <span className="max-w-[66px] truncate text-[10px] leading-tight font-medium tracking-[-0.01em]">
          {tool.shortLabel}
        </span>
        {selected && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 bottom-0.5 left-2.5 h-[2px] rounded-full bg-violet-400"
          />
        )}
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

  const workspaceDockSide: 'center' | 'right' =
    settingsOpen ||
    activeTool?.id === 'clone-page' ||
    activeTool?.id === 'responsive' ||
    activeTool?.id === 'capture' ||
    activeTool?.id === 'visual-diff' ||
    activeTool?.id === 'assets' ||
    activeTool?.id === 'asset-library'
      ? 'center'
      : 'right';

  const currentDomainLabel = useMemo(() => {
    try {
      return new URL(inspection.getCurrentPageUrl()).hostname;
    } catch {
      return '';
    }
  }, [inspection]);

  return (
    <div
      ref={studioRootRef}
      data-wis-root="true"
      onKeyDown={handleStudioKeyDown}
      className="pointer-events-none fixed inset-0 z-10"
    >
      <div className={captureRegionPending ? 'pointer-events-none invisible' : undefined}>
        {/* Independent Detached Tool Workspace */}
        {workspaceOpen && (
          <ToolWorkspace
            key={settingsOpen ? 'ws-settings' : `ws-${activeTool?.id ?? 'none'}`}
            title={workspaceTitle}
            {...(currentDomainLabel ? { subtitle: currentDomainLabel } : {})}
            {...(workspaceBadge ? { badge: workspaceBadge } : {})}
            dockSide={workspaceDockSide}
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
                key={`settings-${settingsTab}`}
                settings={settings}
                isDark={isDark}
                initialTab={settingsTab}
                captureQuota={captureQuota}
                assetCollectionsState={assetCollectionsState}
                aiStatus={aiStatus}
                aiStatusError={aiStatusError}
                companionPort={companionConfig.port}
                companionHasToken={Boolean(companionConfig.token)}
                companionPermissionGranted={companionPermissionGranted}
                latestAiInterpretation={latestAiInterpretation}
                isRunningIntelligence={isRunningIntelligence}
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
                onRefreshAiStatus={refreshAiStatus}
                onRequestCompanionPermission={async () => {
                  if (!bridge.requestCompanionPermission) return false;
                  const res = await bridge.requestCompanionPermission();
                  setCompanionPermissionGranted(res.granted);
                  if (res.granted) {
                    await refreshAiStatus();
                  }
                  return res.granted;
                }}
                onPairCompanionToken={async (token) => {
                  if (!bridge.setCompanionConfig) {
                    pushToast('warning', 'Companion bridge unavailable.');
                    return;
                  }
                  try {
                    if (!companionPermissionGranted && bridge.requestCompanionPermission) {
                      const perm = await bridge.requestCompanionPermission();
                      setCompanionPermissionGranted(perm.granted);
                    }
                    const saved = await bridge.setCompanionConfig({ token });
                    setCompanionConfig(saved);
                    if (bridge.getAiRouterStatus) {
                      const status = await bridge.getAiRouterStatus();
                      setAiStatus(status);
                      setAiStatusError(null);
                      pushToast('success', 'Connected to Local Companion.');
                    } else {
                      await refreshAiStatus();
                    }
                  } catch (err) {
                    const msg =
                      err instanceof Error ? err.message : 'Companion authentication failed.';
                    setAiStatusError(msg);
                    pushToast('error', msg);
                  }
                }}
                onUpdateAiPrefs={async (patch) => {
                  if (!bridge.setAiRouterPrefs) {
                    pushToast('warning', 'Companion AI bridge unavailable.');
                    return;
                  }
                  const nextPrefs = await bridge.setAiRouterPrefs(patch);
                  setAiStatus((prev) => (prev ? { ...prev, preferences: nextPrefs } : prev));
                  pushToast('success', 'Saved AI routing preferences.');
                }}
                onPublishIntelligenceToMcp={handlePublishIntelligence}
                onExportIntelligenceZip={() => void handleExportIntelligenceZip()}
                onRunAiWebsiteAnalysis={handleRunAiWebsiteAnalysis}
                onSaveColabConfig={async (patch) => {
                  if (!bridge.setColabConfig) {
                    pushToast('warning', 'Companion Colab bridge unavailable.');
                    return;
                  }
                  try {
                    const nextColab = await bridge.setColabConfig(patch);
                    setAiStatus((prev) => (prev ? { ...prev, colab: nextColab } : prev));
                    await refreshAiStatus();
                    pushToast('success', 'Saved Colab worker configuration securely in companion.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Failed to save Colab configuration.',
                    );
                  }
                }}
                onTestColabConnection={async () => {
                  if (!bridge.testColabConnection) {
                    pushToast('warning', 'Companion Colab bridge unavailable.');
                    return null;
                  }
                  try {
                    const res = await bridge.testColabConnection();
                    setAiStatus((prev) => (prev ? { ...prev, colab: res.colab } : prev));
                    await refreshAiStatus();
                    pushToast(res.ok ? 'success' : 'warning', res.message);
                    return res;
                  } catch (err) {
                    const msg =
                      err instanceof Error ? err.message : 'Colab connection test failed.';
                    pushToast('error', msg);
                    return null;
                  }
                }}
                onClearColabConfig={async () => {
                  if (!bridge.clearColabConfig) return;
                  try {
                    const cleared = await bridge.clearColabConfig();
                    setAiStatus((prev) => (prev ? { ...prev, colab: cleared } : prev));
                    await refreshAiStatus();
                    pushToast('info', 'Disconnected and cleared Colab credentials.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Failed to clear Colab credentials.',
                    );
                  }
                }}
                onSaveGeminiConfig={async (patch) => {
                  if (!bridge.setGeminiConfig) {
                    pushToast('warning', 'Companion Gemini bridge unavailable.');
                    return;
                  }
                  try {
                    const nextGemini = await bridge.setGeminiConfig(patch);
                    setAiStatus((prev) => (prev ? { ...prev, gemini: nextGemini } : prev));
                    await refreshAiStatus();
                    pushToast('success', 'Saved Google Gemini API key securely in companion.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Failed to save Gemini API key.',
                    );
                  }
                }}
                onTestGeminiConnection={async () => {
                  if (!bridge.testGeminiConnection) {
                    pushToast('warning', 'Companion Gemini bridge unavailable.');
                    return null;
                  }
                  try {
                    const res = await bridge.testGeminiConnection();
                    setAiStatus((prev) => (prev ? { ...prev, gemini: res.gemini } : prev));
                    await refreshAiStatus();
                    pushToast(res.ok ? 'success' : 'warning', res.message);
                    return res;
                  } catch (err) {
                    const msg =
                      err instanceof Error ? err.message : 'Gemini connection test failed.';
                    pushToast('error', msg);
                    return null;
                  }
                }}
                onClearGeminiConfig={async () => {
                  if (!bridge.clearGeminiConfig) return;
                  try {
                    const cleared = await bridge.clearGeminiConfig();
                    setAiStatus((prev) => (prev ? { ...prev, gemini: cleared } : prev));
                    await refreshAiStatus();
                    pushToast('info', 'Cleared stored Google Gemini API key.');
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'Failed to clear Gemini API key.',
                    );
                  }
                }}
                onClearAssetCache={async () => {
                  if (!bridge.clearAssetPreviewCache) return;
                  const next = await bridge.clearAssetPreviewCache();
                  setAssetCollectionsState(next);
                  pushToast('info', 'Cleared cached SVG & preview entries.');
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
                onGenerateEffectBrief={() => void handleGenerateEffectBrief(selectedInspection)}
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
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
              />
            )}

            {!settingsOpen && activeTool?.id === 'design-md' && (
              <DesignMdPanel
                data={designSystemData}
                progress={designSystemProgress}
                isScanning={isScanningDesignSystem}
                error={designSystemError}
                isDark={isDark}
                aiInterpretation={latestAiInterpretation}
                onRescan={() => void runDesignSystemScan(true)}
                onCancelScan={cancelDesignSystemScan}
                onDownloadMarkdown={(snap, md) => inspection.exportDesignMarkdown(snap, md)}
                onOpenDesignSystem={() => handleSelectTool('design-system')}
                onFetchReferenceDoc={async (id) => {
                  if (!bridge.getDesignMdReference) return null;
                  return bridge.getDesignMdReference(id, true);
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'arrange' && (
              <ArrangePanel
                snapshot={arrangeSnapshot}
                historyStatus={historyStatus}
                isPicking={pickerMode === 'inspect'}
                isDark={isDark}
                onTogglePicker={() =>
                  inspection.setPickerMode(pickerMode === 'inspect' ? 'idle' : 'inspect')
                }
                onPreview={(nodeId, styles) => inspection.previewArrangeStyles(nodeId, styles)}
                onClearPreview={() => inspection.clearArrangePreview()}
                onApply={(nodeId, styles) =>
                  inspection.applyArrangeStyles(nodeId, styles, editManager)
                }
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

            {!settingsOpen && activeTool?.id === 'swap-font' && (
              <SwapFontPanel
                data={swapFontData}
                selectedNodeId={selectedInspection?.nodeId ?? null}
                historyStatus={historyStatus}
                isPicking={pickerMode === 'inspect'}
                isDark={isDark}
                onTogglePicker={() =>
                  inspection.setPickerMode(pickerMode === 'inspect' ? 'idle' : 'inspect')
                }
                onRescan={() =>
                  setSwapFontData(inspection.detectSwapFonts(selectedInspection?.nodeId ?? null))
                }
                onCheckCustomFont={(family) => inspection.checkCustomFontAvailability(family)}
                onPreviewFont={(scope, cssFontFamily) =>
                  inspection.previewSwapFont(
                    scope,
                    selectedInspection?.nodeId ?? null,
                    cssFontFamily,
                  )
                }
                onClearPreview={() => inspection.clearSwapFontPreview()}
                onApplyFont={(scope, cssFontFamily) =>
                  inspection.applySwapFont(
                    scope,
                    selectedInspection?.nodeId ?? null,
                    cssFontFamily,
                    editManager,
                  )
                }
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

            {!settingsOpen && activeTool?.id === 'ai-slop' && (
              <AiSlopPanel
                report={aiSlopReport}
                dismissedIds={aiSlopDismissedIds}
                aiCritique={aiSlopCritique}
                isRunningAi={isRunningIntelligence}
                canRunAi={Boolean(bridge.interpretWithAi)}
                isDark={isDark}
                onScan={() => setAiSlopReport(inspection.scanAiSlop())}
                onToggleDismiss={(findingId) => {
                  setAiSlopDismissedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(findingId)) next.delete(findingId);
                    else next.add(findingId);
                    return next;
                  });
                }}
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
                onRunAiCritique={async () => {
                  if (!bridge.interpretWithAi) return;
                  setIsRunningIntelligence(true);
                  try {
                    const rep = aiSlopReport ?? inspection.scanAiSlop();
                    setAiSlopReport(rep);
                    const res = await bridge.interpretWithAi({
                      task: 'reasoning',
                      pageUrl: rep.url,
                      prompt:
                        'Review these deterministic design-quality findings and prioritize the top 3 high-impact UI improvements without inventing unmeasured CSS.',
                      evidenceSummary: rep.findings
                        .map((f) => `[${f.category}/${f.severity}] ${f.title}: ${f.explanation}`)
                        .join('\n'),
                    });
                    setAiSlopCritique(res);
                    pushToast(
                      'success',
                      `AI design critique complete via ${res.provider} (${res.model}).`,
                    );
                  } catch (err) {
                    pushToast(
                      'error',
                      err instanceof Error ? err.message : 'AI design critique failed.',
                    );
                  } finally {
                    setIsRunningIntelligence(false);
                  }
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'tech-stack' && (
              <TechStackPanel
                report={techStackReport}
                isDark={isDark}
                onRescan={() => setTechStackReport(inspection.scanTechStack())}
              />
            )}

            {!settingsOpen &&
              (activeTool?.id === 'assets' || activeTool?.id === 'asset-library') && (
                <AssetLibraryPanel
                  result={assetsData}
                  progress={assetsProgress}
                  isScanning={isScanningAssets}
                  isDark={isDark}
                  workspaceMode={activeTool.id === 'asset-library' ? 'library' : 'compact'}
                  pageUrl={inspection.getCurrentPageUrl()}
                  collectionsState={assetCollectionsState}
                  onRegisterEscapeHandler={registerEscapeHandler}
                  onRescan={() => void runAssetScan()}
                  onCancelScan={cancelAssetScan}
                  onDownloadSingle={(asset) => inspection.downloadAsset(asset)}
                  onInspect3DModel={(asset, signal) => inspection.inspect3DModel(asset, signal)}
                  onDownload3DPackage={(asset, gltf) =>
                    inspection.download3DModelPackage(asset, gltf)
                  }
                  onExportJson={(res, extra) => inspection.exportAssetsJson(res, extra)}
                  onExportCsv={(items) => inspection.exportAssetsCsv(items)}
                  onDownloadZip={(items, opts) => inspection.downloadAssetsZip(items, opts)}
                  onCreateCollection={async (name) => {
                    if (!bridge.createAssetCollection) return;
                    setAssetCollectionsState(await bridge.createAssetCollection(name));
                  }}
                  onRenameCollection={async (id, name) => {
                    if (!bridge.renameAssetCollection) return;
                    setAssetCollectionsState(await bridge.renameAssetCollection(id, name));
                  }}
                  onDeleteCollection={async (id) => {
                    if (!bridge.deleteAssetCollection) return;
                    setAssetCollectionsState(await bridge.deleteAssetCollection(id));
                  }}
                  onSaveAssetsToCollection={async (collectionId, items, cachePreview) => {
                    if (!bridge.addAssetsToCollection) return;
                    const records = items.map((item) => toStoredAssetRecord(item, cachePreview));
                    setAssetCollectionsState(
                      await bridge.addAssetsToCollection(collectionId, records),
                    );
                  }}
                  onRemoveAssetFromCollection={async (collectionId, assetId) => {
                    if (!bridge.removeAssetFromCollection) return;
                    setAssetCollectionsState(
                      await bridge.removeAssetFromCollection(collectionId, assetId),
                    );
                  }}
                  onDeleteStoredAssetRecord={async (assetId) => {
                    if (!bridge.deleteStoredAssetRecord) return;
                    setAssetCollectionsState(await bridge.deleteStoredAssetRecord(assetId));
                  }}
                  onClearAssetCache={async () => {
                    if (!bridge.clearAssetPreviewCache) return;
                    setAssetCollectionsState(await bridge.clearAssetPreviewCache());
                  }}
                  onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
                  onOpenDesignSystem={() => handleSelectTool('design-system')}
                />
              )}

            {!settingsOpen && activeTool?.id === 'colors' && (
              <ColorsPanel
                data={colorsData}
                isDark={isDark}
                preferredColorFormat={settings.colorFormat}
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
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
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
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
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
                companionAvailable={Boolean(
                  companionHealth?.ok && companionPermissionGranted && bridge.captureWithCompanion,
                )}
                currentViewport={inspection.getViewportDimensions()}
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
                    devicePixelRatio: meta.devicePixelRatio,
                    ...(meta.backend ? { backend: meta.backend } : {}),
                    dataUrl,
                  };
                  updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
                  activateToolWorkflow('visual-diff');
                  void handleUpdateUi({ activeTool: 'visual-diff', workspaceMinimized: false });
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'a11y' && (
              <A11yPanel
                isDark={isDark}
                currentUrl={inspection.getCurrentPageUrl()}
                report={a11yReport}
                isAuditing={isAuditingA11y}
                progress={a11yProgress}
                error={a11yError}
                options={a11yOptions}
                reviewedIds={a11yReviewedIds}
                onUpdateOptions={(next) => setA11yOptions(next)}
                onRunAudit={() => {
                  a11yAbortRef.current?.abort();
                  const controller = new AbortController();
                  a11yAbortRef.current = controller;
                  setA11yError(null);
                  setIsAuditingA11y(true);
                  setA11yProgress({
                    stage: 'loading-engine',
                    message: 'Initializing Accessibility audit…',
                    percent: 5,
                  });
                  void inspection
                    .runA11yAudit({
                      options: a11yOptions,
                      signal: controller.signal,
                      onProgress: (p) => {
                        if (a11yAbortRef.current === controller) {
                          setA11yProgress(p);
                        }
                      },
                      ensureEngineLoaded: async () => {
                        if (bridge.loadA11yEngine) {
                          const res = await bridge.loadA11yEngine();
                          if (!res.loaded && res.note) {
                            throw new Error(res.note);
                          }
                        }
                      },
                    })
                    .then((res) => {
                      if (a11yAbortRef.current === controller) {
                        setA11yReport(res);
                      }
                    })
                    .catch((err) => {
                      if (a11yAbortRef.current === controller) {
                        setA11yError(
                          err instanceof Error ? err.message : 'Accessibility audit failed.',
                        );
                      }
                    })
                    .finally(() => {
                      if (a11yAbortRef.current === controller) {
                        a11yAbortRef.current = null;
                        setIsAuditingA11y(false);
                      }
                    });
                }}
                onCancelAudit={() => {
                  a11yAbortRef.current?.abort();
                  a11yAbortRef.current = null;
                  setIsAuditingA11y(false);
                  setA11yProgress(null);
                }}
                onToggleReviewed={(findingId) => {
                  setA11yReviewedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(findingId)) next.delete(findingId);
                    else next.add(findingId);
                    return next;
                  });
                }}
                onHighlightNode={(nodeId) => inspection.hoverNode(nodeId)}
                onScrollToNode={(nodeId) => {
                  inspection.scrollToNode(nodeId);
                }}
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
                onExportJson={(rep) => {
                  inspection.exportA11yJson(rep);
                }}
                onExportMarkdown={(rep, rev) => {
                  inspection.exportA11yMarkdown(rep, rev);
                }}
                onExportCsv={(rep, rev) => {
                  inspection.exportA11yCsv(rep, rev);
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'animations' && (
              <AnimationPanel
                isDark={isDark}
                currentUrl={inspection.getCurrentPageUrl()}
                result={animResult}
                options={animOptions}
                selectedId={selectedAnimId}
                onUpdateOptions={(next) => setAnimOptions(next)}
                onScan={() => {
                  const res = inspection.scanAnimations(animOptions);
                  setAnimResult(res);
                  setSelectedAnimId(res.entries[0]?.id ?? null);
                }}
                onSelectAnimation={(id) => setSelectedAnimId(id)}
                onSampleTimelines={(ids) => inspection.sampleAnimationTimelines(ids)}
                onControlAnimation={(id, command, value) =>
                  inspection.controlAnimation(id, command, value)
                }
                onControlAll={(command, rate) => inspection.controlAllAnimations(command, rate)}
                onHighlightNode={(nodeId) => inspection.hoverNode(nodeId)}
                onScrollToNode={(nodeId) => {
                  inspection.scrollToNode(nodeId);
                }}
                onInspectNode={(nodeId, openVisualEditor) =>
                  handoffToInspect(nodeId, openVisualEditor ? 'edit' : 'overview')
                }
                onExportCss={(entry, kfs) => {
                  inspection.exportAnimationCss(entry, kfs);
                }}
                onExportJson={(res, sel) => {
                  inspection.exportAnimationsJson(res, sel);
                }}
                onExportMarkdown={(res, sel) => {
                  inspection.exportAnimationsMarkdown(res, sel);
                }}
                onGenerateEffectBrief={(entry) => {
                  const nodeInspection = entry.nodeId
                    ? inspection.inspectNode(entry.nodeId)
                    : selectedInspection;
                  void handleGenerateEffectBrief(nodeInspection, entry);
                }}
              />
            )}

            {!settingsOpen && activeTool?.id === 'responsive' && (
              <ResponsivePanel
                isDark={isDark}
                currentUrl={inspection.getCurrentPageUrl()}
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
                onRunPresetAudit={(preset, mode) => inspection.runResponsiveAudit(preset, mode)}
                onApplyWindowResize={async (preset) => {
                  if (!bridge.setWindowBounds) {
                    setRespResizeFeedback('Window resizing bridge unavailable.');
                    return;
                  }
                  if (bridge.getWindowBounds && !originalWindowBounds) {
                    try {
                      const before = await bridge.getWindowBounds();
                      originalWindowBoundsRef.current = before;
                      setOriginalWindowBounds(before);
                    } catch {
                      // ignore
                    }
                  }
                  try {
                    const updated = await bridge.setWindowBounds(preset.width, preset.height);
                    windowModifiedByRespRef.current = true;
                    setCurrentWindowBounds(updated);
                    setRespResizeFeedback(
                      updated.note ?? `Resized window to ${updated.width}×${updated.height}.`,
                    );
                    window.setTimeout(() => {
                      setRespAudit(inspection.runResponsiveAudit(preset, 'real-tab'));
                    }, 120);
                  } catch (err) {
                    setRespResizeFeedback(
                      err instanceof Error ? err.message : 'Browser refused window resize bounds.',
                    );
                  }
                }}
                onRestoreWindowResize={async () => {
                  if (!bridge.setWindowBounds || !originalWindowBounds) return;
                  try {
                    const restored = await bridge.setWindowBounds(
                      originalWindowBounds.width,
                      originalWindowBounds.height,
                      {
                        ...(originalWindowBounds.left !== undefined
                          ? { left: originalWindowBounds.left }
                          : {}),
                        ...(originalWindowBounds.top !== undefined
                          ? { top: originalWindowBounds.top }
                          : {}),
                      },
                    );
                    windowModifiedByRespRef.current = false;
                    setCurrentWindowBounds(restored);
                    setRespResizeFeedback(
                      restored.note ??
                        `Restored browser window to ${restored.width}×${restored.height}.`,
                    );
                  } catch (err) {
                    setRespResizeFeedback(
                      err instanceof Error
                        ? err.message
                        : 'Unable to restore browser window bounds.',
                    );
                  }
                }}
                onCaptureSinglePreset={async (preset) => {
                  if (!bridge.captureVisibleTab) return;
                  const original = bridge.getWindowBounds
                    ? await bridge.getWindowBounds().catch(() => null)
                    : null;
                  try {
                    if (bridge.setWindowBounds && respEnvMode === 'real-tab') {
                      await bridge.setWindowBounds(preset.width, preset.height);
                      await new Promise((r) => setTimeout(r, 150));
                    }
                    const cap = await runCaptureWorkflow({
                      mode: 'visible',
                      hideStudioUi: true,
                      fixedHeaderHandling: 'keep-all',
                      label: `${preset.name} (${preset.width}×${preset.height})`,
                      autoSave: true,
                    });
                    if (cap) {
                      setRespResizeFeedback(
                        `Captured screenshot for ${preset.name} (${preset.width}×${preset.height}) and saved to Capture Library.`,
                      );
                    }
                  } catch (err) {
                    setRespResizeFeedback(
                      err instanceof Error
                        ? err.message
                        : 'Unable to resize/capture at the requested viewport bounds.',
                    );
                  } finally {
                    if (
                      bridge.setWindowBounds &&
                      original &&
                      respEnvMode === 'real-tab' &&
                      !windowModifiedByRespRef.current
                    ) {
                      await bridge
                        .setWindowBounds(original.width, original.height, {
                          ...(original.left !== undefined ? { left: original.left } : {}),
                          ...(original.top !== undefined ? { top: original.top } : {}),
                        })
                        .catch(() => {});
                    }
                  }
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
                onInspectNode={(nodeId) => handoffToInspect(nodeId, 'overview')}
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
                          devicePixelRatio: capA.artifact.devicePixelRatio,
                          ...(capA.artifact.backend ? { backend: capA.artifact.backend } : {}),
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
                          devicePixelRatio: capB.artifact.devicePixelRatio,
                          ...(capB.artifact.backend ? { backend: capB.artifact.backend } : {}),
                          dataUrl: capB.artifact.dataUrl,
                        },
                      });
                      activateToolWorkflow('visual-diff');
                      void handleUpdateUi({ activeTool: 'visual-diff', workspaceMinimized: false });
                    }
                  } catch (err) {
                    setRespResizeFeedback(
                      err instanceof Error
                        ? err.message
                        : 'Unable to complete two-size window capture.',
                    );
                  } finally {
                    if (bridge.setWindowBounds && original) {
                      await bridge
                        .setWindowBounds(original.width, original.height, {
                          ...(original.left !== undefined ? { left: original.left } : {}),
                          ...(original.top !== undefined ? { top: original.top } : {}),
                        })
                        .catch(() => {});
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
                {...(bridge.openResponsiveFullTab
                  ? {
                      onOpenFullTab: () => {
                        const freshHtml = inspection.buildResponsivePreviewHtml();
                        setSimulationHtml(freshHtml);
                        void bridge
                          .openResponsiveFullTab?.({
                            url: inspection.getCurrentPageUrl(),
                            title: document.title || inspection.getCurrentPageUrl(),
                            html: freshHtml,
                          })
                          .catch(() => {
                            pushToast('warning', 'Unable to open Full Tab Responsive Studio.');
                          });
                      },
                    }
                  : {})}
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
                    devicePixelRatio: rec.metadata.devicePixelRatio,
                    ...(rec.metadata.backend ? { backend: rec.metadata.backend } : {}),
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
                    devicePixelRatio: captured.artifact.devicePixelRatio,
                    ...(captured.artifact.backend ? { backend: captured.artifact.backend } : {}),
                    dataUrl: captured.artifact.dataUrl,
                  };
                  updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
                }}
                onUploadFileToSlot={async (slot, file) => {
                  try {
                    setDiffError(null);
                    const ref = await readLocalImageFileAsRef(file);
                    updateDiffState(slot === 'baseline' ? { baseline: ref } : { candidate: ref });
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

            {!settingsOpen && activeTool?.id === 'clone-page' && (
              <ClonePagePanel
                isDark={isDark}
                defaultUrl={inspection.getCurrentPageUrl()}
                companionConfig={companionConfig}
                companionHealth={companionHealth}
                companionPermissionGranted={companionPermissionGranted}
                isCheckingCompanion={isCheckingCompanion}
                discoveryResult={cloneDiscovery}
                isDiscovering={isDiscoveringClone}
                activeJob={activeCloneJob}
                error={cloneError}
                companionBridgeAvailable={Boolean(bridge.startCloneJob)}
                onUpdateCompanionConfig={async (patch) => {
                  if (!bridge.setCompanionConfig) return;
                  const saved = await bridge.setCompanionConfig(patch);
                  setCompanionConfig(saved);
                  if (patch.port !== undefined) {
                    setSettings((prev) => ({ ...prev, companionPort: saved.port }));
                  }
                }}
                onRequestCompanionPermission={async () => {
                  if (!bridge.requestCompanionPermission) return;
                  try {
                    const res = await bridge.requestCompanionPermission();
                    setCompanionPermissionGranted(res.granted);
                  } catch (err) {
                    setCloneError(err instanceof Error ? err.message : 'Host permission declined');
                  }
                }}
                onCheckCompanionHealth={checkCompanionHealth}
                onDiscoverPages={async (opts) => {
                  if (!bridge.discoverClonePages) return;
                  setIsDiscoveringClone(true);
                  setCloneError(null);
                  try {
                    const res = await bridge.discoverClonePages(opts);
                    setCloneDiscovery(res);
                  } catch (err) {
                    setCloneError(err instanceof Error ? err.message : 'Page discovery failed');
                  } finally {
                    setIsDiscoveringClone(false);
                  }
                }}
                onStartCompanionClone={async (opts) => {
                  if (!bridge.startCloneJob) return;
                  setCloneError(null);
                  try {
                    const started = await bridge.startCloneJob({
                      ...opts,
                      outputTarget: 'react-vite-ts',
                      captureScreenshots: true,
                    });
                    setActiveCloneJob(started);
                    scheduleClonePoll(started.jobId);
                  } catch (err) {
                    setCloneError(err instanceof Error ? err.message : 'Failed to start clone job');
                  }
                }}
                onStartStandaloneClone={() => {
                  stopClonePolling();
                  setCloneError(null);
                  const snap = inspection.runStandaloneClone();
                  setActiveCloneJob(snap);
                }}
                onCancelJob={async (jobId) => {
                  if (!bridge.cancelCloneJob) return;
                  stopClonePolling();
                  const cancelled = await bridge.cancelCloneJob(jobId);
                  setActiveCloneJob(cancelled);
                }}
                onSkipCurrentPage={async (jobId) => {
                  if (!bridge.cancelCloneJobPage) return;
                  const updated = await bridge.cancelCloneJobPage(jobId);
                  setActiveCloneJob(updated);
                }}
                onRetryFailedPages={async (jobId) => {
                  if (!bridge.retryCloneJobFailed) return;
                  const retried = await bridge.retryCloneJobFailed(jobId);
                  setActiveCloneJob(retried);
                  scheduleClonePoll(retried.jobId);
                }}
                onDownloadHtml={(job) => {
                  const htmlContent =
                    job.standalonePreviewHtml ||
                    job.files.find((f) => f.relativePath === 'index.html')?.content ||
                    '';
                  if (htmlContent) {
                    inspection.downloadCloneHtmlFile(htmlContent, 'cloned-page.html');
                  }
                }}
                onDownloadZip={async (job) => {
                  if (job.mode === 'extension-fallback') {
                    inspection.downloadCloneFilesZip(job.files, 'cloned-website.zip');
                    return;
                  }
                  if (!bridge.downloadCloneJobZipBase64) return;
                  const res = await bridge.downloadCloneJobZipBase64(job.jobId);
                  inspection.downloadBase64ZipFile(res.filename, res.base64);
                }}
                onSendFidelityToVisualDiff={(baseline, candidate) => {
                  updateDiffState({ baseline, candidate });
                  activateToolWorkflow('visual-diff');
                  void handleUpdateUi({ activeTool: 'visual-diff', workspaceMinimized: false });
                }}
                onExportIntelligenceZip={() => void handleExportIntelligenceZip()}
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
            className={`wis-surface fixed flex max-w-[calc(100vw-24px)] flex-col rounded-2xl border px-2 py-1.5 backdrop-blur-xl ${tokens.shellSurface}`}
          >
            <div className="wis-visually-hidden" aria-live="polite">
              {announcement}
            </div>

            {/* Transient Status / Error Strips Above Dock */}
            {(uiState.activeTool === 'edit-text' || uiState.activeTool === 'arrange') &&
              !settingsOpen && (
                <div
                  data-testid={
                    showDirectFloatingOnly
                      ? uiState.activeTool === 'arrange'
                        ? 'wis-panel-arrange'
                        : 'wis-edit-text-panel'
                      : 'wis-direct-mode-pill'
                  }
                  className={`mb-1.5 flex items-center justify-between gap-3 rounded-xl border px-3 py-1.5 text-[10.5px] ${tokens.badgeAccent}`}
                >
                  <span>
                    {uiState.activeTool === 'edit-text'
                      ? 'Direct Text Edit · Click any text to edit inline · Enter save · Ctrl+Z undo'
                      : 'Direct Arrange · Drag to move · Arrows nudge (Shift=8px) · Right-click hide · Ctrl+Z undo'}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      data-testid="wis-direct-controls-toggle"
                      onClick={() => setDirectPanelExpanded((prev) => !prev)}
                      className="font-medium underline opacity-85 hover:opacity-100"
                    >
                      {directPanelExpanded ? 'Hide Controls' : 'Controls'}
                    </button>
                    <button
                      type="button"
                      onClick={closeWorkspace}
                      className="font-semibold underline hover:no-underline"
                    >
                      Done
                    </button>
                  </div>
                </div>
              )}

            {pickerMode !== 'idle' && (
              <div
                data-testid="wis-picker-status-pill"
                className={`mb-1.5 flex items-center justify-between gap-3 rounded-lg border px-2.5 py-1 text-[10px] ${tokens.badgeAccent}`}
              >
                <span>
                  {pickerMode === 'inspect'
                    ? 'Inspect picking active · Click any element (Esc to stop)'
                    : 'Measure active · Select reference & target element (Esc to stop)'}
                </span>
                <button
                  type="button"
                  onClick={() => inspection.setPickerMode('idle')}
                  className="shrink-0 font-semibold underline hover:no-underline"
                >
                  Stop
                </button>
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className={`mb-1.5 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[10px] ${tokens.bannerError}`}
              >
                <span className="min-w-0 truncate">{errorBanner}</span>
                <button
                  type="button"
                  aria-label="Dismiss error banner"
                  onClick={() => setErrorBanner(null)}
                  className="shrink-0 rounded p-0.5 opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-violet-400"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Expandable 7 Additional Tools Strip (pops cleanly above main single-row dock) */}
            {visibleAdditionalTools.length > 0 && moreExpanded && (
              <div
                data-testid="wis-more-tools"
                className={`wis-dock-scroll mb-1.5 flex items-center gap-1 overflow-x-auto border-b pb-1.5 ${tokens.divider}`}
              >
                {visibleAdditionalTools.map(renderToolButton)}
              </div>
            )}

            {/* Single-Row Floating Bottom Dock (Reference Pack Layout) */}
            <div className="flex items-center gap-1.5">
              {/* Left Drag Handle + Live Companion Indicator */}
              <div
                data-testid="wis-drag-handle"
                className={`wis-drag-handle flex shrink-0 items-center gap-1 border-r pr-1.5 ${tokens.divider}`}
                {...dragHandlers}
              >
                <button
                  type="button"
                  data-drag-handle="true"
                  aria-label="Move toolbar. Use arrow keys to reposition."
                  title="Drag or use arrow keys to move toolbar"
                  onKeyDown={onHandleKeyDown}
                  className={`wis-drag-handle inline-flex h-7 w-5 shrink-0 items-center justify-center rounded-lg ${tokens.iconBtn}`}
                >
                  <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="wis-companion-dot"
                  aria-label={
                    aiStatus?.companionConnected || companionHealth?.ok
                      ? 'Local Companion connected — open AI & MCP settings'
                      : 'Standalone mode — open AI & MCP settings to connect Local Companion'
                  }
                  title={
                    aiStatus?.companionConnected || companionHealth?.ok
                      ? 'Local Companion connected (AI & MCP Settings)'
                      : 'Standalone browser mode (Click to configure Companion & Colab)'
                  }
                  onClick={() => {
                    setSettingsTab('ai-mcp');
                    setSettingsOpen(true);
                  }}
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition ${tokens.iconBtn}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      aiStatus?.companionConnected || companionHealth?.ok
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                        : 'bg-violet-500'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {/* Horizontal Scrollable Strip — Main 14 Original Tools */}
              <div
                data-testid="wis-main-tools"
                className="wis-dock-scroll flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto py-0.5"
              >
                {visibleMainTools.map(renderToolButton)}
              </div>

              {/* Right Utility Cluster */}
              <div
                className={`flex shrink-0 items-center gap-0.5 border-l pl-1.5 ${tokens.divider}`}
              >
                {visibleAdditionalTools.length > 0 && (
                  <button
                    type="button"
                    data-testid="wis-more-toggle"
                    aria-expanded={moreExpanded}
                    aria-label={`More Tools (${visibleAdditionalTools.length})`}
                    title={`More Tools (${visibleAdditionalTools.length})`}
                    onClick={() => void handleUpdateUi({ moreExpanded: !moreExpanded })}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-medium transition focus-visible:outline-2 focus-visible:outline-violet-400 ${
                      moreExpanded ? tokens.pillActive : tokens.iconBtn
                    }`}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-mono text-[9.5px]">+{visibleAdditionalTools.length}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="wis-command-palette-btn"
                  aria-label="Open Command Palette (Ctrl+K)"
                  aria-expanded={commandPaletteOpen}
                  title="Command Palette (Ctrl/Cmd+K)"
                  onClick={() => setCommandPaletteOpen((prev) => !prev)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-1.5 text-[10px] font-medium transition ${
                    commandPaletteOpen ? tokens.pillActive : tokens.iconBtn
                  }`}
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <kbd className="hidden font-mono text-[9px] opacity-80 md:inline">⌘K</kbd>
                </button>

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
                      activateToolWorkflow('inspect');
                      if (inspection.getSelectedInspection()) {
                        inspection.setPickerMode('idle');
                      }
                      void handleUpdateUi({ activeTool: 'inspect', workspaceMinimized: false });
                    }
                  }}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                    uiState.activeTool === 'inspect' && inspectTab === 'edit'
                      ? tokens.pillActive
                      : tokens.iconBtn
                  }`}
                >
                  <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="wis-theme-toggle"
                  aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                  title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                  onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${tokens.iconBtn}`}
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
                  onClick={() => {
                    setSettingsTab('general');
                    setSettingsOpen((prev) => !prev);
                  }}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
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
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${tokens.iconBtn}`}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="wis-close-btn"
                  aria-label="Close toolbar"
                  title="Close extension"
                  onClick={onRequestClose}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${tokens.iconBtn}`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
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
              ...(opts.format ? { format: opts.format } : {}),
              ...(opts.quality !== undefined ? { quality: opts.quality } : {}),
              ...(opts.oversizeHandling ? { oversizeHandling: opts.oversizeHandling } : {}),
              region: rect,
            });
          }}
          onCancel={() => setCaptureRegionPending(null)}
        />
      )}

      <CommandPalette
        isOpen={commandPaletteOpen}
        isDark={isDark}
        companionReady={Boolean(aiStatus?.companionConnected ?? companionHealth?.ok)}
        onSelectTool={(id) => {
          setCommandPaletteOpen(false);
          setSettingsOpen(false);
          activateToolWorkflow(id);
          void handleUpdateUi({ activeTool: id, workspaceMinimized: false });
        }}
        onRunAction={handlePaletteAction}
        onVocabularyCopied={(term) => pushToast('success', `Copied UI term & prompt: ${term}`)}
        onClose={() => setCommandPaletteOpen(false)}
      />

      <ToastStack toasts={toasts} isDark={isDark} onDismiss={dismissToast} />
    </div>
  );
}
