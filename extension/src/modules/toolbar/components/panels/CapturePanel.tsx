import { formatBytes } from '@wis/shared-utils';
import type {
  CaptureArtifact,
  CaptureBackend,
  CaptureImageFormat,
  CaptureMode,
  CaptureOversizeHandling,
  CaptureProgress,
  CaptureStorageQuotaInfo,
  FixedHeaderHandling,
  StoredCaptureSummary,
} from '@wis/shared-types';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Crop,
  Download,
  FolderArchive,
  GitCompare,
  Maximize2,
  Pencil,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildCaptureFilename, fileExtensionForMime } from '../../../capture-engine/image-codec.js';
import { getStudioTokens } from '../../styles/tokens.js';

export interface CaptureRequestOptions {
  readonly mode: CaptureMode;
  readonly hideStudioUi: boolean;
  readonly fixedHeaderHandling: FixedHeaderHandling;
  readonly format: CaptureImageFormat;
  readonly quality?: number;
  readonly oversizeHandling: CaptureOversizeHandling;
  readonly backend: CaptureBackend;
  readonly companionDeviceScaleFactor?: number;
  readonly companionViewportWidth?: number;
  readonly companionViewportHeight?: number;
}

interface CapturePanelProps {
  readonly isDark: boolean;
  readonly isCapturing: boolean;
  readonly progress: CaptureProgress | null;
  readonly activeCapture: CaptureArtifact | null;
  readonly savedCaptures: readonly StoredCaptureSummary[];
  readonly quota: CaptureStorageQuotaInfo | null;
  readonly error: string | null;
  readonly captureBridgeAvailable: boolean;
  readonly companionAvailable?: boolean;
  readonly companionStatusLabel?: string;
  readonly currentViewport?: { readonly width: number; readonly height: number };
  readonly onStartCapture: (options: CaptureRequestOptions) => void;
  readonly onCancelCapture: () => void;
  readonly onDownloadPng: (dataUrl: string, label: string) => void;
  readonly onCopyPng: (dataUrl: string) => Promise<void>;
  readonly onSaveActiveCapture: () => Promise<void>;
  readonly onLoadSavedCapture: (id: string) => Promise<void>;
  readonly onRenameSavedCapture: (id: string, nextLabel: string) => Promise<void>;
  readonly onDeleteSavedCapture: (id: string) => Promise<void>;
  readonly onExportAllZip: () => Promise<void>;
  readonly onSendToVisualDiff: (
    slot: 'baseline' | 'candidate',
    capture: CaptureArtifact | StoredCaptureSummary,
  ) => Promise<void>;
}

export function CapturePanel({
  isDark,
  isCapturing,
  progress,
  activeCapture,
  savedCaptures,
  quota,
  error,
  captureBridgeAvailable,
  companionAvailable = false,
  companionStatusLabel,
  currentViewport,
  onStartCapture,
  onCancelCapture,
  onDownloadPng,
  onCopyPng,
  onSaveActiveCapture,
  onLoadSavedCapture,
  onRenameSavedCapture,
  onDeleteSavedCapture,
  onExportAllZip,
  onSendToVisualDiff,
}: CapturePanelProps) {
  const tokens = getStudioTokens(isDark);
  const [mode, setMode] = useState<CaptureMode>('visible');
  const [format, setFormat] = useState<CaptureImageFormat>('png');
  const [jpegQuality, setJpegQuality] = useState<number>(0.92);
  const [backend, setBackend] = useState<CaptureBackend>('extension-tab');
  const [companionDpr, setCompanionDpr] = useState<number>(2);
  const [companionViewportPreset, setCompanionViewportPreset] = useState<
    'current' | '1440' | '1920'
  >('current');
  const [hideStudioUi, setHideStudioUi] = useState(true);
  const [fixedHeaderHandling, setFixedHeaderHandling] =
    useState<FixedHeaderHandling>('hide-after-first');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [copyFailed, setCopyFailed] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const effectiveBackend: CaptureBackend =
    backend === 'companion-playwright' && companionAvailable && mode !== 'region'
      ? 'companion-playwright'
      : 'extension-tab';

  const resolvedCompanionViewport =
    companionViewportPreset === '1920'
      ? { width: 1920, height: 1080 }
      : companionViewportPreset === '1440'
        ? { width: 1440, height: 900 }
        : {
            width: currentViewport?.width ?? 1280,
            height: currentViewport?.height ?? 800,
          };

  const buildCaptureRequest = (
    oversizeHandling: CaptureOversizeHandling,
  ): CaptureRequestOptions => ({
    mode,
    hideStudioUi,
    fixedHeaderHandling,
    format,
    ...(format === 'jpeg' ? { quality: jpegQuality } : {}),
    oversizeHandling,
    backend: effectiveBackend,
    ...(effectiveBackend === 'companion-playwright'
      ? {
          companionDeviceScaleFactor: companionDpr,
          companionViewportWidth: resolvedCompanionViewport.width,
          companionViewportHeight: resolvedCompanionViewport.height,
        }
      : {}),
  });

  const handleCopy = async (id: string, dataUrl: string) => {
    try {
      await onCopyPng(dataUrl);
      setCopyFailed(false);
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(
        () => setCopiedId((prev) => (prev === id ? null : prev)),
        1600,
      );
    } catch {
      setCopyFailed(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyFailed(false), 2400);
    }
  };

  const handleSave = async () => {
    await onSaveActiveCapture();
    setSavedNotice(true);
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => setSavedNotice(false), 1600);
  };

  const isSavedAlready = activeCapture
    ? savedCaptures.some((item) => item.metadata.id === activeCapture.id)
    : false;

  return (
    <div data-testid="wis-capture-panel" className="flex h-full flex-col gap-3">
      {/* Capture Mode & Options Header */}
      <div className={`rounded-lg border p-2.5 ${tokens.subtleSurface}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Capture mode"
          >
            {(
              [
                { id: 'visible', label: 'Visible Viewport', icon: Camera },
                { id: 'full-page', label: 'Full Page Stitch', icon: Maximize2 },
                { id: 'region', label: 'Select Region', icon: Crop },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const selected = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`wis-capture-mode-${id}`}
                  aria-pressed={selected}
                  disabled={isCapturing}
                  onClick={() => setMode(id)}
                  className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    selected ? tokens.pillActive : tokens.btn
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {isCapturing ? (
              <button
                type="button"
                data-testid="wis-capture-cancel"
                onClick={onCancelCapture}
                className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-[11px] font-medium ${tokens.btnDanger}`}
              >
                <X className="h-3.5 w-3.5" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="wis-capture-run"
                disabled={
                  effectiveBackend === 'extension-tab'
                    ? !captureBridgeAvailable
                    : !companionAvailable
                }
                onClick={() => onStartCapture(buildCaptureRequest('strict'))}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-semibold transition ${tokens.btnPrimary}`}
              >
                <Camera className="h-3.5 w-3.5" />
                <span>{mode === 'region' ? 'Select & Capture' : 'Capture Screenshot'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Advanced Capture Options */}
        <details
          className={`mt-2.5 border-t pt-2 text-[11px] ${tokens.divider} ${tokens.textSecondary}`}
        >
          <summary className="cursor-pointer select-none text-[10.5px] font-medium">
            Advanced options ({format.toUpperCase()} ·{' '}
            {effectiveBackend === 'companion-playwright'
              ? `Companion ${companionDpr}x`
              : 'Active Tab'}
            )
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-1" role="group" aria-label="Output format">
              <span className={`mr-1 text-[10px] font-medium ${tokens.textMuted}`}>Format:</span>
              {(
                [
                  { id: 'png', label: 'PNG' },
                  { id: 'jpeg', label: 'JPEG' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`wis-capture-format-${opt.id}`}
                  aria-pressed={format === opt.id}
                  disabled={isCapturing}
                  onClick={() => setFormat(opt.id)}
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                    format === opt.id ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {format === 'jpeg' && (
              <label
                data-testid="wis-capture-jpeg-quality-wrap"
                className="flex items-center gap-1.5 text-[10.5px]"
              >
                <span className={tokens.textMuted}>Quality</span>
                <input
                  type="range"
                  data-testid="wis-capture-jpeg-quality"
                  min={20}
                  max={100}
                  step={2}
                  disabled={isCapturing}
                  value={Math.round(jpegQuality * 100)}
                  onChange={(e) => setJpegQuality(Number(e.target.value) / 100)}
                  className="w-20 accent-violet-500"
                />
                <span className="w-8 font-mono text-[10px] tabular-nums">
                  {Math.round(jpegQuality * 100)}%
                </span>
              </label>
            )}

            <div
              className="flex flex-wrap items-center gap-1"
              role="group"
              aria-label="Capture backend"
            >
              <span className={`mr-1 text-[10px] font-medium ${tokens.textMuted}`}>
                Resolution:
              </span>
              <button
                type="button"
                data-testid="wis-capture-backend-standard"
                aria-pressed={effectiveBackend === 'extension-tab'}
                disabled={isCapturing}
                onClick={() => setBackend('extension-tab')}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                  effectiveBackend === 'extension-tab' ? tokens.pillActive : tokens.btn
                }`}
              >
                Standard (Active Tab)
              </button>
              <button
                type="button"
                data-testid="wis-capture-backend-companion"
                aria-pressed={effectiveBackend === 'companion-playwright'}
                disabled={isCapturing || !companionAvailable || mode === 'region'}
                title={
                  !companionAvailable
                    ? companionStatusLabel ||
                      'Connect Local Companion in Clone Page or Settings to enable isolated HiDPI captures'
                    : mode === 'region'
                      ? 'Region crop uses active tab capture'
                      : 'Isolated Playwright Chromium HiDPI render (fresh session)'
                }
                onClick={() => setBackend('companion-playwright')}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                  effectiveBackend === 'companion-playwright' ? tokens.pillActive : tokens.btn
                }`}
              >
                {companionAvailable ? 'High-Res (Companion)' : 'High-Res (Companion Offline)'}
              </button>
            </div>

            {effectiveBackend === 'companion-playwright' && (
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <label className="flex items-center gap-1">
                  <span className={tokens.textMuted}>DPR</span>
                  <select
                    data-testid="wis-capture-companion-dpr"
                    value={companionDpr}
                    disabled={isCapturing}
                    onChange={(e) => setCompanionDpr(Number(e.target.value))}
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${tokens.input}`}
                  >
                    <option value={1}>1x</option>
                    <option value={2}>2x Retina</option>
                    <option value={3}>3x Ultra</option>
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  <span className={tokens.textMuted}>Viewport</span>
                  <select
                    data-testid="wis-capture-companion-viewport"
                    value={companionViewportPreset}
                    disabled={isCapturing}
                    onChange={(e) =>
                      setCompanionViewportPreset(e.target.value as 'current' | '1440' | '1920')
                    }
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${tokens.input}`}
                  >
                    <option value="current">
                      Current ({currentViewport?.width ?? 1280}×{currentViewport?.height ?? 800})
                    </option>
                    <option value="1440">1440×900</option>
                    <option value="1920">1920×1080</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <div
            className={`mt-2 flex flex-wrap items-center gap-4 text-[11px] ${tokens.textSecondary}`}
          >
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                data-testid="wis-capture-hide-ui"
                checked={hideStudioUi}
                disabled={isCapturing}
                onChange={(e) => setHideStudioUi(e.target.checked)}
                className="accent-violet-500"
              />
              <span>Hide Studio UI during capture</span>
            </label>

            {mode === 'full-page' && effectiveBackend === 'extension-tab' && (
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  data-testid="wis-capture-hide-fixed"
                  checked={fixedHeaderHandling === 'hide-after-first'}
                  disabled={isCapturing}
                  onChange={(e) =>
                    setFixedHeaderHandling(e.target.checked ? 'hide-after-first' : 'keep-all')
                  }
                  className="accent-violet-500"
                />
                <span>Hide fixed/sticky bars after top slice</span>
              </label>
            )}
          </div>
        </details>
      </div>

      {!captureBridgeAvailable && (
        <div className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.bannerWarning}`}>
          Chrome tab capture bridge unavailable in standalone preview context. Open Web Inspector
          Studio inside an extension tab to capture real browser frames.
        </div>
      )}

      {(error || copyFailed) && (
        <div
          data-testid="wis-capture-error"
          role="alert"
          className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.bannerError}`}
        >
          {error ??
            'Unable to copy image to clipboard in this browser context. Use Download PNG instead.'}
        </div>
      )}

      {progress && isCapturing && (
        <div
          data-testid="wis-capture-progress"
          className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.subtleSurface}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{progress.message}</span>
            <span className="font-mono text-[10px] text-violet-400">
              Slice {progress.currentSlice}/{progress.totalSlices}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full bg-violet-500 transition-all"
              style={{
                width: `${Math.min(100, Math.round((progress.currentSlice / Math.max(1, progress.totalSlices)) * 100))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Main Split Body: Active Preview + Local IndexedDB History */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 md:grid-cols-12">
        <div
          className={`flex min-h-0 flex-col rounded-lg border p-2.5 md:col-span-7 ${tokens.subtleSurface}`}
        >
          {activeCapture ? (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="truncate text-xs font-semibold" title={activeCapture.label}>
                      {activeCapture.label}
                    </div>
                    <span
                      data-testid="wis-capture-completeness"
                      className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                        activeCapture.isComplete === false
                          ? tokens.bannerWarning
                          : tokens.bannerSuccess
                      }`}
                    >
                      {activeCapture.isComplete === false ? 'Partial · Capped' : 'Complete'}
                    </span>
                  </div>
                  <div
                    data-testid="wis-capture-metadata"
                    className={`mt-0.5 text-[10px] tabular-nums ${tokens.textMuted}`}
                  >
                    {activeCapture.width} × {activeCapture.height} px ·{' '}
                    {activeCapture.mimeType === 'image/jpeg' ? 'JPEG' : 'PNG'} ·{' '}
                    {formatBytes(activeCapture.byteSize)} · {activeCapture.sliceCount} slice
                    {activeCapture.sliceCount === 1 ? '' : 's'} · DPR{' '}
                    {activeCapture.devicePixelRatio}x ·{' '}
                    {activeCapture.backend === 'companion-playwright'
                      ? 'Companion Chromium'
                      : 'Active Tab'}
                    {activeCapture.captureDurationMs
                      ? ` · ${activeCapture.captureDurationMs}ms`
                      : ''}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    data-testid="wis-capture-download"
                    onClick={() =>
                      onDownloadPng(
                        activeCapture.dataUrl,
                        buildCaptureFilename(activeCapture.label, activeCapture.mimeType),
                      )
                    }
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                  >
                    <Download className="h-3 w-3" />
                    <span>{fileExtensionForMime(activeCapture.mimeType).toUpperCase()}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="wis-capture-copy"
                    title="Copy screenshot to clipboard (or press Ctrl+C)"
                    onClick={() => void handleCopy(activeCapture.id, activeCapture.dataUrl)}
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                  >
                    {copiedId === activeCapture.id ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedId === activeCapture.id ? 'Copied' : 'Copy (Ctrl+C)'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="wis-capture-save-library"
                    disabled={isSavedAlready}
                    onClick={() => void handleSave()}
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                  >
                    <Save className="h-3 w-3" />
                    <span>{isSavedAlready || savedNotice ? 'Saved' : 'Save'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="wis-capture-send-diff"
                    onClick={() => void onSendToVisualDiff('candidate', activeCapture)}
                    className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                  >
                    <GitCompare className="h-3 w-3" />
                    <span>Diff</span>
                  </button>
                </div>
              </div>

              <div
                data-testid="wis-capture-preview"
                className={`flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-md border p-2 ${tokens.divider} ${tokens.checkerboardClass}`}
              >
                <img
                  src={activeCapture.dataUrl}
                  alt={activeCapture.label}
                  className="max-h-60 max-w-full rounded border border-zinc-700/60 object-contain shadow"
                />
              </div>

              {activeCapture.exceededSafeLimits && !activeCapture.downscaled && (
                <div
                  data-testid="wis-capture-oversize-banner"
                  className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[10px] ${tokens.bannerWarning}`}
                >
                  <span className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Full height ({activeCapture.intendedWidth ?? activeCapture.width}×
                      {activeCapture.intendedHeight ?? activeCapture.height} px) exceeds safe
                      single-canvas bounds; kept 1:1 native sharpness without downscaling.
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid="wis-capture-scaled-alternative"
                    disabled={isCapturing}
                    onClick={() => onStartCapture(buildCaptureRequest('downscale'))}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium ${tokens.btn}`}
                  >
                    Capture Scaled Alternative
                  </button>
                </div>
              )}

              {activeCapture.limitations.length > 0 && (
                <ul className={`mt-2 space-y-0.5 text-[10px] ${tokens.textMuted}`}>
                  {activeCapture.limitations.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
              <Camera className="h-7 w-7 text-violet-400/70" aria-hidden="true" />
              <div className="text-xs font-medium">No screenshot captured in this session yet</div>
              <p className={`max-w-xs text-[11px] ${tokens.textMuted}`}>
                Capture the visible viewport, stitch a full-page scroll capture cleanly, or drag to
                crop a rectangular region. All PNGs stay local in extension IndexedDB.
              </p>
            </div>
          )}
        </div>

        {/* Right History / IndexedDB Library */}
        <div
          className={`flex min-h-0 flex-col rounded-lg border p-2.5 md:col-span-5 ${tokens.subtleSurface}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold">Saved Captures (IndexedDB)</div>
              <div className={`text-[10px] ${tokens.textMuted}`}>
                {quota
                  ? `${quota.captureCount}/${quota.limits.maxCaptures} items · ${formatBytes(quota.totalBytes)} used`
                  : `${savedCaptures.length} saved locally`}
              </div>
            </div>
            <button
              type="button"
              data-testid="wis-capture-export-zip"
              disabled={savedCaptures.length === 0}
              onClick={() => void onExportAllZip()}
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              <FolderArchive className="h-3 w-3" />
              <span>Export ZIP</span>
            </button>
          </div>

          <div
            data-testid="wis-capture-history"
            className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5"
          >
            {savedCaptures.length === 0 ? (
              <div className={`py-6 text-center text-[11px] ${tokens.textMuted}`}>
                Saved screenshots appear here across reloads.
              </div>
            ) : (
              savedCaptures.map((item) => {
                const isEditing = editingId === item.metadata.id;
                return (
                  <div
                    key={item.metadata.id}
                    data-testid={`wis-saved-capture-${item.metadata.id}`}
                    className={`flex items-center gap-2 rounded-md border p-1.5 ${tokens.cardSurface}`}
                  >
                    <button
                      type="button"
                      onClick={() => void onLoadSavedCapture(item.metadata.id)}
                      className="h-10 w-14 shrink-0 overflow-hidden rounded border border-zinc-700/60 bg-zinc-950"
                      title="Load screenshot into preview"
                    >
                      <img
                        src={item.thumbnailDataUrl}
                        alt={item.metadata.label}
                        className="h-full w-full object-cover"
                      />
                    </button>

                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <form
                          className="flex items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void onRenameSavedCapture(item.metadata.id, editingLabel).then(() => {
                              setEditingId(null);
                            });
                          }}
                        >
                          <input
                            type="text"
                            value={editingLabel}
                            autoFocus
                            onChange={(e) => setEditingLabel(e.target.value)}
                            className={`w-full rounded border px-1.5 py-0.5 text-[11px] ${tokens.input}`}
                          />
                          <button
                            type="submit"
                            className="rounded bg-violet-600 px-1.5 py-0.5 text-[10px] font-medium text-white"
                          >
                            OK
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onLoadSavedCapture(item.metadata.id)}
                          className="block w-full truncate text-left text-[11px] font-medium hover:text-violet-400"
                        >
                          {item.metadata.label}
                        </button>
                      )}
                      <div className={`text-[10px] ${tokens.textMuted}`}>
                        {item.metadata.width}×{item.metadata.height} ·{' '}
                        {formatBytes(item.metadata.byteSize)}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        title="Use as Baseline in Visual Diff"
                        onClick={() => void onSendToVisualDiff('baseline', item)}
                        className={`rounded p-1 hover:bg-violet-500/20 ${tokens.iconBtn}`}
                      >
                        <GitCompare className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Rename capture"
                        onClick={() => {
                          setEditingId(item.metadata.id);
                          setEditingLabel(item.metadata.label);
                        }}
                        className={`rounded p-1 ${tokens.iconBtn}`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete capture"
                        data-testid={`wis-delete-capture-${item.metadata.id}`}
                        onClick={() => void onDeleteSavedCapture(item.metadata.id)}
                        className="rounded p-1 text-rose-400/80 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
