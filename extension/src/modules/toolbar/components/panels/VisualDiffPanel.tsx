import type {
  DimensionNormalizationStrategy,
  StoredCaptureSummary,
  StoredComparisonRecord,
  VisualComparisonMode,
  VisualComparisonResult,
  VisualDiffImageRef,
} from '@wis/shared-types';
import {
  Check,
  Copy,
  Download,
  GitCompare,
  Maximize2,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

function buildVisualDiffFixPrompt(result: VisualComparisonResult): string {
  const m = result.metrics;
  const h = Math.max(1, m.comparedHeight);
  const bandName = (y: number): string => {
    const ratio = y / h;
    if (ratio < 0.15) return 'Header / Top Bar';
    if (ratio < 0.4) return 'Hero / Upper Section';
    if (ratio < 0.75) return 'Middle Content Section';
    return 'Lower / Footer Section';
  };

  const lines: string[] = [
    `Refine the candidate UI ("${result.candidate.label}") to match the reference design ("${result.baseline.label}") based on measured pixel-diff evidence:`,
    '',
    'MEASURED VISUAL DIFF METRICS',
    `- Viewport compared: ${m.comparedWidth}×${m.comparedHeight}px (${m.dimensionsMatched ? 'exact dimension match' : `baseline ${m.baselineWidth}×${m.baselineHeight} vs candidate ${m.candidateWidth}×${m.candidateHeight}`})`,
    `- Changed pixels: ${m.changedPercentage}% (${m.changedPixels.toLocaleString()} px mismatched)`,
    `- Color delta: mean ${m.meanColorDelta}, max ${m.maxColorDelta}`,
  ];

  if (m.diffRegions.length > 0) {
    lines.push('', 'TOP CHANGED REGIONS (prioritize these bounding boxes)');
    for (const [idx, region] of m.diffRegions.slice(0, 6).entries()) {
      lines.push(
        `${idx + 1}. ${bandName(region.y)} — box (${region.x}px, ${region.y}px) size ${region.width}×${region.height}px (${region.changedPixels.toLocaleString()} changed px)`,
      );
    }
  }

  lines.push(
    '',
    'REFINEMENT INSTRUCTIONS',
    '- Inspect each changed region above for spacing, font-weight/size, border-radius, alignment, or surface color drift.',
    '- Modify only the targeted layout/token classes needed to eliminate the visual delta; do not rewrite unrelated sections.',
  );

  return lines.join('\n');
}

interface VisualDiffPanelProps {
  readonly isDark: boolean;
  readonly baseline: VisualDiffImageRef | null;
  readonly candidate: VisualDiffImageRef | null;
  readonly result: VisualComparisonResult | null;
  readonly savedCaptures: readonly StoredCaptureSummary[];
  readonly savedComparisons: readonly StoredComparisonRecord[];
  readonly strategy: DimensionNormalizationStrategy;
  readonly threshold: number;
  readonly isComparing: boolean;
  readonly error: string | null;
  readonly captureBridgeAvailable: boolean;
  readonly onSetSlotFromSavedCapture: (slot: 'baseline' | 'candidate', id: string) => Promise<void>;
  readonly onCaptureLiveIntoSlot: (slot: 'baseline' | 'candidate') => Promise<void>;
  readonly onUploadFileToSlot: (slot: 'baseline' | 'candidate', file: File) => Promise<void>;
  readonly onChangeStrategy: (strategy: DimensionNormalizationStrategy) => void;
  readonly onChangeThreshold: (threshold: number) => void;
  readonly onRunComparison: () => Promise<void>;
  readonly onSaveComparison: () => Promise<void>;
  readonly onDeleteComparison: (id: string) => Promise<void>;
  readonly onDownloadDiffPng: (dataUrl: string, filename: string) => void;
}

export function VisualDiffPanel({
  isDark,
  baseline,
  candidate,
  result,
  savedCaptures,
  savedComparisons,
  strategy,
  threshold,
  isComparing,
  error,
  captureBridgeAvailable,
  onSetSlotFromSavedCapture,
  onCaptureLiveIntoSlot,
  onUploadFileToSlot,
  onChangeStrategy,
  onChangeThreshold,
  onRunComparison,
  onSaveComparison,
  onDeleteComparison,
  onDownloadDiffPng,
}: VisualDiffPanelProps) {
  const tokens = getStudioTokens(isDark);
  const [viewMode, setViewMode] = useState<VisualComparisonMode>('diff');
  const [overlayOpacity, setOverlayOpacity] = useState(50);
  const [splitPercent, setSplitPercent] = useState(50);
  const [showDiffBoxes, setShowDiffBoxes] = useState(true);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [copiedFixPrompt, setCopiedFixPrompt] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);
  const dragStateRef = useRef<{
    startX: number;
    startY: number;
    basePanX: number;
    basePanY: number;
  } | null>(null);

  const handleViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || zoom <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      basePanX: pan.x,
      basePanY: pan.y,
    };
  };

  const handleViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    setPan({
      x: dragStateRef.current.basePanX + (e.clientX - dragStateRef.current.startX),
      y: dragStateRef.current.basePanY + (e.clientY - dragStateRef.current.startY),
    });
  };

  const handleViewportPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current && e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const renderSlotControls = (
    slot: 'baseline' | 'candidate',
    current: VisualDiffImageRef | null,
  ) => {
    const label = slot === 'baseline' ? 'Baseline (A)' : 'Candidate (B)';
    return (
      <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div>
            <div className="text-[11px] font-semibold">{label}</div>
            <div className={`text-[10px] ${tokens.textMuted}`}>
              {current
                ? `${current.label} · ${current.width}×${current.height}${
                    current.devicePixelRatio ? ` · DPR ${current.devicePixelRatio}x` : ''
                  }`
                : 'No image loaded'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <select
              aria-label={`Select saved capture for ${label}`}
              data-testid={`wis-diff-select-${slot}`}
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  void onSetSlotFromSavedCapture(slot, e.target.value);
                }
              }}
              className={`max-w-36 rounded border px-1.5 py-1 text-[10px] ${tokens.input}`}
            >
              <option value="">Saved capture…</option>
              {savedCaptures.map((cap) => (
                <option key={cap.metadata.id} value={cap.metadata.id}>
                  {cap.metadata.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid={`wis-diff-capture-${slot}`}
              disabled={!captureBridgeAvailable}
              onClick={() => void onCaptureLiveIntoSlot(slot)}
              className={`rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              Capture
            </button>
            <label
              className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              <Upload className="h-3 w-3" />
              <span>Upload</span>
              <input
                type="file"
                data-testid={`wis-diff-upload-${slot}`}
                accept="image/png,image/jpeg"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void onUploadFileToSlot(slot, file);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={panelRef}
      data-testid="wis-visual-diff-panel"
      className="flex h-full flex-col gap-2.5"
    >
      {/* Dual Input Slots */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {renderSlotControls('baseline', baseline)}
        {renderSlotControls('candidate', candidate)}
      </div>

      {/* Mode Switcher, Normalization & Zoom Controls */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 ${tokens.subtleSurface}`}
      >
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Comparison view mode"
        >
          {(
            [
              { id: 'side-by-side', label: 'Side-by-Side' },
              { id: 'overlay', label: 'Overlay' },
              { id: 'diff', label: 'Pixel Diff' },
              { id: 'split', label: 'Split Wipe' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`wis-diff-mode-${m.id}`}
              aria-pressed={viewMode === m.id}
              onClick={() => {
                setViewMode(m.id);
                setPan({ x: 0, y: 0 });
              }}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                viewMode === m.id ? tokens.pillActive : tokens.btn
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <label className="flex items-center gap-1">
            <span className={tokens.textMuted}>Normalize:</span>
            <select
              data-testid="wis-diff-strategy"
              value={strategy}
              onChange={(e) => onChangeStrategy(e.target.value as DimensionNormalizationStrategy)}
              className={`rounded border px-1.5 py-0.5 text-[10px] ${tokens.input}`}
            >
              <option value="crop-common">Crop overlap</option>
              <option value="pad-max">Pad to max</option>
            </select>
          </label>

          <label className="flex items-center gap-1">
            <span className={tokens.textMuted}>Tol {threshold}</span>
            <input
              type="range"
              min={0}
              max={80}
              value={threshold}
              onChange={(e) => onChangeThreshold(Number(e.target.value))}
              className="w-16 accent-violet-500"
            />
          </label>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              title="Zoom out"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className={`rounded border p-1 ${tokens.btn}`}
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="w-10 text-center font-mono text-[10px]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              title="Zoom in"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className={`rounded border p-1 ${tokens.btn}`}
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Reset zoom & pan"
              onClick={resetView}
              className={`rounded border p-1 ${tokens.btn}`}
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            data-testid="wis-diff-run"
            disabled={!baseline || !candidate || isComparing}
            onClick={() => void onRunComparison()}
            className={`flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold ${tokens.btnPrimary}`}
          >
            <GitCompare className="h-3 w-3" />
            <span>{isComparing ? 'Comparing…' : 'Compare'}</span>
          </button>
        </div>
      </div>

      {/* Contextual Mode Slider */}
      {baseline && candidate && viewMode === 'overlay' && (
        <div
          className={`flex items-center gap-3 rounded-md border px-2.5 py-1.5 text-[11px] ${tokens.cardSurface}`}
        >
          <span className={tokens.textMuted}>Baseline 0%</span>
          <input
            type="range"
            data-testid="wis-diff-overlay-slider"
            min={0}
            max={100}
            value={overlayOpacity}
            onChange={(e) => setOverlayOpacity(Number(e.target.value))}
            className="flex-1 accent-violet-500"
          />
          <span className={tokens.textMuted}>Candidate {overlayOpacity}%</span>
        </div>
      )}

      {baseline && candidate && viewMode === 'split' && (
        <div
          className={`flex items-center gap-3 rounded-md border px-2.5 py-1.5 text-[11px] ${tokens.cardSurface}`}
        >
          <span className={tokens.textMuted}>Split Position</span>
          <input
            type="range"
            data-testid="wis-diff-split-slider"
            min={0}
            max={100}
            value={splitPercent}
            onChange={(e) => setSplitPercent(Number(e.target.value))}
            className="flex-1 accent-violet-500"
          />
          <span className="font-mono text-[10px]">{splitPercent}%</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.bannerError}`}
        >
          {error}
        </div>
      )}

      {result && !result.metrics.dimensionsMatched && (
        <div
          data-testid="wis-diff-dimension-mismatch"
          className={`rounded-md border px-2.5 py-1.5 text-[10px] ${tokens.bannerWarning}`}
        >
          Dimensions differed: Baseline ({result.metrics.baselineWidth}×
          {result.metrics.baselineHeight}) vs Candidate ({result.metrics.candidateWidth}×
          {result.metrics.candidateHeight}). Original images remain untouched; pixel diff aligned
          non-resampling to {result.metrics.comparedWidth}×{result.metrics.comparedHeight} via{' '}
          <strong>{result.metrics.normalizationStrategy}</strong>.
        </div>
      )}

      {/* Main Viewer + Metrics & History */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-12">
        <div
          data-testid="wis-diff-stage"
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-lg border p-2 md:col-span-8 ${tokens.divider} ${tokens.checkerboardClass} ${
            zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
        >
          {!baseline || !candidate ? (
            <div className={`text-center text-xs ${tokens.textMuted}`}>
              Load two images (Studio captures, saved library items, or uploaded PNG/JPEG files) to
              compare visually.
            </div>
          ) : viewMode === 'side-by-side' ? (
            <div
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              className="grid w-full grid-cols-2 gap-2 transition-transform"
            >
              <figure className="space-y-1 text-center">
                <figcaption className={`text-[10px] ${tokens.textMuted}`}>Baseline</figcaption>
                <img
                  src={baseline.dataUrl}
                  alt={baseline.label}
                  className="mx-auto max-h-56 rounded border border-zinc-700/60 object-contain"
                />
              </figure>
              <figure className="space-y-1 text-center">
                <figcaption className={`text-[10px] ${tokens.textMuted}`}>Candidate</figcaption>
                <img
                  src={candidate.dataUrl}
                  alt={candidate.label}
                  className="mx-auto max-h-56 rounded border border-zinc-700/60 object-contain"
                />
              </figure>
            </div>
          ) : viewMode === 'overlay' ? (
            <div
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              className="relative inline-block transition-transform"
            >
              <img
                src={baseline.dataUrl}
                alt={baseline.label}
                className="max-h-60 rounded border border-zinc-700/60 object-contain"
              />
              <img
                src={candidate.dataUrl}
                alt={candidate.label}
                style={{ opacity: overlayOpacity / 100 }}
                className="pointer-events-none absolute inset-0 h-full w-full rounded object-contain"
              />
            </div>
          ) : viewMode === 'split' ? (
            <div
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              className="relative inline-block overflow-hidden rounded border border-zinc-700/60 transition-transform"
            >
              <img
                src={baseline.dataUrl}
                alt={baseline.label}
                className="block max-h-60 object-contain"
              />
              <div
                style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
                className="pointer-events-none absolute inset-0"
              >
                <img
                  src={candidate.dataUrl}
                  alt={candidate.label}
                  className="h-full w-full object-contain"
                />
              </div>
              <div
                style={{ left: `${splitPercent}%` }}
                className="pointer-events-none absolute inset-y-0 w-0.5 bg-violet-400 shadow"
              />
            </div>
          ) : result ? (
            <div
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              className="relative inline-block transition-transform"
            >
              <img
                data-testid="wis-diff-result-image"
                src={result.diffDataUrl}
                alt="Visual pixel difference map"
                className="block max-h-60 rounded border border-zinc-700/60 object-contain"
              />
              {showDiffBoxes &&
                result.metrics.diffRegions.slice(0, 12).map((box, idx) => (
                  <div
                    key={`${box.x}-${box.y}-${idx}`}
                    style={{
                      left: `${(box.x / Math.max(1, result.metrics.comparedWidth)) * 100}%`,
                      top: `${(box.y / Math.max(1, result.metrics.comparedHeight)) * 100}%`,
                      width: `${(box.width / Math.max(1, result.metrics.comparedWidth)) * 100}%`,
                      height: `${(box.height / Math.max(1, result.metrics.comparedHeight)) * 100}%`,
                    }}
                    className="pointer-events-none absolute border border-fuchsia-400/80 bg-fuchsia-500/10"
                  />
                ))}
            </div>
          ) : (
            <div className={`text-xs ${tokens.textMuted}`}>Computing pixel difference…</div>
          )}
        </div>

        {/* Metrics & History Sidebar */}
        <div
          className={`flex min-h-0 flex-col gap-2 rounded-lg border p-2.5 md:col-span-4 ${tokens.subtleSurface}`}
        >
          {result && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Diff Metrics</span>
                <label className="flex cursor-pointer items-center gap-1 text-[10px]">
                  <input
                    type="checkbox"
                    checked={showDiffBoxes}
                    onChange={(e) => setShowDiffBoxes(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>Regions</span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                <div className={`rounded border p-1.5 ${tokens.cardSurface}`}>
                  <div className={tokens.textMuted}>Changed Pixels</div>
                  <div
                    data-testid="wis-diff-changed-pct"
                    className="font-mono text-xs font-semibold text-violet-300"
                  >
                    {result.metrics.changedPercentage}%
                  </div>
                  <div className={tokens.textMuted}>
                    {result.metrics.changedPixels.toLocaleString()} px
                  </div>
                </div>
                <div className={`rounded border p-1.5 ${tokens.cardSurface}`}>
                  <div className={tokens.textMuted}>Color Delta</div>
                  <div className="font-mono text-xs font-semibold">
                    avg {result.metrics.meanColorDelta}
                  </div>
                  <div className={tokens.textMuted}>max {result.metrics.maxColorDelta}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  data-testid="wis-diff-copy-fix-prompt"
                  onClick={() =>
                    void copyText(
                      buildVisualDiffFixPrompt(result),
                      panelRef.current?.getRootNode(),
                    ).then((ok) => {
                      if (!ok) return;
                      setCopiedFixPrompt(true);
                      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                      copyTimerRef.current = window.setTimeout(
                        () => setCopiedFixPrompt(false),
                        1600,
                      );
                    })
                  }
                  className={`flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold ${tokens.btnPrimary}`}
                >
                  {copiedFixPrompt ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedFixPrompt ? 'Copied' : 'Copy Fix Prompt'}</span>
                </button>
                <button
                  type="button"
                  data-testid="wis-diff-download-png"
                  onClick={() =>
                    onDownloadDiffPng(
                      result.diffDataUrl,
                      `visual-diff-${result.id.slice(0, 8)}.png`,
                    )
                  }
                  className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                >
                  <Download className="h-3 w-3" />
                  <span>Diff PNG</span>
                </button>
                <button
                  type="button"
                  data-testid="wis-diff-save"
                  onClick={() => void onSaveComparison()}
                  className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                >
                  <Save className="h-3 w-3" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Fit</span>
                </button>
              </div>
            </div>
          )}

          <div className={`border-t pt-2 ${tokens.divider}`}>
            <div className="mb-1 text-[11px] font-semibold">Saved Comparisons</div>
            <div className="max-h-32 space-y-1 overflow-y-auto">
              {savedComparisons.length === 0 ? (
                <div className={`text-[10px] ${tokens.textMuted}`}>No saved comparisons yet.</div>
              ) : (
                savedComparisons.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`wis-saved-comparison-${item.id}`}
                    className={`flex items-center justify-between gap-1.5 rounded border p-1.5 text-[10px] ${tokens.cardSurface}`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{item.label}</div>
                      <div className={tokens.textMuted}>
                        {item.metrics.changedPercentage}% changed ({item.metrics.comparedWidth}×
                        {item.metrics.comparedHeight})
                      </div>
                    </div>
                    <button
                      type="button"
                      title="Delete saved comparison"
                      onClick={() => void onDeleteComparison(item.id)}
                      className="rounded p-1 text-rose-400/80 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
