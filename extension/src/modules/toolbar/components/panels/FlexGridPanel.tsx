import type { LayoutContainerInfo, LayoutScanResult } from '@wis/shared-types';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';

interface FlexGridPanelProps {
  readonly data: LayoutScanResult | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
  readonly onHighlight: (container: LayoutContainerInfo | null, showAll: boolean) => void;
  readonly onInspectNode: (nodeId: string) => void;
}

export function FlexGridPanel({
  data,
  isDark,
  onRescan,
  onHighlight,
  onInspectNode,
}: FlexGridPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const tokens = getStudioTokens(isDark);
  const muted = tokens.textMuted;
  const btn = tokens.btn;

  const handleToggleAll = () => {
    const next = !showAll;
    setShowAll(next);
    const active = data?.containers.find((c) => c.nodeId === selectedId) ?? null;
    onHighlight(active, next);
  };

  return (
    <div
      data-testid="wis-panel-flex-grid"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-semibold">
          Flex & Grid ({data?.containers.length ?? 0} containers)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="wis-layout-show-all"
            onClick={handleToggleAll}
            className={`rounded border px-2 py-0.5 text-[10px] ${
              showAll ? tokens.pillActive : btn
            }`}
          >
            {showAll ? 'Hide Overlays' : 'Overlay All'}
          </button>
          <button
            type="button"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>
      </div>

      {!data ? (
        <p className={muted}>Scanning flex and grid containers...</p>
      ) : data.containers.length === 0 ? (
        <p className={muted}>No visible flex or grid containers detected on this page.</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
          {data.containers.map((container) => {
            const active = selectedId === container.nodeId;
            return (
              <div
                key={container.nodeId}
                data-testid="wis-layout-item"
                onMouseEnter={() => onHighlight(container, showAll)}
                onMouseLeave={() => {
                  const pinned = data.containers.find((c) => c.nodeId === selectedId) ?? null;
                  onHighlight(pinned, showAll);
                }}
                className={`rounded border p-2 text-[10px] ${
                  active ? 'border-violet-500 bg-violet-500/10' : 'border-zinc-700/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextId = active ? null : container.nodeId;
                      setSelectedId(nextId);
                      onHighlight(nextId ? container : null, showAll);
                    }}
                    className="flex min-w-0 items-center gap-1.5 text-left"
                  >
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                        container.kind === 'grid'
                          ? tokens.badgeAccent
                          : isDark
                            ? 'bg-cyan-500/20 text-cyan-300'
                            : 'bg-cyan-100 text-cyan-800'
                      }`}
                    >
                      {container.kind}
                    </span>
                    <span className="truncate font-mono font-semibold">{container.label}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onInspectNode(container.nodeId)}
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] ${btn}`}
                  >
                    Inspect
                  </button>
                </div>

                <div
                  className={`mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[9.5px] ${muted}`}
                >
                  <span>dir: {container.direction}</span>
                  <span>align: {container.alignItems}</span>
                  <span>justify: {container.justifyContent}</span>
                  {container.kind === 'flex' && <span>wrap: {container.wrap}</span>}
                  <span>
                    gap: {container.rowGap} / {container.columnGap}
                  </span>
                </div>
                {container.kind === 'grid' && (
                  <div className={`mt-0.5 font-mono text-[9.5px] ${muted}`}>
                    tracks: cols [{container.gridTemplateColumns}] · rows [
                    {container.gridTemplateRows}]
                    {container.gridTemplateAreas.length > 0 &&
                      ` · areas: ${container.gridTemplateAreas.join(' | ')}`}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
