import type { EditHistoryStatus } from '@wis/shared-types';
import { Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';

interface EditHistoryBarProps {
  readonly status: EditHistoryStatus;
  readonly isDark: boolean;
  readonly selectedNodeId: string | null;
  readonly selectedElementModifiedCount: number;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
}

function isTextInputLike(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return (
      target.type !== 'button' &&
      target.type !== 'checkbox' &&
      target.type !== 'range' &&
      target.type !== 'color'
    );
  }
  const ce = target.closest('[contenteditable]');
  if (ce) {
    const val = ce.getAttribute('contenteditable')?.trim().toLowerCase();
    return val === '' || val === 'true' || val === 'plaintext-only';
  }
  return false;
}

export function EditHistoryBar({
  status,
  isDark,
  selectedNodeId,
  selectedElementModifiedCount,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
}: EditHistoryBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const latestRef = useRef({ status, onUndo, onRedo });
  useLayoutEffect(() => {
    latestRef.current = { status, onUndo, onRedo };
  }, [status, onUndo, onRedo]);

  useEffect(() => {
    const rootNode = barRef.current?.getRootNode();
    const target: EventTarget =
      rootNode instanceof ShadowRoot || rootNode instanceof Document ? rootNode : window;

    const onKeyDown = (rawEvent: Event) => {
      const event = rawEvent as KeyboardEvent;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;

      const path = event.composedPath();
      const firstTarget = path[0] ?? event.target;
      if (isTextInputLike(firstTarget)) return;

      const insideToolbar =
        rootNode instanceof ShadowRoot ||
        path.some(
          (node) =>
            node instanceof Element &&
            (node.hasAttribute('data-wis-ui') ||
              node.tagName.toLowerCase() === 'web-inspector-studio-host'),
        );
      if (!insideToolbar) return;

      const current = latestRef.current;
      if (key === 'z' && !event.shiftKey) {
        if (!current.status.canUndo) return;
        event.preventDefault();
        event.stopPropagation();
        current.onUndo();
        return;
      }

      if ((key === 'z' && event.shiftKey) || key === 'y') {
        if (!current.status.canRedo) return;
        event.preventDefault();
        event.stopPropagation();
        current.onRedo();
      }
    };

    target.addEventListener('keydown', onKeyDown, true);
    return () => target.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/60 disabled:opacity-40 disabled:pointer-events-none'
    : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:border-violet-500 disabled:opacity-40 disabled:pointer-events-none';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';

  return (
    <div
      ref={barRef}
      data-testid="wis-edit-history-bar"
      className={`flex flex-wrap items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 ${
        isDark ? 'border-zinc-800 bg-zinc-900/70' : 'border-zinc-200 bg-zinc-50'
      }`}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="wis-edit-undo"
          disabled={!status.canUndo}
          title={status.undoLabel ? `Undo: ${status.undoLabel} (Ctrl+Z)` : 'Nothing to undo'}
          onClick={onUndo}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${btn}`}
        >
          <Undo2 className="h-3 w-3" aria-hidden="true" />
          Undo
        </button>

        <button
          type="button"
          data-testid="wis-edit-redo"
          disabled={!status.canRedo}
          title={status.redoLabel ? `Redo: ${status.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo'}
          onClick={onRedo}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${btn}`}
        >
          <Redo2 className="h-3 w-3" aria-hidden="true" />
          Redo
        </button>

        <span data-testid="wis-edit-active-count" className={`ml-1 text-[10px] ${muted}`}>
          {status.totalActiveEdits} {status.totalActiveEdits === 1 ? 'edit' : 'edits'}
          {status.totalEditedElements > 0 ? ` · ${status.totalEditedElements} el` : ''}
        </span>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          data-testid="wis-edit-reset-element"
          disabled={!selectedNodeId || selectedElementModifiedCount === 0}
          title="Reset all edits on selected element"
          onClick={onResetElement}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${btn}`}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Reset El
        </button>

        <button
          type="button"
          data-testid="wis-edit-reset-page"
          disabled={status.totalActiveEdits === 0}
          title="Reset all page edits"
          onClick={onResetPage}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${btn}`}
        >
          <Trash2 className="h-3 w-3" aria-hidden="true" />
          Reset Page
        </button>
      </div>
    </div>
  );
}
