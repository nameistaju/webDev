import type { ToolDefinition } from '@wis/shared-types';
import { Clock3, X } from 'lucide-react';
import { ToolIcon } from './ToolIcon.js';

interface PlannedToolCardProps {
  readonly tool: ToolDefinition;
  readonly isDark: boolean;
  readonly onDismiss: () => void;
}

export function PlannedToolCard({ tool, isDark, onDismiss }: PlannedToolCardProps) {
  return (
    <div
      data-testid="wis-planned-card"
      data-tool-id={tool.id}
      className={`mt-2 flex items-start justify-between gap-2.5 rounded-lg border px-2.5 py-2 text-[11px] ${
        isDark
          ? 'border-zinc-800 bg-zinc-900/95 text-zinc-200'
          : 'border-zinc-200 bg-zinc-50 text-zinc-800'
      }`}
    >
      <div className="flex min-w-0 items-start gap-2">
        <div
          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
            isDark
              ? 'border-zinc-700 bg-zinc-800 text-violet-400'
              : 'border-zinc-300 bg-white text-violet-600'
          }`}
        >
          <ToolIcon id={tool.id} className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">{tool.label}</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wide uppercase ${
                isDark
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : 'bg-amber-100 text-amber-800 border border-amber-300'
              }`}
            >
              <Clock3 className="h-2.5 w-2.5" aria-hidden="true" />
              Planned · Phase {tool.plannedPhase}
            </span>
          </div>
          <p
            className={`mt-0.5 text-[11px] leading-snug ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}
          >
            {tool.description}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss tool details"
        className={`shrink-0 rounded p-1 transition ${
          isDark
            ? 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            : 'text-zinc-500 hover:bg-zinc-200'
        }`}
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
