import type {
  ResponsiveAuditResult,
  ResponsiveDeviceInstance,
  ResponsiveIssueCertainty,
  ResponsiveIssueKind,
  ResponsiveLayoutArrangement,
  ResponsivePreset,
  WindowBoundsInfo,
} from '@wis/shared-types';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Columns2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  GitCompare,
  LayoutGrid,
  Maximize2,
  MonitorSmartphone,
  MoreHorizontal,
  Move,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compareResponsiveAudits } from '../../../responsive-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';

const MAX_SIMULTANEOUS_DEVICES = 8;
let deviceInstanceSeq = 0;

function createDeviceInstanceId(presetId: string): string {
  deviceInstanceSeq += 1;
  return `dev-${presetId}-${deviceInstanceSeq}`;
}

interface ResponsivePanelProps {
  readonly isDark: boolean;
  readonly currentUrl: string;
  readonly presets: readonly ResponsivePreset[];
  readonly selectedPresetId: string;
  readonly secondaryPresetId: string;
  readonly environmentMode: 'real-tab' | 'simulated-frame';
  readonly sideBySide: boolean;
  readonly rotated: boolean;
  readonly simulationHtml: string;
  readonly audit: ResponsiveAuditResult | null;
  readonly secondaryAudit: ResponsiveAuditResult | null;
  readonly currentWindowBounds: WindowBoundsInfo | null;
  readonly originalWindowBounds: WindowBoundsInfo | null;
  readonly resizeFeedback: string | null;
  readonly captureAvailable: boolean;
  readonly onSelectPreset: (id: string) => void;
  readonly onSelectSecondaryPreset: (id: string) => void;
  readonly onChangeEnvironmentMode: (mode: 'real-tab' | 'simulated-frame') => void;
  readonly onToggleSideBySide: (enabled: boolean) => void;
  readonly onToggleRotate: () => void;
  readonly onRunAudit: () => void;
  readonly onRunPresetAudit?: (
    preset: ResponsivePreset,
    mode: 'real-tab' | 'simulated-frame',
  ) => ResponsiveAuditResult;
  readonly onApplyWindowResize: (preset: ResponsivePreset) => Promise<void>;
  readonly onRestoreWindowResize: () => Promise<void>;
  readonly onAddPreset: (name: string, width: number, height: number) => Promise<void>;
  readonly onDeletePreset: (id: string) => Promise<void>;
  readonly onResetPresets: () => Promise<void>;
  readonly onInspectNode: (nodeId: string) => void;
  readonly onCaptureSinglePreset?: (preset: ResponsivePreset) => Promise<void>;
  readonly onCapturePresetComparison: (
    primary: ResponsivePreset,
    secondary: ResponsivePreset,
  ) => Promise<void>;
  readonly onAuditIframeDocument?: (
    doc: Document,
    win: Window,
    preset: ResponsivePreset,
    slot: 'primary' | 'secondary',
  ) => void;
  readonly onOpenFullTab?: () => void;
}

function createInitialWorkspaceDevices(
  presets: readonly ResponsivePreset[],
  selectedPresetId: string,
): readonly ResponsiveDeviceInstance[] {
  const chosenPrimary = presets.find((p) => p.id === selectedPresetId) ?? presets[0];
  const fallbackTablet = presets.find((p) => p.id === 'tablet-768');
  const fallbackDesktop = presets.find((p) => p.id === 'desktop-1440');

  const picked: ResponsivePreset[] = [];
  if (chosenPrimary) picked.push(chosenPrimary);
  if (fallbackTablet && !picked.some((p) => p.id === fallbackTablet.id))
    picked.push(fallbackTablet);
  if (fallbackDesktop && !picked.some((p) => p.id === fallbackDesktop.id)) {
    picked.push(fallbackDesktop);
  }

  let cursorX = 16;
  return picked.map((p, idx) => {
    const inst: ResponsiveDeviceInstance = {
      instanceId: `dev-${p.id}-${idx + 1}`,
      presetId: p.id,
      name: p.name,
      width: p.width,
      height: p.height,
      category: p.category,
      rotated: false,
      zoomPct: 100,
      x: cursorX,
      y: 16,
    };
    cursorX += Math.round(p.width * 0.42) + 32;
    return inst;
  });
}

function formatIssueKindLabel(kind: ResponsiveIssueKind): string {
  switch (kind) {
    case 'horizontal-overflow':
      return 'Overflow';
    case 'out-of-bounds':
      return 'Out of Bounds';
    case 'oversized-image':
      return 'Oversized Image';
    case 'fixed-width-layout':
      return 'Fixed Width';
    case 'text-overflow':
      return 'Text Overflow';
    case 'clipped-text':
      return 'Clipped Text';
    case 'small-touch-target':
      return 'Touch Target';
    case 'flex-wrap-issue':
      return 'Flex Wrap';
    case 'grid-overflow':
      return 'Grid Overflow';
    case 'fixed-sticky-overlap':
      return 'Fixed/Sticky';
  }
}

export function ResponsivePanel({
  isDark,
  currentUrl,
  presets,
  selectedPresetId,
  secondaryPresetId,
  environmentMode,
  sideBySide,
  rotated,
  simulationHtml,
  audit,
  secondaryAudit,
  currentWindowBounds,
  originalWindowBounds,
  resizeFeedback,
  captureAvailable,
  onSelectPreset,
  onSelectSecondaryPreset,
  onChangeEnvironmentMode,
  onToggleSideBySide,
  onToggleRotate,
  onRunAudit,
  onRunPresetAudit,
  onApplyWindowResize,
  onRestoreWindowResize,
  onAddPreset,
  onDeletePreset,
  onResetPresets,
  onInspectNode,
  onCaptureSinglePreset,
  onCapturePresetComparison,
  onAuditIframeDocument,
  onOpenFullTab,
}: ResponsivePanelProps) {
  const tokens = getStudioTokens(isDark);
  const [subTab, setSubTab] = useState<'preview' | 'issues' | 'breakpoints' | 'compare'>('preview');
  const [issueFilter, setIssueFilter] = useState<'all' | ResponsiveIssueKind>('all');
  const [certaintyFilter, setCertaintyFilter] = useState<'all' | ResponsiveIssueCertainty>('all');
  const [scalePct, setScalePct] = useState<number>(46);
  const [arrangement, setArrangement] = useState<ResponsiveLayoutArrangement>(
    sideBySide ? 'side-by-side' : 'side-by-side',
  );
  const [cspBlockedDetected, setCspBlockedDetected] = useState(false);
  const [addDeviceOpen, setAddDeviceOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [addingPreset, setAddingPreset] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customW, setCustomW] = useState('412');
  const [customH, setCustomH] = useState('915');
  const [formError, setFormError] = useState<string | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isCapturingSingle, setIsCapturingSingle] = useState(false);
  const [studioStatusMsg, setStudioStatusMsg] = useState<string | null>(null);

  // Multi-device workspace state with Undo/Redo stacks
  const [devices, setDevices] = useState<readonly ResponsiveDeviceInstance[]>(() =>
    createInitialWorkspaceDevices(presets, selectedPresetId),
  );
  const [primaryInstanceId, setPrimaryInstanceId] = useState<string>(
    () => devices[0]?.instanceId ?? '',
  );
  const [undoStack, setUndoStack] = useState<readonly (readonly ResponsiveDeviceInstance[])[]>([]);
  const [redoStack, setRedoStack] = useState<readonly (readonly ResponsiveDeviceInstance[])[]>([]);

  // Per-device rename / inline dimension edit
  const [editingNameId, setEditingNameId] = useState<string | null>(null);
  const [editingNameDraft, setEditingNameDraft] = useState('');
  const [editingDimsId, setEditingDimsId] = useState<string | null>(null);
  const [editingDimsW, setEditingDimsW] = useState('');
  const [editingDimsH, setEditingDimsH] = useState('');

  // Free canvas pan state
  const [freePan, setFreePan] = useState({ x: 0, y: 0 });
  const panStartRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const primaryIframeRef = useRef<HTMLIFrameElement | null>(null);
  const secondaryIframeRef = useRef<HTMLIFrameElement | null>(null);
  const canvasViewportRef = useRef<HTMLDivElement | null>(null);

  const commitDevices = useCallback(
    (next: readonly ResponsiveDeviceInstance[]) => {
      setUndoStack((prev) => [...prev.slice(-19), devices]);
      setRedoStack([]);
      setDevices(next);
    },
    [devices],
  );

  const handleUndo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-19), devices]);
    setDevices(previous);
  };

  const handleRedo = () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-19), devices]);
    setDevices(next);
  };

  const primaryPreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? presets[0]!,
    [presets, selectedPresetId],
  );
  const secondaryPreset = useMemo(
    () => presets.find((p) => p.id === secondaryPresetId) ?? presets[1] ?? presets[0]!,
    [presets, secondaryPresetId],
  );

  // Ensure primary instance reflects preset selection when changed via top preset strip
  const syncPrimaryToPreset = (preset: ResponsivePreset) => {
    onSelectPreset(preset.id);
    const existingIdx = devices.findIndex((d) => d.instanceId === primaryInstanceId);
    if (existingIdx >= 0) {
      const next = devices.map((d, idx) =>
        idx === existingIdx
          ? {
              ...d,
              presetId: preset.id,
              name: preset.name,
              width: preset.width,
              height: preset.height,
              category: preset.category,
            }
          : d,
      );
      setDevices(next);
    } else if (devices.length === 0) {
      const fresh: ResponsiveDeviceInstance = {
        instanceId: createDeviceInstanceId(preset.id),
        presetId: preset.id,
        name: preset.name,
        width: preset.width,
        height: preset.height,
        category: preset.category,
        rotated,
        zoomPct: 100,
        x: 16,
        y: 16,
      };
      setDevices([fresh]);
      setPrimaryInstanceId(fresh.instanceId);
    }
  };

  const handleAddDeviceToWorkspace = (preset: ResponsivePreset) => {
    if (devices.length >= MAX_SIMULTANEOUS_DEVICES) {
      setStudioStatusMsg(
        `Maximum of ${MAX_SIMULTANEOUS_DEVICES} simultaneous devices reached for performance.`,
      );
      return;
    }
    const maxX = devices.reduce((acc, d) => Math.max(acc, d.x + Math.round(d.width * 0.42)), 0);
    const nextDevice: ResponsiveDeviceInstance = {
      instanceId: createDeviceInstanceId(preset.id),
      presetId: preset.id,
      name: preset.name,
      width: preset.width,
      height: preset.height,
      category: preset.category,
      rotated: false,
      zoomPct: 100,
      x: devices.length === 0 ? 16 : maxX + 28,
      y: 16,
    };
    commitDevices([...devices, nextDevice]);
    setPrimaryInstanceId(nextDevice.instanceId);
    onSelectPreset(preset.id);
    setAddDeviceOpen(false);
    setStudioStatusMsg(null);
  };

  const handleDuplicateDevice = (device: ResponsiveDeviceInstance) => {
    if (devices.length >= MAX_SIMULTANEOUS_DEVICES) {
      setStudioStatusMsg(
        `Maximum of ${MAX_SIMULTANEOUS_DEVICES} simultaneous devices reached for performance.`,
      );
      return;
    }
    const copy: ResponsiveDeviceInstance = {
      ...device,
      instanceId: createDeviceInstanceId(device.presetId),
      name: `${device.name} Copy`,
      x: device.x + 36,
      y: device.y + 24,
    };
    const idx = devices.findIndex((d) => d.instanceId === device.instanceId);
    const next = [...devices];
    next.splice(idx + 1, 0, copy);
    commitDevices(next);
  };

  const handleRemoveDevice = (instanceId: string) => {
    const next = devices.filter((d) => d.instanceId !== instanceId);
    commitDevices(next);
    if (primaryInstanceId === instanceId && next[0]) {
      setPrimaryInstanceId(next[0].instanceId);
      onSelectPreset(next[0].presetId);
    }
  };

  const handleRotateDevice = (instanceId: string) => {
    const next = devices.map((d) =>
      d.instanceId === instanceId ? { ...d, rotated: !d.rotated } : d,
    );
    commitDevices(next);
    if (instanceId === primaryInstanceId) {
      onToggleRotate();
    }
  };

  const handleReorderDevice = (instanceId: string, dir: -1 | 1) => {
    const idx = devices.findIndex((d) => d.instanceId === instanceId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= devices.length) return;
    const next = [...devices];
    const [item] = next.splice(idx, 1);
    if (!item) return;
    next.splice(target, 0, item);
    commitDevices(next);
  };

  const handleSaveRename = (instanceId: string) => {
    const trimmed = editingNameDraft.trim().slice(0, 48);
    if (trimmed) {
      commitDevices(
        devices.map((d) => (d.instanceId === instanceId ? { ...d, name: trimmed } : d)),
      );
    }
    setEditingNameId(null);
  };

  const handleSaveInlineDims = (instanceId: string) => {
    const w = Math.max(240, Math.min(3840, Math.round(Number(editingDimsW) || 0)));
    const h = Math.max(240, Math.min(3840, Math.round(Number(editingDimsH) || 0)));
    if (Number.isFinite(w) && Number.isFinite(h)) {
      commitDevices(
        devices.map((d) =>
          d.instanceId === instanceId ? { ...d, width: w, height: h, rotated: false } : d,
        ),
      );
    }
    setEditingDimsId(null);
  };

  const handleFitWorkspace = () => {
    const boxWidth = canvasViewportRef.current?.clientWidth || 820;
    const widest = devices.reduce((acc, d) => {
      const effW = d.rotated ? d.height : d.width;
      return Math.max(acc, effW);
    }, 1024);
    const count = arrangement === 'side-by-side' ? Math.max(1, Math.min(devices.length, 3)) : 1;
    const computed = Math.round(((boxWidth - 48) / Math.max(320, widest * count)) * 100);
    setScalePct(Math.max(20, Math.min(100, computed || 40)));
    setFreePan({ x: 0, y: 0 });
  };

  const handleResetWorkspace = () => {
    const reset = createInitialWorkspaceDevices(presets, selectedPresetId);
    commitDevices(reset);
    if (reset[0]) {
      setPrimaryInstanceId(reset[0].instanceId);
    }
    setScalePct(42);
    setFreePan({ x: 0, y: 0 });
    setStudioStatusMsg('Workspace restored to default 3-device layout.');
  };

  const effectivePrimaryDevice = useMemo(() => {
    const found = devices.find((d) => d.instanceId === primaryInstanceId) ?? devices[0];
    if (found) {
      const useRotated = found.instanceId === primaryInstanceId ? found.rotated : rotated;
      return {
        id: found.presetId,
        name: found.name,
        width: useRotated ? found.height : found.width,
        height: useRotated ? found.width : found.height,
        category: found.category,
        builtIn: true,
      } satisfies ResponsivePreset;
    }
    return rotated
      ? { ...primaryPreset, width: primaryPreset.height, height: primaryPreset.width }
      : primaryPreset;
  }, [devices, primaryInstanceId, primaryPreset, rotated]);

  const effectiveComparePrimaryPreset = useMemo(
    () =>
      rotated
        ? { ...primaryPreset, width: primaryPreset.height, height: primaryPreset.width }
        : primaryPreset,
    [rotated, primaryPreset],
  );

  const effectiveSecondaryPreset = useMemo(
    () =>
      rotated
        ? { ...secondaryPreset, width: secondaryPreset.height, height: secondaryPreset.width }
        : secondaryPreset,
    [rotated, secondaryPreset],
  );

  const triggerIframeAudit = (
    frameEl: HTMLIFrameElement | null,
    preset: ResponsivePreset,
    slot: 'primary' | 'secondary',
  ) => {
    if (!frameEl || !onAuditIframeDocument) return;
    try {
      const fDoc = frameEl.contentDocument;
      const fWin = frameEl.contentWindow;
      if (fDoc && fWin && fDoc.body) {
        onAuditIframeDocument(fDoc, fWin, preset, slot);
      }
    } catch {
      // Cross-origin frame guard
    }
  };

  useEffect(() => {
    if (environmentMode !== 'simulated-frame') return;
    const timer = window.setTimeout(() => {
      triggerIframeAudit(primaryIframeRef.current, effectivePrimaryDevice, 'primary');
      if (arrangement !== 'grid' && devices.length > 1) {
        triggerIframeAudit(secondaryIframeRef.current, effectiveSecondaryPreset, 'secondary');
      }
    }, 100);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    simulationHtml,
    environmentMode,
    effectivePrimaryDevice.width,
    effectivePrimaryDevice.height,
    devices.length,
    arrangement,
  ]);

  const activeIssues = useMemo(() => {
    const all = audit?.issues ?? [];
    return all.filter((issue) => {
      if (issueFilter !== 'all' && issue.kind !== issueFilter) return false;
      if (certaintyFilter !== 'all' && (issue.certainty ?? 'confirmed') !== certaintyFilter) {
        return false;
      }
      return true;
    });
  }, [audit?.issues, issueFilter, certaintyFilter]);

  const issueCountsByKind = useMemo(() => {
    const counts = new Map<ResponsiveIssueKind, number>();
    for (const issue of audit?.issues ?? []) {
      counts.set(issue.kind, (counts.get(issue.kind) ?? 0) + 1);
    }
    return counts;
  }, [audit?.issues]);

  const compareAudits = useMemo(() => {
    if (onRunPresetAudit && subTab === 'compare') {
      const a = onRunPresetAudit(effectiveComparePrimaryPreset, environmentMode);
      const b = onRunPresetAudit(effectiveSecondaryPreset, environmentMode);
      return { a, b, diff: compareResponsiveAudits(a, b) };
    }
    if (audit && secondaryAudit) {
      return { a: audit, b: secondaryAudit, diff: compareResponsiveAudits(audit, secondaryAudit) };
    }
    return null;
  }, [
    audit,
    secondaryAudit,
    onRunPresetAudit,
    subTab,
    effectiveComparePrimaryPreset,
    effectiveSecondaryPreset,
    environmentMode,
  ]);

  const handleSaveCustomPreset = async () => {
    setFormError(null);
    const trimmed = customName.trim();
    const w = Math.round(Number(customW));
    const h = Math.round(Number(customH));
    if (!trimmed) {
      setFormError('Preset name is required.');
      return;
    }
    if (!Number.isFinite(w) || w < 240 || w > 3840) {
      setFormError('Width must be between 240px and 3840px.');
      return;
    }
    if (!Number.isFinite(h) || h < 240 || h > 3840) {
      setFormError('Height must be between 240px and 3840px.');
      return;
    }
    await onAddPreset(trimmed, w, h);
    const newInst: ResponsiveDeviceInstance = {
      instanceId: createDeviceInstanceId(`custom-${trimmed}`),
      presetId: `custom-${trimmed}`,
      name: trimmed,
      width: w,
      height: h,
      category: w < 640 ? 'mobile' : w < 1024 ? 'tablet' : 'desktop',
      rotated: false,
      zoomPct: 100,
      x: 16,
      y: 16,
    };
    const existingPrimaryIdx = devices.findIndex((d) => d.instanceId === primaryInstanceId);
    if (existingPrimaryIdx >= 0) {
      commitDevices(devices.map((d, i) => (i === existingPrimaryIdx ? newInst : d)));
    } else {
      commitDevices([newInst, ...devices]);
    }
    setPrimaryInstanceId(newInst.instanceId);
    setAddingPreset(false);
    setCustomName('');
  };

  const presetGroups = useMemo(() => {
    const groups: { label: string; items: ResponsivePreset[] }[] = [
      { label: 'Mobile', items: presets.filter((p) => p.category === 'mobile') },
      { label: 'Tablet', items: presets.filter((p) => p.category === 'tablet') },
      { label: 'Laptop', items: presets.filter((p) => p.category === 'laptop') },
      {
        label: 'Desktop & Custom',
        items: presets.filter((p) => p.category === 'desktop' || p.category === 'custom'),
      },
    ];
    return groups.filter((g) => g.items.length > 0);
  }, [presets]);

  return (
    <div data-testid="wis-responsive-panel" className="flex h-full min-h-0 flex-col gap-2">
      {/* Row 1: URL Bar, Environment Mode & Studio Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <div
            data-testid="wis-resp-url-display"
            title={currentUrl}
            className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10.5px] ${tokens.subtleSurface}`}
          >
            <MonitorSmartphone className="h-3.5 w-3.5 shrink-0 text-violet-400" />
            <span className="truncate">{currentUrl}</span>
          </div>
          <button
            type="button"
            data-testid="wis-resp-reload-btn"
            onClick={() => {
              onRunAudit();
              setStudioStatusMsg('Reloaded preview snapshots and layout audit.');
            }}
            title="Reload preview frames & layout audit"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
          >
            <RefreshCw className="h-3 w-3" />
            <span>Reload</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Testing mode"
            className={`inline-flex rounded-md border p-0.5 ${tokens.subtleSurface}`}
          >
            <button
              type="button"
              data-testid="wis-resp-mode-simulated"
              aria-pressed={environmentMode === 'simulated-frame'}
              onClick={() => onChangeEnvironmentMode('simulated-frame')}
              className={`rounded px-2 py-1 text-[10.5px] font-medium transition ${
                environmentMode === 'simulated-frame' ? tokens.pillActive : tokens.textSecondary
              }`}
            >
              Simulated Frames
            </button>
            <button
              type="button"
              data-testid="wis-resp-mode-real"
              aria-pressed={environmentMode === 'real-tab'}
              onClick={() => onChangeEnvironmentMode('real-tab')}
              className={`rounded px-2 py-1 text-[10.5px] font-medium transition ${
                environmentMode === 'real-tab' ? tokens.pillActive : tokens.textSecondary
              }`}
            >
              Resize Browser Window
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: Studio Controls + Sub-view Tabs */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${tokens.cardSurface}`}
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="wis-resp-tab-preview"
            onClick={() => setSubTab('preview')}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
              subTab === 'preview' ? tokens.pillActive : tokens.btn
            }`}
          >
            <Eye className="h-3 w-3" />
            <span>Studio ({devices.length})</span>
          </button>
          <button
            type="button"
            data-testid="wis-resp-tab-issues"
            onClick={() => {
              setSubTab('issues');
              onRunAudit();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
              subTab === 'issues' ? tokens.pillActive : tokens.btn
            }`}
          >
            <AlertTriangle className="h-3 w-3" />
            <span>Audit Issues ({audit?.issues.length ?? 0})</span>
          </button>
          <button
            type="button"
            data-testid="wis-resp-tab-breakpoints"
            onClick={() => {
              setSubTab('breakpoints');
              onRunAudit();
            }}
            className={`rounded border px-2 py-1 text-[10.5px] font-medium ${
              subTab === 'breakpoints' ? tokens.pillActive : tokens.btn
            }`}
          >
            Breakpoints ({audit?.breakpoints.length ?? 0})
          </button>
          <button
            type="button"
            data-testid="wis-resp-tab-compare"
            onClick={() => {
              setSubTab('compare');
              onRunAudit();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
              subTab === 'compare' ? tokens.pillActive : tokens.btn
            }`}
          >
            <GitCompare className="h-3 w-3" />
            <span>Compare 2 Sizes</span>
          </button>
        </div>

        {/* Workspace Actions Bar */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            data-testid="wis-resp-undo"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title="Undo device change"
            className={`rounded border p-1 disabled:opacity-40 ${tokens.btn}`}
          >
            <Undo2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            data-testid="wis-resp-redo"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title="Redo device change"
            className={`rounded border p-1 disabled:opacity-40 ${tokens.btn}`}
          >
            <Redo2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            data-testid="wis-resp-add-device-btn"
            onClick={() => setAddDeviceOpen((o) => !o)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
              addDeviceOpen ? tokens.pillActive : tokens.btn
            }`}
          >
            <Plus className="h-3 w-3" />
            <span>Add device</span>
          </button>

          <button
            type="button"
            data-testid="wis-resp-clear-all"
            disabled={devices.length === 0}
            onClick={() => {
              commitDevices([]);
              setStudioStatusMsg('Cleared workspace devices. Use Undo or + Add device.');
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] disabled:opacity-40 ${tokens.btn}`}
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear all</span>
          </button>

          <div
            role="group"
            aria-label="Workspace arrangement"
            className={`inline-flex rounded border p-0.5 ${tokens.subtleSurface}`}
          >
            <button
              type="button"
              data-testid="wis-resp-arrange-side-by-side"
              onClick={() => {
                setArrangement('side-by-side');
                onToggleSideBySide(true);
              }}
              title="Side-by-Side"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
                arrangement === 'side-by-side' ? tokens.pillActive : tokens.textSecondary
              }`}
            >
              <Columns2 className="h-3 w-3" />
              <span>Side</span>
            </button>
            <button
              type="button"
              data-testid="wis-resp-arrange-grid"
              onClick={() => {
                setArrangement('grid');
                onToggleSideBySide(false);
              }}
              title="Grid"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
                arrangement === 'grid' ? tokens.pillActive : tokens.textSecondary
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              data-testid="wis-resp-arrange-free"
              onClick={() => setArrangement('free')}
              title="Free Pan & Drag Canvas"
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] ${
                arrangement === 'free' ? tokens.pillActive : tokens.textSecondary
              }`}
            >
              <Move className="h-3 w-3" />
              <span>Free</span>
            </button>
          </div>

          <div
            className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 ${tokens.subtleSurface}`}
          >
            <button
              type="button"
              data-testid="wis-resp-zoom-out"
              onClick={() => setScalePct((z) => Math.max(20, z - 8))}
              title="Zoom out"
              className={`rounded p-0.5 ${tokens.iconBtn}`}
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span data-testid="wis-resp-zoom-label" className="px-1 font-mono text-[10px]">
              {scalePct}%
            </span>
            <button
              type="button"
              data-testid="wis-resp-zoom-in"
              onClick={() => setScalePct((z) => Math.min(120, z + 8))}
              title="Zoom in"
              className={`rounded p-0.5 ${tokens.iconBtn}`}
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              data-testid="wis-resp-zoom-fit"
              onClick={handleFitWorkspace}
              title="Fit devices to workspace"
              className={`rounded px-1 text-[10px] font-medium ${tokens.iconBtn}`}
            >
              Fit
            </button>
          </div>

          <button
            type="button"
            data-testid="wis-resp-rotate"
            onClick={() => handleRotateDevice(primaryInstanceId || devices[0]?.instanceId || '')}
            title="Rotate primary viewport"
            className={`rounded border p-1 ${tokens.btn}`}
          >
            <RotateCw className="h-3 w-3" />
          </button>

          <button
            type="button"
            data-testid="wis-resp-reset-workspace"
            onClick={handleResetWorkspace}
            title="Reset workspace layout"
            className={`rounded border p-1 ${tokens.btn}`}
          >
            <RotateCcw className="h-3 w-3" />
          </button>

          {onOpenFullTab && (
            <button
              type="button"
              data-testid="wis-resp-open-full-tab"
              onClick={onOpenFullTab}
              title="Open full-window Responsive Studio tab (immune to host CSP)"
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
            >
              <ExternalLink className="h-3 w-3" />
              <span>Full Tab</span>
            </button>
          )}

          <button
            type="button"
            data-testid="wis-resp-screenshot"
            disabled={!captureAvailable || isCapturingSingle}
            onClick={() => {
              if (!onCaptureSinglePreset) return;
              setIsCapturingSingle(true);
              void onCaptureSinglePreset(effectivePrimaryDevice).finally(() =>
                setIsCapturingSingle(false),
              );
            }}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-semibold disabled:opacity-50 ${tokens.btnPrimary}`}
          >
            <Camera className="h-3 w-3" />
            <span>{isCapturingSingle ? 'Capturing…' : 'Screenshot'}</span>
          </button>

          <button
            type="button"
            data-testid="wis-resp-more-menu"
            onClick={() => setMoreMenuOpen((m) => !m)}
            title="More studio actions"
            className={`rounded border p-1 ${moreMenuOpen ? tokens.pillActive : tokens.btn}`}
          >
            <MoreHorizontal className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Add Device Categorized Picker Drawer */}
      {addDeviceOpen && (
        <div
          data-testid="wis-resp-add-device-drawer"
          className={`space-y-2 rounded-lg border p-2.5 text-[11px] ${tokens.cardSurface}`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Add Simultaneous Device Frame</span>
            <span className={`text-[10px] ${tokens.textMuted}`}>
              {devices.length}/{MAX_SIMULTANEOUS_DEVICES} active
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {presetGroups.map((group) => (
              <div key={group.label} className={`rounded border p-2 ${tokens.subtleSurface}`}>
                <div className={`mb-1 text-[10px] font-semibold uppercase ${tokens.textMuted}`}>
                  {group.label}
                </div>
                <div className="flex flex-wrap gap-1">
                  {group.items.map((p) => (
                    <button
                      key={`add-${p.id}`}
                      type="button"
                      data-testid={`wis-resp-add-card-${p.id}`}
                      onClick={() => handleAddDeviceToWorkspace(p)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] ${tokens.btn}`}
                    >
                      + {p.name} ({p.width}×{p.height})
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* More Studio Actions Drawer */}
      {moreMenuOpen && (
        <div
          data-testid="wis-resp-more-drawer"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[10.5px] ${tokens.subtleSurface}`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const trio = ['iphone-14', 'tablet-768', 'desktop-1440']
                  .map((id) => presets.find((p) => p.id === id))
                  .filter((p): p is ResponsivePreset => Boolean(p));
                commitDevices(
                  trio.map((p, i) => ({
                    instanceId: createDeviceInstanceId(p.id),
                    presetId: p.id,
                    name: p.name,
                    width: p.width,
                    height: p.height,
                    category: p.category,
                    rotated: false,
                    zoomPct: 100,
                    x: 16 + i * 320,
                    y: 16,
                  })),
                );
                setMoreMenuOpen(false);
              }}
              className={`rounded border px-2 py-1 ${tokens.btn}`}
            >
              Load Core Trio (Mobile + Tablet + Desktop)
            </button>
            <button
              type="button"
              onClick={() => {
                void onResetPresets();
                setMoreMenuOpen(false);
              }}
              className={`rounded border px-2 py-1 ${tokens.btn}`}
            >
              Reset Built-in Presets
            </button>
            <button
              type="button"
              onClick={() => {
                onRunAudit();
                setMoreMenuOpen(false);
              }}
              className={`rounded border px-2 py-1 ${tokens.btn}`}
            >
              Re-scan Layout Issues
            </button>
          </div>
          <span className={tokens.textMuted}>
            Max {MAX_SIMULTANEOUS_DEVICES} concurrent simulation frames
          </span>
        </div>
      )}

      {/* Single-Row Scrollable Quick Preset Strip */}
      <div className="wis-dock-scroll flex items-center gap-1 overflow-x-auto pb-0.5">
        {presets.map((preset) => {
          const active = preset.id === selectedPresetId;
          return (
            <div key={preset.id} className="inline-flex shrink-0 items-center">
              <button
                type="button"
                data-testid={`wis-resp-preset-${preset.id}`}
                onClick={() => syncPrimaryToPreset(preset)}
                className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition ${
                  active ? tokens.pillActive : tokens.btn
                }`}
              >
                {preset.name} ({preset.width}×{preset.height})
              </button>
              {!preset.builtIn && (
                <button
                  type="button"
                  aria-label={`Delete ${preset.name}`}
                  onClick={() => void onDeletePreset(preset.id)}
                  className="ml-0.5 rounded p-0.5 text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          data-testid="wis-resp-add-preset-toggle"
          onClick={() => setAddingPreset((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${tokens.btn}`}
        >
          <Plus className="h-3 w-3" />
          <span>Custom</span>
        </button>
      </div>

      {/* Add Custom Preset Form */}
      {addingPreset && (
        <div
          data-testid="wis-resp-add-preset-form"
          className={`flex flex-wrap items-end gap-2 rounded-lg border p-2 text-[11px] ${tokens.cardSurface}`}
        >
          <label className="flex-1">
            <span className={`block text-[10px] ${tokens.textMuted}`}>Name</span>
            <input
              type="text"
              data-testid="wis-resp-custom-name"
              placeholder="e.g. Fold Unfolded"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
          </label>
          <label className="w-20">
            <span className={`block text-[10px] ${tokens.textMuted}`}>Width</span>
            <input
              type="number"
              data-testid="wis-resp-custom-width"
              value={customW}
              onChange={(e) => setCustomW(e.target.value)}
              className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
          </label>
          <label className="w-20">
            <span className={`block text-[10px] ${tokens.textMuted}`}>Height</span>
            <input
              type="number"
              data-testid="wis-resp-custom-height"
              value={customH}
              onChange={(e) => setCustomH(e.target.value)}
              className={`mt-0.5 w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
          </label>
          <button
            type="button"
            data-testid="wis-resp-custom-save"
            onClick={() => void handleSaveCustomPreset()}
            className={`rounded px-2.5 py-1 text-[11px] font-medium ${tokens.btnPrimary}`}
          >
            Save Preset
          </button>
          {formError && <div className="w-full text-[10px] text-rose-400">{formError}</div>}
        </div>
      )}

      {/* Compact Contextual Status (only prominent in real-tab resize mode or if CSP blocked srcdoc) */}
      {environmentMode === 'real-tab' && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10.5px] ${tokens.subtleSurface}`}
        >
          <span>
            <strong>Resize Browser Window:</strong> Resizes the real Chromium window via{' '}
            <code>chrome.windows.update</code>
            {resizeFeedback ? ` — ${resizeFeedback}` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="wis-resp-apply-window"
              onClick={() => void onApplyWindowResize(effectivePrimaryDevice)}
              className={`rounded px-2 py-0.5 text-[10px] font-semibold ${tokens.btnPrimary}`}
            >
              Resize Tab ({effectivePrimaryDevice.width}×{effectivePrimaryDevice.height})
            </button>
            {originalWindowBounds && (
              <button
                type="button"
                data-testid="wis-resp-restore-window"
                onClick={() => void onRestoreWindowResize()}
                className={`rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
              >
                Restore ({originalWindowBounds.width}×{originalWindowBounds.height})
              </button>
            )}
          </div>
        </div>
      )}

      {environmentMode === 'simulated-frame' && cspBlockedDetected && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[10.5px] ${tokens.bannerWarning}`}
        >
          <span>
            This site&apos;s Content Security Policy blocked in-page preview frames. Open the
            dedicated Full Tab Studio to render cleanly without host CSP restrictions.
          </span>
          <div className="flex items-center gap-1.5">
            {onOpenFullTab && (
              <button
                type="button"
                onClick={onOpenFullTab}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 text-[10px] font-semibold ${tokens.btnPrimary}`}
              >
                <ExternalLink className="h-3 w-3" /> Open Full Tab Studio
              </button>
            )}
            <button
              type="button"
              onClick={() => onChangeEnvironmentMode('real-tab')}
              className={`rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
            >
              Resize Browser Window
            </button>
          </div>
        </div>
      )}

      {studioStatusMsg && (
        <div
          className={`flex items-center justify-between rounded border px-2.5 py-1 text-[10px] ${tokens.subtleSurface}`}
        >
          <span>{studioStatusMsg}</span>
          <button
            type="button"
            onClick={() => setStudioStatusMsg(null)}
            className="text-violet-400 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* MAIN BODY VIEWS */}
      {subTab === 'preview' && (
        <div
          ref={canvasViewportRef}
          data-testid="wis-resp-workspace-canvas"
          onPointerDown={(e) => {
            if (arrangement !== 'free') return;
            if ((e.target as HTMLElement).closest('button, input, iframe')) return;
            panStartRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              originX: freePan.x,
              originY: freePan.y,
            };
          }}
          onPointerMove={(e) => {
            if (!panStartRef.current) return;
            setFreePan({
              x: panStartRef.current.originX + (e.clientX - panStartRef.current.startX),
              y: panStartRef.current.originY + (e.clientY - panStartRef.current.startY),
            });
          }}
          onPointerUp={() => {
            panStartRef.current = null;
          }}
          className={`min-h-0 flex-1 overflow-auto rounded-xl border p-3 ${
            arrangement === 'free' ? 'cursor-grab active:cursor-grabbing' : ''
          } ${isDark ? 'border-zinc-800 bg-zinc-950/85' : 'border-zinc-200 bg-zinc-100/90'}`}
        >
          {environmentMode === 'real-tab' ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              <div className={`rounded-lg border p-3 ${tokens.cardSurface}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">
                      Active Target: {effectivePrimaryDevice.name} ({effectivePrimaryDevice.width}×
                      {effectivePrimaryDevice.height})
                    </div>
                    <div className={`text-[11px] ${tokens.textSecondary}`}>
                      Current Browser Window:{' '}
                      {currentWindowBounds
                        ? `${currentWindowBounds.width}×${currentWindowBounds.height} (${currentWindowBounds.state})`
                        : 'Querying window bounds…'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void onApplyWindowResize(effectivePrimaryDevice)}
                      className={`rounded px-3 py-1.5 text-[11px] font-semibold ${tokens.btnPrimary}`}
                    >
                      Apply {effectivePrimaryDevice.width}×{effectivePrimaryDevice.height}
                    </button>
                    {originalWindowBounds && (
                      <button
                        type="button"
                        onClick={() => void onRestoreWindowResize()}
                        className={`rounded border px-2.5 py-1.5 text-[11px] ${tokens.btn}`}
                      >
                        Restore {originalWindowBounds.width}×{originalWindowBounds.height}
                      </button>
                    )}
                  </div>
                </div>
                {audit && (
                  <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                    <div className={`rounded border p-2 ${tokens.subtleSurface}`}>
                      <div className={tokens.textMuted}>Measured Viewport</div>
                      <div className="font-mono font-semibold">
                        {audit.measuredWidth}×{audit.measuredHeight}px
                      </div>
                    </div>
                    <div className={`rounded border p-2 ${tokens.subtleSurface}`}>
                      <div className={tokens.textMuted}>Scroll Overflow</div>
                      <div className="font-mono font-semibold">
                        {audit.hasHorizontalOverflow ? `+${audit.horizontalOverflowPx}px` : '0px'}
                      </div>
                    </div>
                    <div className={`rounded border p-2 ${tokens.subtleSurface}`}>
                      <div className={tokens.textMuted}>Detected Issues</div>
                      <div className="font-mono font-semibold">{audit.issues.length}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : devices.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-12 text-center">
              <div className={`text-xs ${tokens.textMuted}`}>
                No device frames in workspace. Add a device or reset the default trio.
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAddDeviceOpen(true)}
                  className={`rounded px-3 py-1.5 text-xs font-medium ${tokens.btnPrimary}`}
                >
                  + Add Device
                </button>
                <button
                  type="button"
                  onClick={handleResetWorkspace}
                  className={`rounded border px-3 py-1.5 text-xs ${tokens.btn}`}
                >
                  Restore Default Trio
                </button>
              </div>
            </div>
          ) : (
            <div
              style={
                arrangement === 'free'
                  ? {
                      position: 'relative',
                      minWidth: '1600px',
                      minHeight: '900px',
                      transform: `translate(${freePan.x}px, ${freePan.y}px)`,
                    }
                  : undefined
              }
              className={
                arrangement === 'side-by-side'
                  ? 'flex min-w-max items-start gap-4 pb-2'
                  : arrangement === 'grid'
                    ? 'flex flex-wrap items-start justify-center gap-4 pb-2'
                    : ''
              }
            >
              {devices.map((device, index) => {
                const isPrimary = device.instanceId === primaryInstanceId || index === 0;
                const effWidth = device.rotated ? device.height : device.width;
                const effHeight = device.rotated ? device.width : device.height;
                const effectiveScale = Math.max(
                  0.18,
                  Math.min(1.2, (scalePct * device.zoomPct) / 10_000),
                );
                const scaledW = Math.round(effWidth * effectiveScale);
                const scaledH = Math.round(effHeight * effectiveScale);
                const presetObj: ResponsivePreset = {
                  id: device.presetId,
                  name: device.name,
                  width: effWidth,
                  height: effHeight,
                  category: device.category,
                  builtIn: true,
                };

                return (
                  <div
                    key={device.instanceId}
                    data-testid={`wis-resp-device-card-${index}`}
                    style={
                      arrangement === 'free'
                        ? { position: 'absolute', left: `${device.x}px`, top: `${device.y}px` }
                        : undefined
                    }
                    className="group flex shrink-0 flex-col items-center gap-1.5"
                  >
                    {/* Sleek Minimal Device Label Row Above Bezel */}
                    <div
                      style={{ width: `${Math.max(scaledW + 18, 184)}px` }}
                      className="flex flex-wrap items-center justify-between gap-1 px-1 text-[10.5px]"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {editingNameId === device.instanceId ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={editingNameDraft}
                              onChange={(e) => setEditingNameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveRename(device.instanceId);
                                if (e.key === 'Escape') setEditingNameId(null);
                              }}
                              className={`w-28 rounded border px-1.5 py-0.5 text-[10.5px] ${tokens.input}`}
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveRename(device.instanceId)}
                              className="text-emerald-400"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPrimaryInstanceId(device.instanceId);
                              onSelectPreset(device.presetId);
                            }}
                            className={`truncate font-semibold ${tokens.hoverAccentText} ${tokens.focusRing}`}
                            title="Set as primary audit device"
                          >
                            {device.name}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setEditingNameId(device.instanceId);
                            setEditingNameDraft(device.name);
                          }}
                          title="Rename device"
                          className={`rounded p-0.5 ${tokens.iconBtn}`}
                        >
                          <Edit3 className="h-2.5 w-2.5" />
                        </button>

                        {editingDimsId === device.instanceId ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              value={editingDimsW}
                              onChange={(e) => setEditingDimsW(e.target.value)}
                              className={`w-12 rounded border px-1 py-0.5 font-mono text-[10px] ${tokens.input}`}
                            />
                            <span>×</span>
                            <input
                              type="number"
                              value={editingDimsH}
                              onChange={(e) => setEditingDimsH(e.target.value)}
                              className={`w-12 rounded border px-1 py-0.5 font-mono text-[10px] ${tokens.input}`}
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveInlineDims(device.instanceId)}
                              className="text-emerald-400"
                            >
                              <Check className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDimsId(device.instanceId);
                              setEditingDimsW(String(device.width));
                              setEditingDimsH(String(device.height));
                            }}
                            title="Edit dimensions"
                            className={`rounded px-1 font-mono text-[10px] ${tokens.textMuted} ${tokens.hoverAccentText} ${tokens.focusRing}`}
                          >
                            ({effWidth}×{effHeight})
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleReorderDevice(device.instanceId, -1)}
                          disabled={index === 0}
                          title="Move left"
                          className={`rounded p-0.5 disabled:opacity-30 ${tokens.iconBtn}`}
                        >
                          <ArrowLeft className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReorderDevice(device.instanceId, 1)}
                          disabled={index === devices.length - 1}
                          title="Move right"
                          className={`rounded p-0.5 disabled:opacity-30 ${tokens.iconBtn}`}
                        >
                          <ArrowRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRotateDevice(device.instanceId)}
                          title="Rotate frame"
                          className={`rounded p-0.5 ${tokens.iconBtn}`}
                        >
                          <RotateCw className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateDevice(device)}
                          title="Duplicate device"
                          className={`rounded p-0.5 ${tokens.iconBtn}`}
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        {captureAvailable && onCaptureSinglePreset && (
                          <button
                            type="button"
                            onClick={() => void onCaptureSinglePreset(presetObj)}
                            title="Capture real tab at this viewport"
                            className={`rounded p-0.5 ${tokens.iconBtn}`}
                          >
                            <Camera className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveDevice(device.instanceId)}
                          title="Remove device"
                          className="rounded p-0.5 text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* Realistic Hardware Device Bezel & True Aspect-Ratio Scaled Frame */}
                    <div
                      className={`flex w-fit flex-col items-center transition ${
                        isPrimary ? 'ring-1 ring-violet-500/70' : ''
                      } ${
                        device.category === 'mobile'
                          ? 'rounded-[28px] border border-white/15 bg-[#0c0c10] px-2 pt-2.5 pb-2 shadow-2xl'
                          : device.category === 'tablet'
                            ? 'rounded-[20px] border border-white/15 bg-[#0c0c10] p-2.5 shadow-2xl'
                            : 'rounded-t-2xl rounded-b-md border border-white/15 bg-[#0c0c10] px-2 pt-2 pb-2 shadow-2xl'
                      }`}
                    >
                      {device.category === 'mobile' && (
                        <div
                          className="mb-2 h-2.5 w-12 rounded-full border border-white/10 bg-black"
                          aria-hidden="true"
                        />
                      )}
                      {(device.category === 'laptop' ||
                        device.category === 'desktop' ||
                        device.category === 'custom') && (
                        <div
                          className="mb-1.5 flex w-full items-center gap-1.5 px-1"
                          aria-hidden="true"
                        >
                          <span className="h-2 w-2 rounded-full bg-[#ff5f57]" />
                          <span className="h-2 w-2 rounded-full bg-[#febc2e]" />
                          <span className="h-2 w-2 rounded-full bg-[#28c840]" />
                        </div>
                      )}
                      <div
                        style={{ width: `${scaledW}px`, height: `${scaledH}px` }}
                        className={`relative overflow-hidden border shadow-inner ${
                          device.category === 'mobile'
                            ? 'rounded-[20px]'
                            : device.category === 'tablet'
                              ? 'rounded-xl'
                              : 'rounded'
                        } ${isDark ? 'border-white/10 bg-zinc-950' : 'border-zinc-300 bg-zinc-100'}`}
                      >
                        <iframe
                          ref={
                            isPrimary
                              ? primaryIframeRef
                              : index === 1
                                ? secondaryIframeRef
                                : undefined
                          }
                          data-testid={
                            isPrimary
                              ? 'wis-resp-iframe-primary'
                              : `wis-resp-iframe-${device.instanceId}`
                          }
                          title={`Simulated preview frame ${device.name} (${effWidth}×${effHeight})`}
                          sandbox="allow-same-origin"
                          srcDoc={simulationHtml}
                          onLoad={(e) => {
                            try {
                              const bodyHtml =
                                e.currentTarget.contentDocument?.body?.innerHTML?.trim() ?? '';
                              if (simulationHtml.length > 200 && bodyHtml.length === 0) {
                                setCspBlockedDetected(true);
                              } else if (bodyHtml.length > 0) {
                                setCspBlockedDetected(false);
                              }
                            } catch {
                              // cross-origin or blocked frame
                              if (simulationHtml.length > 200) {
                                setCspBlockedDetected(true);
                              }
                            }
                            if (isPrimary) {
                              triggerIframeAudit(e.currentTarget, presetObj, 'primary');
                            } else if (index === 1) {
                              triggerIframeAudit(e.currentTarget, presetObj, 'secondary');
                            }
                          }}
                          style={{
                            width: `${effWidth}px`,
                            height: `${effHeight}px`,
                            transform: `scale(${effectiveScale})`,
                            transformOrigin: 'top left',
                          }}
                          className="border-0 bg-transparent"
                        />
                      </div>
                      {device.category === 'mobile' && (
                        <div
                          className="mt-2 h-1 w-14 rounded-full bg-white/25"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    {(device.category === 'laptop' || device.category === 'desktop') && (
                      <div
                        style={{ width: `${scaledW + 30}px` }}
                        className="self-center h-2 rounded-b-xl border border-t-0 border-white/15 bg-gradient-to-b from-zinc-700/70 to-zinc-900"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ISSUES TAB */}
      {subTab === 'issues' && (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {audit && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  data-testid="wis-resp-overflow-badge"
                  className={`rounded-md border px-2 py-0.5 font-medium ${
                    audit.hasHorizontalOverflow ? tokens.bannerError : tokens.bannerSuccess
                  }`}
                >
                  {audit.hasHorizontalOverflow
                    ? `Overflow +${audit.horizontalOverflowPx}px`
                    : 'No Horizontal Overflow'}
                </span>
                <span className={tokens.textMuted}>
                  Target: {audit.preset.name} ({audit.measuredWidth}×{audit.measuredHeight}px) ·
                  Doc: {audit.documentScrollWidth}×{audit.documentScrollHeight}px
                </span>
              </div>

              <button
                type="button"
                onClick={onRunAudit}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
              >
                <RefreshCw className="h-3 w-3" />
                <span>Re-scan</span>
              </button>
            </div>
          )}

          {/* Certainty + Issue Kind Filters */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(['all', 'confirmed', 'heuristic'] as const).map((cert) => (
                <button
                  key={cert}
                  type="button"
                  onClick={() => setCertaintyFilter(cert)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium capitalize ${
                    certaintyFilter === cert ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {cert === 'all' ? 'All Certainties' : cert}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  'all',
                  'horizontal-overflow',
                  'out-of-bounds',
                  'oversized-image',
                  'fixed-width-layout',
                  'text-overflow',
                  'clipped-text',
                  'flex-wrap-issue',
                  'grid-overflow',
                  'fixed-sticky-overlap',
                  'small-touch-target',
                ] as const
              ).map((kind) => {
                const count =
                  kind === 'all' ? (audit?.issues.length ?? 0) : (issueCountsByKind.get(kind) ?? 0);
                if (kind !== 'all' && count === 0) return null;
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => setIssueFilter(kind)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${
                      issueFilter === kind ? tokens.pillActive : tokens.btn
                    }`}
                  >
                    {kind === 'all' ? 'All Kinds' : formatIssueKindLabel(kind)} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          {activeIssues.length === 0 ? (
            <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
              No responsive layout issues matched the active filters at{' '}
              {effectivePrimaryDevice.width}×{effectivePrimaryDevice.height}px.
            </div>
          ) : (
            activeIssues.map((issue) => (
              <div
                key={issue.id}
                data-testid={`wis-resp-issue-${issue.kind}`}
                className={`rounded-lg border p-2.5 text-[11px] ${tokens.cardSurface}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${
                          issue.severity === 'error'
                            ? tokens.bannerError
                            : issue.severity === 'warning'
                              ? tokens.bannerWarning
                              : isDark
                                ? 'border-sky-500/40 bg-sky-500/20 text-sky-300'
                                : 'border-sky-300 bg-sky-50 text-sky-700'
                        }`}
                      >
                        {formatIssueKindLabel(issue.kind)}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                          (issue.certainty ?? 'confirmed') === 'confirmed'
                            ? tokens.bannerSuccess
                            : tokens.bannerWarning
                        }`}
                      >
                        {(issue.certainty ?? 'confirmed') === 'confirmed'
                          ? 'Confirmed Geometry'
                          : 'Heuristic Risk'}
                      </span>
                      <span className="truncate font-mono text-[10.5px] font-semibold">
                        {issue.label}
                      </span>
                    </div>
                    <div className={`mt-1 text-[10.5px] ${tokens.textSecondary}`}>
                      {issue.detail}
                    </div>
                    {issue.suggestedFix && (
                      <div className={`mt-1 rounded px-2 py-1 text-[10px] ${tokens.badgeAccent}`}>
                        <strong>Suggested fix:</strong> {issue.suggestedFix}
                      </div>
                    )}
                    <div className={`mt-1 truncate font-mono text-[10px] ${tokens.textMuted}`}>
                      {issue.selector}
                    </div>
                  </div>
                  {environmentMode === 'real-tab' && (
                    <button
                      type="button"
                      onClick={() => onInspectNode(issue.nodeId)}
                      className={`shrink-0 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                    >
                      Inspect
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* BREAKPOINTS TAB */}
      {subTab === 'breakpoints' && (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {audit?.unreadableCrossOriginCount !== undefined &&
            audit.unreadableCrossOriginCount > 0 && (
              <div
                className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${tokens.bannerWarning}`}
              >
                {audit.unreadableCrossOriginCount} cross-origin stylesheet(s) could not be read due
                to CORS restrictions; listed rules reflect accessible stylesheets only.
              </div>
            )}

          {!audit || audit.breakpoints.length === 0 ? (
            <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
              No CSS @media width rules detected across accessible stylesheets.
            </div>
          ) : (
            <>
              <div className={`rounded-lg border px-2.5 py-2 text-[11px] ${tokens.subtleSurface}`}>
                Showing <strong>{audit.breakpoints.length}</strong> unique width queries · Active at{' '}
                <strong>{effectivePrimaryDevice.width}px</strong>:{' '}
                <strong className={tokens.textSuccess}>
                  {audit.breakpoints.filter((b) => b.activeAtPreset).length}
                </strong>
              </div>
              {audit.breakpoints.map((bp) => (
                <div
                  key={bp.rawQuery}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[11px] ${tokens.cardSurface}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono font-semibold">{bp.rawQuery}</div>
                    <div className={`text-[10px] ${tokens.textMuted}`}>
                      {bp.ruleCount} rule{bp.ruleCount === 1 ? '' : 's'}
                      {bp.minWidthPx !== null ? ` · min ${bp.minWidthPx}px` : ''}
                      {bp.maxWidthPx !== null ? ` · max ${bp.maxWidthPx}px` : ''}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-medium ${
                      bp.activeAtPreset ? tokens.bannerSuccess : tokens.subtleSurface
                    }`}
                  >
                    {bp.activeAtPreset
                      ? `Active at ${effectivePrimaryDevice.width}px`
                      : `Inactive at ${effectivePrimaryDevice.width}px`}
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* COMPARE TWO SIZES TAB */}
      {subTab === 'compare' && (
        <div
          data-testid="wis-resp-compare-view"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5 text-[11px]"
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5">
                <span className={tokens.textMuted}>Baseline A:</span>
                <select
                  aria-label="Baseline viewport size"
                  data-testid="wis-resp-compare-primary-select"
                  value={primaryPreset.id}
                  onChange={(e) => onSelectPreset(e.target.value)}
                  className={`rounded border px-2 py-1 text-[11px] ${tokens.input}`}
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.width}×{p.height})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span className={tokens.textMuted}>Candidate B:</span>
                <select
                  aria-label="Comparison viewport size"
                  data-testid="wis-resp-compare-secondary-select"
                  value={secondaryPreset.id}
                  onChange={(e) => onSelectSecondaryPreset(e.target.value)}
                  className={`rounded border px-2 py-1 text-[11px] ${tokens.input}`}
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.width}×{p.height})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {captureAvailable && (
              <button
                type="button"
                data-testid="wis-resp-compare-capture-btn"
                disabled={isCapturing}
                onClick={() => {
                  setIsCapturing(true);
                  void onCapturePresetComparison(
                    effectiveComparePrimaryPreset,
                    effectiveSecondaryPreset,
                  ).finally(() => setIsCapturing(false));
                }}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[10.5px] font-semibold disabled:opacity-50 ${tokens.btnPrimary}`}
              >
                <Maximize2 className="h-3 w-3" />
                <span>{isCapturing ? 'Capturing…' : 'Capture & Open Visual Diff'}</span>
              </button>
            )}
          </div>

          {compareAudits && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Width Delta</div>
                  <div className="font-mono text-xs font-semibold">
                    {compareAudits.diff.widthDelta > 0
                      ? `+${compareAudits.diff.widthDelta}px`
                      : `${compareAudits.diff.widthDelta}px`}
                  </div>
                </div>
                <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Overflow Delta</div>
                  <div className="font-mono text-xs font-semibold">
                    {compareAudits.diff.overflowDeltaPx > 0
                      ? `+${compareAudits.diff.overflowDeltaPx}px`
                      : `${compareAudits.diff.overflowDeltaPx}px`}
                  </div>
                </div>
                <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>New Issues at B</div>
                  <div className={`font-mono text-xs font-semibold ${tokens.textDanger}`}>
                    +{compareAudits.diff.introducedIssues.length}
                  </div>
                </div>
                <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Resolved at B</div>
                  <div className={`font-mono text-xs font-semibold ${tokens.textSuccess}`}>
                    -{compareAudits.diff.resolvedIssues.length}
                  </div>
                </div>
              </div>

              {compareAudits.diff.introducedIssues.length > 0 && (
                <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                  <div className={`mb-1 font-semibold ${tokens.textDanger}`}>
                    Issues Introduced at {effectiveSecondaryPreset.name}
                  </div>
                  <div className="space-y-1">
                    {compareAudits.diff.introducedIssues.slice(0, 12).map((iss) => (
                      <div
                        key={iss.id}
                        className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}
                      >
                        <span className="font-semibold">{formatIssueKindLabel(iss.kind)}:</span>{' '}
                        {iss.label} — {iss.detail}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {compareAudits.diff.resolvedIssues.length > 0 && (
                <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                  <div className={`mb-1 font-semibold ${tokens.textSuccess}`}>
                    Issues Resolved at {effectiveSecondaryPreset.name}
                  </div>
                  <div className="space-y-1">
                    {compareAudits.diff.resolvedIssues.slice(0, 12).map((iss) => (
                      <div
                        key={iss.id}
                        className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}
                      >
                        <span className="font-semibold">{formatIssueKindLabel(iss.kind)}:</span>{' '}
                        {iss.label} — {iss.detail}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
