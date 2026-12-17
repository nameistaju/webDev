import type { ArrangeLayoutSnapshot, EditHistoryStatus } from '@wis/shared-types';
import { AlertTriangle, Check, Crosshair, Eye, Layers, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { EditHistoryBar } from './EditHistoryBar.js';

interface ArrangePanelProps {
  readonly snapshot: ArrangeLayoutSnapshot | null;
  readonly historyStatus: EditHistoryStatus;
  readonly isPicking: boolean;
  readonly isDark: boolean;
  readonly onTogglePicker: () => void;
  readonly onPreview: (nodeId: string, styles: Readonly<Record<string, string>>) => boolean;
  readonly onClearPreview: () => void;
  readonly onApply: (
    nodeId: string,
    styles: Readonly<Record<string, string>>,
  ) => { readonly ok: boolean; readonly errors: readonly string[] };
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
}

export function ArrangePanel({
  snapshot,
  historyStatus,
  isPicking,
  isDark,
  onTogglePicker,
  onPreview,
  onClearPreview,
  onApply,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
}: ArrangePanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [draftNodeId, setDraftNodeId] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [feedback, setFeedback] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );

  // Reset draft whenever selected node changes
  const activeDraft = draftNodeId === (snapshot?.nodeId ?? null) ? draft : {};

  useEffect(() => {
    return () => {
      onClearPreview();
    };
  }, [onClearPreview]);

  const setField = (prop: string, value: string) => {
    if (!snapshot) return;
    const next = { ...activeDraft, [prop]: value };
    setDraftNodeId(snapshot.nodeId);
    setDraft(next);
    setFeedback(null);
    if (isPreviewing) {
      onPreview(snapshot.nodeId, next);
    }
  };

  const currentVal = (prop: string, fallback: string): string => activeDraft[prop] ?? fallback;

  const effectiveDisplay = snapshot ? currentVal('display', snapshot.display) : 'block';
  const effectivePosition = snapshot ? currentVal('position', snapshot.position) : 'static';
  const isFlex = effectiveDisplay === 'flex' || effectiveDisplay === 'inline-flex';
  const isGrid = effectiveDisplay === 'grid' || effectiveDisplay === 'inline-grid';
  const hasDraft = Object.keys(activeDraft).length > 0;

  const handleTogglePreview = () => {
    if (!snapshot || !hasDraft) return;
    if (isPreviewing) {
      onClearPreview();
      setIsPreviewing(false);
      setFeedback({ ok: true, text: 'Preview cleared; original layout restored.' });
    } else {
      const ok = onPreview(snapshot.nodeId, activeDraft);
      setIsPreviewing(ok);
      setFeedback(
        ok
          ? { ok: true, text: `Previewing ${Object.keys(activeDraft).length} layout change(s).` }
          : { ok: false, text: 'Unable to preview layout on detached element.' },
      );
    }
  };

  const handleApply = () => {
    if (!snapshot || !hasDraft) return;
    const res = onApply(snapshot.nodeId, activeDraft);
    setIsPreviewing(false);
    if (res.ok) {
      setDraft({});
      setFeedback({ ok: true, text: 'Layout changes applied (Undo/Redo supported).' });
    } else {
      setFeedback({ ok: false, text: res.errors.join(' · ') });
    }
  };

  return (
    <div data-testid="wis-panel-arrange" className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="wis-arrange-pick-btn"
          onClick={onTogglePicker}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
            isPicking ? tokens.pillActive : tokens.btn
          }`}
        >
          <Crosshair className="h-3 w-3" aria-hidden="true" />
          <span>{isPicking ? 'Picking Element…' : 'Pick Element'}</span>
        </button>

        <EditHistoryBar
          status={historyStatus}
          isDark={isDark}
          selectedNodeId={snapshot?.nodeId ?? null}
          selectedElementModifiedCount={0}
          onUndo={onUndo}
          onRedo={onRedo}
          onResetElement={onResetElement}
          onResetPage={onResetPage}
        />
      </div>

      {!snapshot ? (
        <div className={`rounded-lg border p-3 text-[11px] ${tokens.cardSurface}`}>
          <div className="font-semibold">Visual Layout Arrangement</div>
          <p className={`mt-1 text-[10.5px] ${tokens.textMuted}`}>
            Click <strong>Pick Element</strong> and select any container or item on the page to
            inspect its Flexbox/Grid/Positioning relationships, preview alignment &amp; spacing
            changes, and apply with full Undo/Redo.
          </p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          {/* Target Summary */}
          <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold">
                <Layers className="h-3 w-3 text-violet-400" aria-hidden="true" />
                {snapshot.selector}
              </span>
              <span className={`text-[9.5px] ${tokens.textMuted}`}>
                display: <code>{snapshot.display}</code> · parent:{' '}
                <code>{snapshot.parentDisplay}</code> · {snapshot.childCount} child(ren)
              </span>
            </div>
          </div>

          {/* Conflict Warnings */}
          {snapshot.conflicts.length > 0 && !isFlex && !isGrid && (
            <div
              data-testid="wis-arrange-conflicts"
              className={`space-y-0.5 rounded border p-2 text-[10px] ${tokens.bannerWarning}`}
            >
              {snapshot.conflicts.map((c) => (
                <div key={c.code} className="flex items-start gap-1">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{c.message}</span>
                </div>
              ))}
            </div>
          )}

          {/* Container Display & Direction */}
          <div
            className={`grid grid-cols-2 gap-2 rounded-lg border p-2.5 sm:grid-cols-3 ${tokens.cardSurface}`}
          >
            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Display</span>
              <select
                data-testid="wis-arrange-display"
                value={effectiveDisplay}
                onChange={(e) => setField('display', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] ${tokens.input}`}
              >
                {['block', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid'].map(
                  (v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Flex Direction</span>
              <select
                data-testid="wis-arrange-flex-direction"
                disabled={!isFlex}
                value={currentVal('flex-direction', snapshot.flexDirection)}
                onChange={(e) => setField('flex-direction', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              >
                {['row', 'row-reverse', 'column', 'column-reverse'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Flex Wrap</span>
              <select
                data-testid="wis-arrange-flex-wrap"
                disabled={!isFlex}
                value={currentVal('flex-wrap', snapshot.flexWrap)}
                onChange={(e) => setField('flex-wrap', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              >
                {['nowrap', 'wrap', 'wrap-reverse'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>
                Distribute (justify-content)
              </span>
              <select
                data-testid="wis-arrange-justify"
                disabled={!isFlex && !isGrid}
                value={currentVal('justify-content', snapshot.justifyContent)}
                onChange={(e) => setField('justify-content', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              >
                {[
                  'flex-start',
                  'center',
                  'flex-end',
                  'space-between',
                  'space-around',
                  'space-evenly',
                  'stretch',
                ].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Align (align-items)</span>
              <select
                data-testid="wis-arrange-align"
                disabled={!isFlex && !isGrid}
                value={currentVal('align-items', snapshot.alignItems)}
                onChange={(e) => setField('align-items', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              >
                {['stretch', 'flex-start', 'center', 'flex-end', 'baseline'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Gap (e.g. 12px, 1rem)</span>
              <input
                type="text"
                data-testid="wis-arrange-gap"
                disabled={!isFlex && !isGrid}
                value={currentVal('gap', snapshot.gap)}
                onChange={(e) => setField('gap', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              />
            </label>
          </div>

          {/* Grid Tracks & Positioning */}
          <div
            className={`grid grid-cols-2 gap-2 rounded-lg border p-2.5 sm:grid-cols-3 ${tokens.cardSurface}`}
          >
            <label className="col-span-2 flex flex-col gap-0.5 sm:col-span-3">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>
                Grid Columns (grid-template-columns)
              </span>
              <div className="flex flex-wrap gap-1">
                <input
                  type="text"
                  data-testid="wis-arrange-grid-cols"
                  disabled={!isGrid}
                  value={currentVal('grid-template-columns', snapshot.gridTemplateColumns)}
                  onChange={(e) => setField('grid-template-columns', e.target.value)}
                  className={`min-w-[140px] flex-1 rounded border px-1.5 py-1 font-mono text-[10px] disabled:opacity-50 ${tokens.input}`}
                />
                {['repeat(2, 1fr)', 'repeat(3, 1fr)', 'repeat(auto-fit, minmax(220px, 1fr))'].map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!isGrid}
                      onClick={() => setField('grid-template-columns', preset)}
                      className={`rounded border px-1.5 py-0.5 text-[9.5px] disabled:opacity-40 ${tokens.btn}`}
                    >
                      {preset.startsWith('repeat(auto') ? 'Auto-fit' : preset}
                    </button>
                  ),
                )}
              </div>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Position</span>
              <select
                data-testid="wis-arrange-position"
                value={effectivePosition}
                onChange={(e) => setField('position', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] ${tokens.input}`}
              >
                {['static', 'relative', 'absolute', 'sticky', 'fixed'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Align Self (Item)</span>
              <select
                disabled={!snapshot.parentIsFlexOrGrid}
                value={currentVal('align-self', snapshot.alignSelf)}
                onChange={(e) => setField('align-self', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              >
                {['auto', 'stretch', 'flex-start', 'center', 'flex-end', 'baseline'].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-0.5">
              <span className={`text-[9.5px] ${tokens.textMuted}`}>Order (Item)</span>
              <input
                type="number"
                disabled={!snapshot.parentIsFlexOrGrid}
                value={currentVal('order', snapshot.order)}
                onChange={(e) => setField('order', e.target.value)}
                className={`rounded border px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${tokens.input}`}
              />
            </label>
          </div>

          {/* Preview & Apply Bar */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="wis-arrange-preview-btn"
              disabled={!hasDraft}
              onClick={handleTogglePreview}
              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium disabled:opacity-40 ${
                isPreviewing ? tokens.pillActive : tokens.btn
              }`}
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              <span>{isPreviewing ? 'Stop Preview' : 'Preview Layout'}</span>
            </button>

            <button
              type="button"
              data-testid="wis-arrange-apply-btn"
              disabled={!hasDraft}
              onClick={handleApply}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-medium disabled:opacity-40 ${tokens.btnPrimary}`}
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Apply Changes</span>
            </button>

            {hasDraft && (
              <button
                type="button"
                onClick={() => {
                  onClearPreview();
                  setIsPreviewing(false);
                  setDraft({});
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" /> Discard Draft
              </button>
            )}
          </div>

          {feedback && (
            <div
              data-testid="wis-arrange-feedback"
              className={`rounded border px-2 py-1 text-[10px] ${
                feedback.ok ? tokens.bannerSuccess : tokens.bannerError
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
