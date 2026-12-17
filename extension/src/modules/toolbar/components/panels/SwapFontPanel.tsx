import type {
  EditHistoryStatus,
  SwapFontAvailabilityStatus,
  SwapFontDetectionResult,
  SwapFontTargetScope,
} from '@wis/shared-types';
import { AlertTriangle, Check, Crosshair, Eye, RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { EditHistoryBar } from './EditHistoryBar.js';

interface SwapFontPanelProps {
  readonly data: SwapFontDetectionResult | null;
  readonly selectedNodeId: string | null;
  readonly historyStatus: EditHistoryStatus;
  readonly isPicking: boolean;
  readonly isDark: boolean;
  readonly onTogglePicker: () => void;
  readonly onRescan: () => void;
  readonly onCheckCustomFont: (family: string) => {
    readonly status: SwapFontAvailabilityStatus;
    readonly note: string;
  };
  readonly onPreviewFont: (scope: SwapFontTargetScope, cssFontFamily: string) => number;
  readonly onClearPreview: () => void;
  readonly onApplyFont: (
    scope: SwapFontTargetScope,
    cssFontFamily: string,
  ) => { readonly ok: boolean; readonly appliedCount: number; readonly error?: string };
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
}

function statusBadgeLabel(status: SwapFontAvailabilityStatus): string {
  switch (status) {
    case 'loaded':
      return 'Loaded';
    case 'system-available':
      return 'System';
    case 'declared-unconfirmed':
      return 'Unconfirmed';
    case 'unavailable':
      return 'Unavailable';
  }
}

export function SwapFontPanel({
  data,
  selectedNodeId,
  historyStatus,
  isPicking,
  isDark,
  onTogglePicker,
  onRescan,
  onCheckCustomFont,
  onPreviewFont,
  onClearPreview,
  onApplyFont,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
}: SwapFontPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [scope, setScope] = useState<SwapFontTargetScope>(selectedNodeId ? 'selected' : 'headings');
  const [selectedCssValue, setSelectedCssValue] = useState<string>('');
  const [customFontInput, setCustomFontInput] = useState<string>('');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [feedback, setFeedback] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );

  useEffect(() => {
    return () => {
      onClearPreview();
    };
  }, [onClearPreview]);

  const customCheck = useMemo(
    () => (customFontInput.trim() ? onCheckCustomFont(customFontInput.trim()) : null),
    [customFontInput, onCheckCustomFont],
  );

  const activeFontValue = customFontInput.trim() || selectedCssValue;

  const handlePreview = () => {
    if (!activeFontValue) return;
    if (isPreviewing) {
      onClearPreview();
      setIsPreviewing(false);
      setFeedback({ ok: true, text: 'Font preview cleared.' });
      return;
    }
    const count = onPreviewFont(scope, activeFontValue);
    if (count === 0) {
      setFeedback({
        ok: false,
        text:
          scope === 'selected'
            ? 'Select a page element first or switch scope to Headings / Body.'
            : 'No matching target elements found for this scope.',
      });
      return;
    }
    setIsPreviewing(true);
    setFeedback({
      ok: true,
      text: `Previewing font on ${count} element(s). Weight, size, line-height & tracking preserved.`,
    });
  };

  const handleApply = () => {
    if (!activeFontValue) return;
    const res = onApplyFont(scope, activeFontValue);
    setIsPreviewing(false);
    if (res.ok) {
      setFeedback({
        ok: true,
        text: `Applied font-family to ${res.appliedCount} element(s) (Undo/Redo supported).`,
      });
    } else {
      setFeedback({ ok: false, text: res.error ?? 'Failed to apply font.' });
    }
  };

  return (
    <div
      data-testid="wis-panel-swap-font"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="wis-swap-font-pick"
            onClick={() => {
              setScope('selected');
              onTogglePicker();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${
              isPicking ? tokens.pillActive : tokens.btn
            }`}
          >
            <Crosshair className="h-3 w-3" aria-hidden="true" />
            <span>{isPicking ? 'Picking…' : 'Pick Target'}</span>
          </button>
          <button
            type="button"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>

        <EditHistoryBar
          status={historyStatus}
          isDark={isDark}
          selectedNodeId={selectedNodeId}
          selectedElementModifiedCount={0}
          onUndo={onUndo}
          onRedo={onRedo}
          onResetElement={onResetElement}
          onResetPage={onResetPage}
        />
      </div>

      {/* Scope & Current Observed Fonts */}
      <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
        <div className="flex flex-wrap items-center gap-1">
          <span className={`text-[9.5px] font-semibold ${tokens.textMuted}`}>Target Scope:</span>
          {(['selected', 'headings', 'body'] as const).map((s) => (
            <button
              key={s}
              type="button"
              data-testid={`wis-swap-scope-${s}`}
              aria-pressed={scope === s}
              onClick={() => {
                onClearPreview();
                setIsPreviewing(false);
                setScope(s);
              }}
              className={`rounded border px-2 py-0.5 text-[10px] capitalize ${
                scope === s ? tokens.pillActive : tokens.btn
              }`}
            >
              {s === 'selected'
                ? 'Selected Element'
                : s === 'headings'
                  ? 'Headings (h1–h6)'
                  : 'Body'}
            </button>
          ))}
        </div>
        {data && (
          <div
            className={`grid grid-cols-1 gap-0.5 text-[9.5px] sm:grid-cols-3 ${tokens.textMuted}`}
          >
            <div className="truncate">
              Selected: <code>{data.selectedFontFamily ?? 'None'}</code>
            </div>
            <div className="truncate">
              Headings: <code>{data.headingFontFamily ?? 'None'}</code>
            </div>
            <div className="truncate">
              Body: <code>{data.bodyFontFamily ?? 'None'}</code>
            </div>
          </div>
        )}
      </div>

      {/* Custom Font Input with Honest Availability Check */}
      <div className={`space-y-1 rounded-lg border p-2 ${tokens.cardSurface}`}>
        <label className="flex flex-col gap-0.5">
          <span className={`text-[9.5px] ${tokens.textMuted}`}>
            Custom Font Family (verifies availability via <code>document.fonts</code>)
          </span>
          <input
            type="text"
            data-testid="wis-swap-font-custom-input"
            placeholder='e.g. Georgia, serif or "JetBrains Mono", monospace'
            value={customFontInput}
            onChange={(e) => {
              setCustomFontInput(e.target.value);
              setFeedback(null);
            }}
            className={`rounded border px-2 py-1 text-[10.5px] ${tokens.input}`}
          />
        </label>
        {customCheck && (
          <div
            data-testid="wis-swap-font-custom-status"
            className={`flex items-center gap-1 text-[9.5px] ${
              customCheck.status === 'unavailable' || customCheck.status === 'declared-unconfirmed'
                ? tokens.textWarning
                : tokens.textSuccess
            }`}
          >
            {(customCheck.status === 'unavailable' ||
              customCheck.status === 'declared-unconfirmed') && (
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span>
              <strong>{statusBadgeLabel(customCheck.status)}:</strong> {customCheck.note}
            </span>
          </div>
        )}
      </div>

      {/* Candidate List */}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-0.5">
        {(data?.candidates ?? []).map((cand) => {
          const isChosen = !customFontInput.trim() && selectedCssValue === cand.cssValue;
          return (
            <button
              key={cand.id}
              type="button"
              data-testid={`wis-swap-cand-${cand.id}`}
              onClick={() => {
                setCustomFontInput('');
                setSelectedCssValue(cand.cssValue);
                setFeedback(null);
                if (isPreviewing) {
                  onPreviewFont(scope, cand.cssValue);
                }
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left transition ${
                isChosen ? tokens.pillActive : tokens.cardSurface
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-semibold">{cand.family}</span>
                  <span className={`text-[9px] ${tokens.textMuted}`}>
                    {cand.source === 'page-font' ? 'Page' : 'System'}
                  </span>
                </div>
                <div
                  className={`truncate text-[11px] ${tokens.textSecondary}`}
                  style={{ fontFamily: cand.cssValue }}
                >
                  The quick brown fox jumps over 0123456789
                </div>
              </div>
              <span
                title={cand.availabilityNote}
                className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                  cand.availability === 'loaded' || cand.availability === 'system-available'
                    ? tokens.bannerSuccess
                    : tokens.bannerWarning
                }`}
              >
                {statusBadgeLabel(cand.availability)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Preview & Apply Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="wis-swap-font-preview-btn"
          disabled={!activeFontValue}
          onClick={handlePreview}
          className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium disabled:opacity-40 ${
            isPreviewing ? tokens.pillActive : tokens.btn
          }`}
        >
          <Eye className="h-3 w-3" aria-hidden="true" />
          <span>{isPreviewing ? 'Cancel Preview' : 'Preview Font'}</span>
        </button>

        <button
          type="button"
          data-testid="wis-swap-font-apply-btn"
          disabled={!activeFontValue}
          onClick={handleApply}
          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-medium disabled:opacity-40 ${tokens.btnPrimary}`}
        >
          <Check className="h-3 w-3" aria-hidden="true" />
          <span>Apply Font</span>
        </button>

        {isPreviewing && (
          <button
            type="button"
            onClick={() => {
              onClearPreview();
              setIsPreviewing(false);
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" /> Revert Preview
          </button>
        )}
      </div>

      {feedback && (
        <div
          data-testid="wis-swap-font-feedback"
          className={`rounded border px-2 py-1 text-[10px] ${
            feedback.ok ? tokens.bannerSuccess : tokens.bannerError
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}
