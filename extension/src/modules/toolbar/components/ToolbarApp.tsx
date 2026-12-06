import type {
  ColorExtractionResult,
  DomTreeSnapshot,
  EditHistoryStatus,
  ElementInspection,
  LayoutScanResult,
  MeasurementSnapshot,
  StudioSettings,
  StudioStateSnapshot,
  ToolDefinition,
  ToolId,
  ToolbarPosition,
  ToolbarUiState,
  TypographyExtractionResult,
} from '@wis/shared-types';
import { ADDITIONAL_TOOLS, MAIN_TOOLS, getToolById } from '@wis/shared-utils';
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
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { EditManagerPort } from '../../editing-engine/index.js';
import type { InspectionServicePort } from '../../inspection-engine/index.js';
import { useDrag } from '../hooks/useDrag.js';
import { PlannedToolCard } from './PlannedToolCard.js';
import { SettingsView } from './SettingsView.js';
import { ToolIcon } from './ToolIcon.js';
import { ColorsPanel } from './panels/ColorsPanel.js';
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
}

interface ToolbarAppProps {
  readonly initialSnapshot: StudioStateSnapshot;
  readonly bridge: ToolbarBridge;
  readonly inspection: InspectionServicePort;
  readonly editManager: EditManagerPort;
  readonly onRequestClose: () => void;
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

  const isDark = settings.theme === 'dark';
  const moreExpanded = uiState.moreExpanded ?? settings.defaultExpandedMore;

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

  const { containerRef, position, dragHandlers, resetPosition } = useDrag({
    initialPosition: uiState.position,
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

  const activateToolWorkflow = useCallback(
    (toolId: ToolId | null) => {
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
      }
    },
    [inspection],
  );

  // Sync external picker mode on initial mount if persisted active tool uses picker
  useEffect(() => {
    if (
      initialSnapshot.uiState.activeTool === 'inspect' ||
      initialSnapshot.uiState.activeTool === 'edit-text'
    ) {
      inspection.setPickerMode('inspect');
    } else if (initialSnapshot.uiState.activeTool === 'measure') {
      inspection.setPickerMode('measure-primary');
    }
  }, [initialSnapshot.uiState.activeTool, inspection]);

  const handleSelectTool = useCallback(
    (toolId: ToolId) => {
      setSettingsOpen(false);
      const nextActive = uiState.activeTool === toolId ? null : toolId;
      activateToolWorkflow(nextActive);
      void handleUpdateUi({ activeTool: nextActive });
    },
    [activateToolWorkflow, handleUpdateUi, uiState.activeTool],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspection.getPickerMode() !== 'idle') {
        return;
      }
      if (settingsOpen) {
        event.stopPropagation();
        setSettingsOpen(false);
        return;
      }
      if (uiState.activeTool) {
        event.stopPropagation();
        activateToolWorkflow(null);
        void handleUpdateUi({ activeTool: null });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activateToolWorkflow, handleUpdateUi, inspection, settingsOpen, uiState.activeTool]);

  const activeTool: ToolDefinition | null = uiState.activeTool
    ? getToolById(uiState.activeTool)
    : null;

  const shellSurface = isDark
    ? 'bg-[#0c0d12]/95 text-zinc-100 border-zinc-800/90 shadow-[0_18px_48px_rgba(0,0,0,0.68)]'
    : 'bg-white/95 text-zinc-900 border-zinc-200 shadow-[0_14px_38px_rgba(15,23,42,0.16)]';

  const iconBtnClass = isDark
    ? 'text-zinc-400 hover:bg-zinc-800/90 hover:text-zinc-100 focus-visible:outline-violet-400'
    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-violet-600';

  const stylePos = position
    ? { left: `${position.x}px`, top: `${position.y}px` }
    : { left: '50%', bottom: '24px', transform: 'translateX(-50%)' };

  const renderToolButton = (tool: ToolDefinition) => {
    const selected = uiState.activeTool === tool.id;
    const isPlanned = tool.status === 'planned';
    const baseBtn = isDark
      ? 'border-zinc-800/80 bg-zinc-900/75 text-zinc-300 hover:border-violet-500/45 hover:bg-zinc-800/90 hover:text-white'
      : 'border-zinc-200/90 bg-zinc-50 text-zinc-700 hover:border-violet-400/70 hover:bg-violet-50/40 hover:text-zinc-950';
    const activeBtn = isDark
      ? 'border-violet-500/75 bg-violet-500/15 text-violet-300 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.2)]'
      : 'border-violet-600 bg-violet-50 text-violet-700';

    return (
      <button
        key={tool.id}
        type="button"
        data-testid={`wis-tool-${tool.id}`}
        aria-pressed={selected}
        title={
          isPlanned
            ? `${tool.label} (Planned · Phase ${tool.plannedPhase})`
            : `${tool.label} (Ready)`
        }
        onClick={() => handleSelectTool(tool.id)}
        className={`group relative flex h-12 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400 ${
          selected ? activeBtn : baseBtn
        } ${isPlanned && !selected ? 'opacity-65 hover:opacity-95' : ''}`}
      >
        <ToolIcon id={tool.id} className="h-4 w-4 shrink-0" />
        <span className="max-w-full truncate text-[10px] leading-tight font-medium tracking-[-0.01em]">
          {tool.shortLabel}
        </span>
      </button>
    );
  };

  if (uiState.minimized) {
    return (
      <div
        ref={containerRef}
        role="toolbar"
        aria-label="Web Inspector Studio (Minimized)"
        data-testid="wis-toolbar-minimized"
        data-wis-ui="true"
        data-theme={settings.theme}
        style={{ ...stylePos, pointerEvents: 'auto' }}
        className={`wis-surface fixed flex items-center gap-2 rounded-full border px-3 py-1.5 backdrop-blur-md select-none ${shellSurface}`}
        {...dragHandlers}
      >
        <GripHorizontal
          className={`h-3.5 w-3.5 cursor-grab ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
          aria-hidden="true"
        />
        <span className="h-2 w-2 rounded-full bg-violet-500" aria-hidden="true" />
        <span className="text-[11px] font-semibold tracking-tight">Inspector Studio</span>
        <button
          type="button"
          data-testid="wis-restore-btn"
          aria-label="Restore toolbar"
          onClick={() => void handleUpdateUi({ minimized: false })}
          className={`rounded-full p-1 transition focus-visible:outline-2 ${iconBtnClass}`}
        >
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          data-testid="wis-close-btn"
          aria-label="Close toolbar"
          onClick={onRequestClose}
          className={`rounded-full p-1 transition focus-visible:outline-2 ${iconBtnClass}`}
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="toolbar"
      aria-label="Web Inspector Studio"
      data-testid="wis-toolbar"
      data-wis-ui="true"
      data-theme={settings.theme}
      style={{ ...stylePos, pointerEvents: 'auto' }}
      className={`wis-surface fixed w-[548px] max-w-[calc(100vw-24px)] rounded-xl border p-2.5 backdrop-blur-md ${shellSurface}`}
    >
      {/* Header / Drag Handle */}
      <div
        data-testid="wis-drag-handle"
        className="mb-2 flex cursor-grab items-center justify-between gap-2 px-0.5 py-0.5 select-none active:cursor-grabbing"
        {...dragHandlers}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <GripHorizontal
            className={`h-3.5 w-3.5 shrink-0 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}
            aria-hidden="true"
          />
          <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" aria-hidden="true" />
          <span className="truncate text-[11px] font-semibold tracking-tight">
            Web Inspector Studio
          </span>
          <span
            className={`hidden rounded-full border px-1.5 py-0.5 text-[9px] font-medium sm:inline-block ${
              isDark
                ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
                : 'border-violet-300 bg-violet-100 text-violet-800'
            }`}
          >
            Phase 3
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
                if (!inspection.getSelectedInspection()) {
                  inspection.setPickerMode('inspect');
                }
                void handleUpdateUi({ activeTool: 'inspect' });
              }
            }}
            className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium transition focus-visible:outline-2 ${
              uiState.activeTool === 'inspect' && inspectTab === 'edit'
                ? isDark
                  ? 'bg-violet-500/20 text-violet-300'
                  : 'bg-violet-100 text-violet-700'
                : iconBtnClass
            }`}
          >
            <Paintbrush className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Style Editor</span>
          </button>
          <button
            type="button"
            data-testid="wis-theme-toggle"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Light theme' : 'Dark theme'}
            onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
            className={`rounded-md p-1 transition focus-visible:outline-2 ${iconBtnClass}`}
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
            title="Settings"
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`rounded-md p-1 transition focus-visible:outline-2 ${
              settingsOpen
                ? isDark
                  ? 'bg-violet-500/20 text-violet-300'
                  : 'bg-violet-100 text-violet-700'
                : iconBtnClass
            }`}
          >
            <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="wis-minimize-btn"
            aria-label="Minimize toolbar"
            title="Minimize"
            onClick={() => void handleUpdateUi({ minimized: true })}
            className={`rounded-md p-1 transition focus-visible:outline-2 ${iconBtnClass}`}
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="wis-close-btn"
            aria-label="Close toolbar"
            title="Close"
            onClick={onRequestClose}
            className={`rounded-md p-1 transition focus-visible:outline-2 ${iconBtnClass}`}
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

      {errorBanner && (
        <div
          role="alert"
          className="mt-2 rounded border border-red-500/40 bg-red-500/15 px-2 py-1 text-[10px] text-red-300"
        >
          {errorBanner}
        </div>
      )}

      {settingsOpen && (
        <SettingsView
          settings={settings}
          isDark={isDark}
          onUpdateSettings={handleUpdateSettings}
          onResetSettings={handleResetSettings}
          onResetPosition={async () => {
            const pos = resetPosition();
            await handleUpdateUi({ position: pos });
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
            inspection.highlightLayoutContainer(null, false);
            setSelectedInspection(inspection.inspectNode(nodeId));
            void handleUpdateUi({ activeTool: 'inspect' });
          }}
        />
      )}
    </div>
  );
}
