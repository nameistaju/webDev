import type {
  ResponsiveAuditResult,
  ResponsiveIssueKind,
  ResponsivePreset,
  WindowBoundsInfo,
} from '@wis/shared-types';
import {
  AlertTriangle,
  Camera,
  Columns2,
  Eye,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';

interface ResponsivePanelProps {
  readonly isDark: boolean;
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
  readonly onApplyWindowResize: (preset: ResponsivePreset) => Promise<void>;
  readonly onRestoreWindowResize: () => Promise<void>;
  readonly onAddPreset: (name: string, width: number, height: number) => Promise<void>;
  readonly onDeletePreset: (id: string) => Promise<void>;
  readonly onResetPresets: () => Promise<void>;
  readonly onInspectNode: (nodeId: string) => void;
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
}

export function ResponsivePanel({
  isDark,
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
  onApplyWindowResize,
  onRestoreWindowResize,
  onAddPreset,
  onDeletePreset,
  onResetPresets,
  onInspectNode,
  onCapturePresetComparison,
  onAuditIframeDocument,
}: ResponsivePanelProps) {
  const tokens = getStudioTokens(isDark);
  const [subTab, setSubTab] = useState<'preview' | 'issues' | 'breakpoints'>('preview');
  const [issueFilter, setIssueFilter] = useState<'all' | ResponsiveIssueKind>('all');
  const [scalePct, setScalePct] = useState<number>(50);
  const [addingPreset, setAddingPreset] = useState(false);
  const [customName, setCustomName] = useState('Custom');
  const [customW, setCustomW] = useState('480');
  const [customH, setCustomH] = useState('800');
  const [isCapturingPair, setIsCapturingPair] = useState(false);

  const primaryIframeRef = useRef<HTMLIFrameElement | null>(null);
  const secondaryIframeRef = useRef<HTMLIFrameElement | null>(null);
  const onAuditIframeDocRef = useRef(onAuditIframeDocument);
  useEffect(() => {
    onAuditIframeDocRef.current = onAuditIframeDocument;
  }, [onAuditIframeDocument]);

  const rawPrimary = presets.find((p) => p.id === selectedPresetId) ?? presets[0]!;
  const rawSecondary =
    presets.find((p) => p.id === secondaryPresetId) ?? presets[Math.min(6, presets.length - 1)]!;

  const primaryPreset: ResponsivePreset = useMemo(
    () =>
      rotated ? { ...rawPrimary, width: rawPrimary.height, height: rawPrimary.width } : rawPrimary,
    [rawPrimary, rotated],
  );
  const secondaryPreset: ResponsivePreset = useMemo(
    () =>
      rotated
        ? { ...rawSecondary, width: rawSecondary.height, height: rawSecondary.width }
        : rawSecondary,
    [rawSecondary, rotated],
  );

  useEffect(() => {
    if (environmentMode !== 'simulated-frame') return;
    const frame = primaryIframeRef.current;
    if (
      !frame?.contentDocument?.documentElement ||
      !frame.contentDocument.body ||
      !frame.contentWindow
    ) {
      return;
    }
    onAuditIframeDocRef.current?.(
      frame.contentDocument,
      frame.contentWindow,
      primaryPreset,
      'primary',
    );
  }, [environmentMode, primaryPreset, simulationHtml]);

  useEffect(() => {
    if (environmentMode !== 'simulated-frame' || !sideBySide) return;
    const frame = secondaryIframeRef.current;
    if (
      !frame?.contentDocument?.documentElement ||
      !frame.contentDocument.body ||
      !frame.contentWindow
    ) {
      return;
    }
    onAuditIframeDocRef.current?.(
      frame.contentDocument,
      frame.contentWindow,
      secondaryPreset,
      'secondary',
    );
  }, [environmentMode, secondaryPreset, sideBySide, simulationHtml]);

  const activeIssues = useMemo(() => {
    if (!audit) return [];
    if (issueFilter === 'all') return audit.issues;
    return audit.issues.filter((i) => i.kind === issueFilter);
  }, [audit, issueFilter]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const w = Number(customW);
    const h = Number(customH);
    if (!Number.isFinite(w) || !Number.isFinite(h)) return;
    await onAddPreset(customName.trim() || `${Math.round(w)}×${Math.round(h)}`, w, h);
    setAddingPreset(false);
  };

  const scale = Math.max(0.25, Math.min(1, scalePct / 100));

  return (
    <div data-testid="wis-responsive-panel" className="flex h-full flex-col gap-2.5">
      {/* Honest Mode Banner + Action Controls */}
      <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5" role="group" aria-label="Viewport test mode">
            <button
              type="button"
              data-testid="wis-resp-mode-simulated"
              aria-pressed={environmentMode === 'simulated-frame'}
              onClick={() => onChangeEnvironmentMode('simulated-frame')}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                environmentMode === 'simulated-frame' ? tokens.pillActive : tokens.btn
              }`}
            >
              Simulated Preview Frame
            </button>
            <button
              type="button"
              data-testid="wis-resp-mode-real"
              aria-pressed={environmentMode === 'real-tab'}
              onClick={() => onChangeEnvironmentMode('real-tab')}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                environmentMode === 'real-tab' ? tokens.pillActive : tokens.btn
              }`}
            >
              Resize Browser Window
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="wis-resp-rotate"
              onClick={onToggleRotate}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${tokens.btn}`}
              title="Swap width and height"
            >
              <RotateCw className="h-3 w-3" />
              <span>Rotate</span>
            </button>

            {environmentMode === 'simulated-frame' ? (
              <button
                type="button"
                data-testid="wis-resp-side-by-side"
                aria-pressed={sideBySide}
                onClick={() => onToggleSideBySide(!sideBySide)}
                className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${
                  sideBySide ? tokens.pillActive : tokens.btn
                }`}
              >
                <Columns2 className="h-3 w-3" />
                <span>Side-by-Side</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="wis-resp-apply-resize"
                  onClick={() => void onApplyWindowResize(primaryPreset)}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold ${tokens.btnPrimary}`}
                >
                  <MonitorSmartphone className="h-3 w-3" />
                  <span>
                    Resize to {primaryPreset.width}×{primaryPreset.height}
                  </span>
                </button>
                {originalWindowBounds && (
                  <button
                    type="button"
                    data-testid="wis-resp-restore-window"
                    onClick={() => void onRestoreWindowResize()}
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${tokens.btn}`}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>
                      Restore ({originalWindowBounds.width}×{originalWindowBounds.height})
                    </span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              data-testid="wis-resp-refresh-audit"
              onClick={onRunAudit}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${tokens.btn}`}
            >
              <RefreshCw className="h-3 w-3" />
              <span>Audit</span>
            </button>

            <button
              type="button"
              data-testid="wis-resp-capture-compare"
              disabled={!captureAvailable || isCapturingPair}
              onClick={() => {
                setIsCapturingPair(true);
                void onCapturePresetComparison(primaryPreset, secondaryPreset).finally(() =>
                  setIsCapturingPair(false),
                );
              }}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium ${tokens.btn}`}
              title="Capture two viewports and open in Visual Comparison"
            >
              <Camera className="h-3 w-3" />
              <span>{isCapturingPair ? 'Capturing…' : 'Compare 2 Sizes'}</span>
            </button>
          </div>
        </div>

        {/* Presets Row */}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {presets.map((preset) => {
            const active = preset.id === rawPrimary.id;
            return (
              <div key={preset.id} className="group inline-flex items-center">
                <button
                  type="button"
                  data-testid={`wis-resp-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    onSelectPreset(preset.id);
                    if (environmentMode === 'real-tab') {
                      const eff = rotated
                        ? { ...preset, width: preset.height, height: preset.width }
                        : preset;
                      void onApplyWindowResize(eff);
                    }
                  }}
                  className={`rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                    active ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {preset.name} (
                  {rotated
                    ? `${preset.height}×${preset.width}`
                    : `${preset.width}×${preset.height}`}
                  )
                </button>
                {!preset.builtIn && (
                  <button
                    type="button"
                    title={`Delete ${preset.name}`}
                    onClick={() => void onDeletePreset(preset.id)}
                    className="-ml-1 rounded p-0.5 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            data-testid="wis-resp-add-preset-toggle"
            onClick={() => setAddingPreset((prev) => !prev)}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
          >
            <Plus className="h-3 w-3" />
            <span>Custom</span>
          </button>

          <button
            type="button"
            onClick={() => void onResetPresets()}
            className={`rounded px-1.5 py-1 text-[10px] ${tokens.textMuted} hover:underline`}
          >
            Reset presets
          </button>
        </div>

        {addingPreset && (
          <form
            onSubmit={(e) => void handleAddSubmit(e)}
            className="mt-2 flex flex-wrap items-center gap-1.5"
          >
            <input
              type="text"
              data-testid="wis-resp-custom-name"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Preset label"
              className={`w-28 rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
            <input
              type="number"
              data-testid="wis-resp-custom-width"
              min={240}
              max={3840}
              value={customW}
              onChange={(e) => setCustomW(e.target.value)}
              placeholder="Width"
              className={`w-20 rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
            <span className={`text-[11px] ${tokens.textMuted}`}>×</span>
            <input
              type="number"
              data-testid="wis-resp-custom-height"
              min={240}
              max={3840}
              value={customH}
              onChange={(e) => setCustomH(e.target.value)}
              placeholder="Height"
              className={`w-20 rounded border px-2 py-1 text-[11px] ${tokens.input}`}
            />
            <button
              type="submit"
              data-testid="wis-resp-custom-save"
              className={`rounded px-2.5 py-1 text-[11px] font-medium ${tokens.btnPrimary}`}
            >
              Add Preset
            </button>
          </form>
        )}
      </div>

      {/* Explicit Transparency Disclaimer / Browser Bounds Feedback */}
      <div className={`rounded-md border px-2.5 py-1.5 text-[10px] ${tokens.bannerWarning}`}>
        {environmentMode === 'simulated-frame' ? (
          <span>
            <strong>Simulated Viewport Frame:</strong> renders a non-executing static HTML/CSS
            snapshot sized to the preset width. Use <em>Resize Browser Window</em> to test live
            scripts at real tab dimensions.
          </span>
        ) : (
          <span>
            <strong>Real Browser Window Mode:</strong> resizes the actual Chrome window via{' '}
            <code>chrome.windows.update</code> (not UA/hardware device emulation).{' '}
            {currentWindowBounds &&
              `Current window: ${currentWindowBounds.width}×${currentWindowBounds.height}. `}
            {resizeFeedback}
          </span>
        )}
      </div>

      {/* Metrics Strip + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="tablist">
          {(
            [
              {
                id: 'preview',
                label: environmentMode === 'simulated-frame' ? 'Viewport Frame' : 'Live Status',
              },
              { id: 'issues', label: `Issues (${audit?.issues.length ?? 0})` },
              { id: 'breakpoints', label: `@media (${audit?.breakpoints.length ?? 0})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              data-testid={`wis-resp-tab-${tab.id}`}
              aria-selected={subTab === tab.id}
              onClick={() => setSubTab(tab.id)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                subTab === tab.id ? tokens.pillActive : tokens.btn
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-[10px]">
          {audit && (
            <>
              <span
                data-testid="wis-resp-overflow-badge"
                className={`rounded border px-2 py-0.5 font-medium ${
                  audit.hasHorizontalOverflow ? tokens.bannerError : tokens.bannerSuccess
                }`}
              >
                {audit.hasHorizontalOverflow
                  ? `Overflow +${audit.horizontalOverflowPx}px`
                  : 'No Horizontal Overflow'}
              </span>
              <span className={tokens.textMuted}>
                {audit.measuredWidth}×{audit.measuredHeight} (scroll {audit.documentScrollWidth}px)
              </span>
            </>
          )}
          {environmentMode === 'simulated-frame' && subTab === 'preview' && (
            <label className="flex items-center gap-1.5">
              <span className={tokens.textMuted}>Zoom {scalePct}%</span>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                value={scalePct}
                onChange={(e) => setScalePct(Number(e.target.value))}
                className="w-20 accent-violet-500"
              />
            </label>
          )}
        </div>
      </div>

      {/* Main Content Stage */}
      <div className="min-h-0 flex-1 overflow-auto rounded-lg border p-2.5 border-zinc-800/70">
        {subTab === 'preview' && environmentMode === 'simulated-frame' && (
          <div className="flex flex-wrap items-start gap-4">
            <div className="flex flex-col gap-1.5">
              <div className={`text-[11px] font-medium ${tokens.textSecondary}`}>
                Primary: {primaryPreset.name} ({primaryPreset.width}×{primaryPreset.height})
              </div>
              <div
                style={{
                  width: `${Math.round(primaryPreset.width * scale)}px`,
                  height: `${Math.round(primaryPreset.height * scale)}px`,
                }}
                className="overflow-hidden rounded-lg border border-zinc-700 bg-white shadow-lg"
              >
                <iframe
                  ref={primaryIframeRef}
                  data-testid="wis-resp-iframe-primary"
                  title={`Simulated viewport ${primaryPreset.name}`}
                  sandbox="allow-same-origin"
                  srcDoc={simulationHtml}
                  onLoad={(e) => {
                    const frame = e.currentTarget;
                    if (
                      frame.contentDocument?.documentElement &&
                      frame.contentWindow &&
                      onAuditIframeDocument
                    ) {
                      onAuditIframeDocument(
                        frame.contentDocument,
                        frame.contentWindow,
                        primaryPreset,
                        'primary',
                      );
                    }
                  }}
                  style={{
                    width: `${primaryPreset.width}px`,
                    height: `${primaryPreset.height}px`,
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    border: 0,
                  }}
                />
              </div>
            </div>

            {sideBySide && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className={`font-medium ${tokens.textSecondary}`}>Compare:</span>
                  <select
                    value={rawSecondary.id}
                    onChange={(e) => onSelectSecondaryPreset(e.target.value)}
                    className={`rounded border px-1.5 py-0.5 text-[11px] ${tokens.input}`}
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.width}×{p.height})
                      </option>
                    ))}
                  </select>
                  {secondaryAudit && (
                    <span className={`text-[10px] ${tokens.textMuted}`}>
                      {secondaryAudit.hasHorizontalOverflow
                        ? `Overflow +${secondaryAudit.horizontalOverflowPx}px`
                        : 'Fits cleanly'}
                    </span>
                  )}
                </div>
                <div
                  style={{
                    width: `${Math.round(secondaryPreset.width * scale)}px`,
                    height: `${Math.round(secondaryPreset.height * scale)}px`,
                  }}
                  className="overflow-hidden rounded-lg border border-zinc-700 bg-white shadow-lg"
                >
                  <iframe
                    ref={secondaryIframeRef}
                    data-testid="wis-resp-iframe-secondary"
                    title={`Simulated viewport ${secondaryPreset.name}`}
                    sandbox="allow-same-origin"
                    srcDoc={simulationHtml}
                    onLoad={(e) => {
                      const frame = e.currentTarget;
                      if (
                        frame.contentDocument?.documentElement &&
                        frame.contentWindow &&
                        onAuditIframeDocument
                      ) {
                        onAuditIframeDocument(
                          frame.contentDocument,
                          frame.contentWindow,
                          secondaryPreset,
                          'secondary',
                        );
                      }
                    }}
                    style={{
                      width: `${secondaryPreset.width}px`,
                      height: `${secondaryPreset.height}px`,
                      transform: `scale(${scale})`,
                      transformOrigin: 'top left',
                      border: 0,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {subTab === 'preview' && environmentMode === 'real-tab' && (
          <div className={`space-y-2 text-xs ${tokens.textSecondary}`}>
            <p>
              Real-tab testing inspects the active browser tab at its live dimensions and triggers{' '}
              <code>chrome.windows.update</code> when you choose a preset above.
            </p>
            {audit && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Viewport</div>
                  <div className="font-mono text-xs font-semibold">
                    {audit.measuredWidth}×{audit.measuredHeight}
                  </div>
                </div>
                <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Scroll Width</div>
                  <div className="font-mono text-xs font-semibold">
                    {audit.documentScrollWidth}px
                  </div>
                </div>
                <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Detected Issues</div>
                  <div className="font-mono text-xs font-semibold">{audit.issues.length}</div>
                </div>
                <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                  <div className={`text-[10px] ${tokens.textMuted}`}>Active @media</div>
                  <div className="font-mono text-xs font-semibold">
                    {audit.breakpoints.filter((b) => b.activeAtPreset).length}/
                    {audit.breakpoints.length}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {subTab === 'issues' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'horizontal-overflow', label: 'Overflow' },
                  { id: 'out-of-bounds', label: 'Out of bounds' },
                  { id: 'clipped-text', label: 'Clipped text' },
                  { id: 'small-touch-target', label: 'Touch targets' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setIssueFilter(f.id)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                    issueFilter === f.id ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {activeIssues.length === 0 ? (
              <div className={`py-6 text-center text-[11px] ${tokens.textMuted}`}>
                No layout issues detected for the current filter at {primaryPreset.width}px width.
              </div>
            ) : (
              <div className="space-y-1.5">
                {activeIssues.map((issue) => (
                  <div
                    key={issue.id}
                    data-testid={`wis-resp-issue-${issue.kind}`}
                    className={`flex items-start justify-between gap-2 rounded-md border p-2 ${tokens.cardSurface}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11px] font-medium">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span className="truncate">{issue.label}</span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[9px] uppercase ${tokens.badgeAccent}`}
                        >
                          {issue.kind}
                        </span>
                      </div>
                      <p className={`mt-0.5 text-[10px] ${tokens.textMuted}`}>{issue.detail}</p>
                    </div>
                    {environmentMode === 'real-tab' && (
                      <button
                        type="button"
                        onClick={() => onInspectNode(issue.nodeId)}
                        className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                      >
                        <Eye className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'breakpoints' && (
          <div className="space-y-1.5">
            {!audit || audit.breakpoints.length === 0 ? (
              <div className={`py-6 text-center text-[11px] ${tokens.textMuted}`}>
                No readable width-based <code>@media</code> breakpoints found in same-origin
                stylesheets.
              </div>
            ) : (
              audit.breakpoints.map((bp) => (
                <div
                  key={bp.rawQuery}
                  className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${tokens.cardSurface}`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px]">{bp.rawQuery}</div>
                    <div className={`text-[10px] ${tokens.textMuted}`}>
                      {bp.normalizedPx ? `${bp.normalizedPx}px` : 'Media query'} · {bp.ruleCount}{' '}
                      rule(s)
                    </div>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                      bp.activeAtPreset ? tokens.bannerSuccess : tokens.btn
                    }`}
                  >
                    {bp.activeAtPreset ? 'Active' : 'Inactive'}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
