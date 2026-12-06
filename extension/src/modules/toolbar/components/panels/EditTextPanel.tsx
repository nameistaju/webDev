import type { EditHistoryStatus, EditableElementSnapshot } from '@wis/shared-types';
import { AlertTriangle, MousePointerClick, RotateCcw } from 'lucide-react';
import { EditHistoryBar } from './EditHistoryBar.js';

interface EditTextPanelProps {
  readonly snapshot: EditableElementSnapshot | null;
  readonly historyStatus: EditHistoryStatus;
  readonly isPicking: boolean;
  readonly isDark: boolean;
  readonly onTogglePicker: () => void;
  readonly onUpdateTextNode: (textIndex: number, nextText: string) => void;
  readonly onResetText: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
}

export function EditTextPanel({
  snapshot,
  historyStatus,
  isPicking,
  isDark,
  onTogglePicker,
  onUpdateTextNode,
  onResetText,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
}: EditTextPanelProps) {
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/60'
    : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:border-violet-500';
  const surface = isDark ? 'border-zinc-800 bg-zinc-900/75' : 'border-zinc-200 bg-white';
  const inputSurface = isDark
    ? 'border-zinc-700 bg-zinc-950 text-zinc-100 focus:border-violet-500'
    : 'border-zinc-300 bg-white text-zinc-900 focus:border-violet-500';

  const elementModCount = snapshot ? snapshot.modifiedStyleCount + snapshot.modifiedTextCount : 0;

  return (
    <div
      data-testid="wis-edit-text-panel"
      className={`mt-2 space-y-2 rounded-lg border p-2.5 text-xs ${surface}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="wis-edit-text-pick"
          onClick={onTogglePicker}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${
            isPicking ? 'border-violet-500 bg-violet-500/20 text-violet-300' : btn
          }`}
        >
          <MousePointerClick className="h-3 w-3" aria-hidden="true" />
          {isPicking ? 'Picking Text...' : 'Pick Element'}
        </button>

        {snapshot && snapshot.modifiedTextCount > 0 && (
          <button
            type="button"
            data-testid="wis-edit-text-reset"
            onClick={onResetText}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] ${btn}`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset Text
          </button>
        )}
      </div>

      <EditHistoryBar
        status={historyStatus}
        isDark={isDark}
        selectedNodeId={snapshot?.nodeId ?? null}
        selectedElementModifiedCount={elementModCount}
        onUndo={onUndo}
        onRedo={onRedo}
        onResetElement={onResetElement}
        onResetPage={onResetPage}
      />

      {!snapshot ? (
        <p data-testid="wis-edit-text-empty" className={`py-2 text-[11px] ${muted}`}>
          Click any element on the page to edit its visible text safely without altering child DOM
          structure.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-zinc-700/40 pb-1.5">
            <span
              data-testid="wis-edit-text-target"
              className="font-mono text-[10.5px] font-semibold text-violet-400"
            >
              {snapshot.label}
            </span>
            <span className={`text-[10px] ${muted}`}>
              {snapshot.textCapability === 'editable-direct'
                ? 'Direct text'
                : snapshot.textCapability === 'editable-nodes'
                  ? `Nested (${snapshot.textNodes.length} text nodes · child elements preserved)`
                  : 'Not editable'}
            </span>
          </div>

          {snapshot.textCapability === 'unsafe' ? (
            <div
              data-testid="wis-edit-text-unsafe"
              className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[10.5px] text-amber-300"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{snapshot.textReason ?? 'Selected element cannot safely be edited.'}</span>
            </div>
          ) : (
            <div className="max-h-[210px] space-y-2 overflow-y-auto pr-1">
              {snapshot.textNodes.map((entry) => {
                const modified = entry.currentText !== entry.originalText;
                const rows = Math.min(4, Math.max(1, entry.currentText.split('\n').length));
                return (
                  <div key={entry.index} className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-mono text-violet-400">
                        Text #{entry.index + 1} (&lt;{entry.parentTag}&gt;)
                      </span>
                      {modified && (
                        <span className={muted}>
                          Orig: &ldquo;{entry.originalText.slice(0, 28)}
                          {entry.originalText.length > 28 ? '…' : ''}&rdquo;
                        </span>
                      )}
                    </div>
                    <textarea
                      data-testid={`wis-edit-text-input-${entry.index}`}
                      aria-label={`Edit text node ${entry.index + 1}`}
                      rows={rows}
                      value={entry.currentText}
                      onChange={(e) => onUpdateTextNode(entry.index, e.target.value)}
                      className={`w-full resize-y rounded border px-2 py-1 font-sans text-[11px] outline-none ${inputSurface}`}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
