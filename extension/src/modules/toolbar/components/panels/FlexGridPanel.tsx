import type { LayoutContainerInfo, LayoutScanResult } from '@wis/shared-types';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';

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

  const surface = isDark ? 'border-zinc-800 bg-zinc-900/80' : 'border-zinc-200 bg-zinc-50';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/50'
    : 'border-zinc-300 bg-white text-zinc-800 hover:border-violet-500/60';

  const handleToggleAll = () => {
    const next = !showAll;
    setShowAll(next);
    const active = data?.containers.find((c) => c.nodeId === selectedId) ?? null;
    onHighlight(active, next);
  };

  return (
    <div
      data-testid="wis-panel-flex-grid"
      className={`mt-2 rounded-lg border p-2.5 text-[11px] ${surface}`}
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
              showAll ? 'border-violet-500 bg-violet-500/20 text-violet-300' : btn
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
        <div className="max-h-[250px] space-y-1.5 overflow-y-auto pr-1">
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
                          ? 'bg-violet-500/20 text-violet-300'
                          : 'bg-cyan-500/20 text-cyan-300'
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
