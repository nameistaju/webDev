import type {
  AssetScanProgress,
  AssetScanResult,
  ColorExtractionResult,
  DesignSystemScanProgress,
  DesignSystemSnapshot,
  DomTreeSnapshot,
  EditHistoryStatus,
  ElementDimensions,
  ElementInspection,
  LayoutScanResult,
  MeasurementSnapshot,
  StudioSettings,
  StudioStateSnapshot,
  ThreeDRuntimeProbeResult,
  ToolDefinition,
  ToolId,
  ToolbarPosition,
  ToolbarUiState,
  TypographyExtractionResult,
} from '@wis/shared-types';
import {
  ADDITIONAL_TOOLS,
  MAIN_TOOLS,
  TOOL_REGISTRY,
  getDefaultToolbarPosition,
  getToolById,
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
import { useDrag } from '../hooks/useDrag.js';
import { getStudioTokens } from '../styles/tokens.js';
import { PlannedToolCard } from './PlannedToolCard.js';
import { SettingsView } from './SettingsView.js';
import { ToolIcon } from './ToolIcon.js';
import { ToolWorkspace, type ToolbarAnchorRect } from './ToolWorkspace.js';
import { AssetLibraryPanel } from './panels/AssetLibraryPanel.js';
import { ColorsPanel } from './panels/ColorsPanel.js';
import { DesignMdPanel } from './panels/DesignMdPanel.js';
import { DesignSystemPanel } from './panels/DesignSystemPanel.js';
import { DomLayersPanel } from './panels/DomLayersPanel.js';
import { EditTextPanel } from './panels/EditTextPanel.js';
import { FlexGridPanel } from './panels/FlexGridPanel.js';
import { InspectPanel, type InspectTab } from './panels/InspectPanel.js';
import { MeasurePanel } from './panels/MeasurePanel.js';
import { TypographyPanel } from './panels/TypographyPanel.js';

export interface ToolbarBridge {
  updateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings>;
  resetSettings(): Promise<StudioSettings>;
  updateUiState(patch: Partial<ToolbarUiState>): Promise<ToolbarUiState>;
  detect3DRuntime?: () => Promise<ThreeDRuntimeProbeResult | null>;
}

interface ToolbarAppProps {
  readonly initialSnapshot: StudioStateSnapshot;
  readonly bridge: ToolbarBridge;
  readonly inspection: InspectionServicePort;
  readonly editManager: EditManagerPort;
  readonly onRequestClose: () => void;
}

function getDefaultWorkspaceSize(toolId: ToolId | 'settings'): ElementDimensions {
  switch (toolId) {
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

  useEffect(() => {
    return () => {
      assetScanControllerRef.current?.abort();
      designSystemControllerRef.current?.abort();
    };
  }, []);

  const activateToolWorkflow = useCallback(
    (toolId: ToolId | null) => {
      if (toolId !== 'assets') {
        cancelAssetScan();
      }
      if (toolId !== 'design-system' && toolId !== 'design-md') {
        cancelDesignSystemScan();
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
      }
    },
    [cancelAssetScan, cancelDesignSystemScan, inspection, runAssetScan, runDesignSystemScan],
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
              onDownload3DPackage={(asset, gltf) => inspection.download3DModelPackage(asset, gltf)}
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
  );
}
