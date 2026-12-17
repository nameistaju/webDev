import type { DomLayerNode, DomTreeSnapshot } from '@wis/shared-types';
import { ChevronDown, ChevronRight, Eye, EyeOff, RefreshCw, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { searchDomTree } from '../../../inspection-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';

interface DomLayersPanelProps {
  readonly snapshot: DomTreeSnapshot | null;
  readonly selectedNodeId: string | null;
  readonly isDark: boolean;
  readonly onRefresh: () => void;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onHoverNode: (nodeId: string | null) => void;
  readonly onToggleHide: (nodeId: string) => void;
  readonly onRestoreHidden: () => void;
  readonly onInspectNode?: (nodeId: string) => void;
}

export function DomLayersPanel({
  snapshot,
  selectedNodeId,
  isDark,
  onRefresh,
  onSelectNode,
  onHoverNode,
  onToggleHide,
  onRestoreHidden,
  onInspectNode,
}: DomLayersPanelProps) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const tokens = getStudioTokens(isDark);
  const muted = tokens.textMuted;
  const btn = tokens.btn;

  const searchResult = useMemo(() => {
    if (!snapshot) return { matchedIds: new Set<string>(), expandedIds: new Set<string>() };
    return searchDomTree(snapshot, query);
  }, [snapshot, query]);

  const effectiveExpanded = useMemo(() => {
    if (!snapshot) return new Set<string>();
    const set = new Set<string>(expanded);
    // Auto-expand root + body initially (first 2 levels)
    for (const rootId of snapshot.rootIds) {
      set.add(rootId);
      const rootNode = snapshot.nodes[rootId];
      for (const childId of rootNode?.childIds ?? []) {
        set.add(childId);
      }
    }
    for (const id of searchResult.expandedIds) {
      set.add(id);
    }
    return set;
  }, [expanded, searchResult.expandedIds, snapshot]);

  const toggleExpand = (nodeId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return next;
    });
  };

  const renderNode = (nodeId: string): React.ReactNode => {
    const node: DomLayerNode | undefined = snapshot?.nodes[nodeId];
    if (!node) return null;
    const hasChildren = node.childIds.length > 0;
    const isExpanded = effectiveExpanded.has(nodeId);
    const isMatch = searchResult.matchedIds.has(nodeId);
    const isSelected = selectedNodeId === nodeId;

    return (
      <div key={nodeId}>
        <div
          data-testid={`wis-layer-row-${node.tagName}`}
          onMouseEnter={() => onHoverNode(nodeId)}
          onMouseLeave={() => onHoverNode(null)}
          style={{ paddingLeft: `${Math.min(node.depth, 10) * 10 + 4}px` }}
          className={`flex items-center justify-between gap-1 rounded py-0.5 pr-1 font-mono text-[10px] ${
            isSelected
              ? tokens.pillActive
              : isMatch
                ? tokens.bannerWarning
                : isDark
                  ? 'hover:bg-zinc-800/60'
                  : 'hover:bg-zinc-200/70'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1">
            {hasChildren ? (
              <button
                type="button"
                aria-label={isExpanded ? 'Collapse node' : 'Expand node'}
                onClick={() => toggleExpand(nodeId)}
                className="shrink-0 opacity-70 hover:opacity-100"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className="inline-block w-3 shrink-0" />
            )}

            <button
              type="button"
              onClick={() => onSelectNode(nodeId)}
              className={`min-w-0 truncate text-left ${tokens.focusRing}`}
            >
              <span className={isDark ? 'text-violet-400' : 'text-violet-700'}>
                &lt;{node.tagName}&gt;
              </span>
              {node.elementId && (
                <span className={isDark ? 'text-amber-400' : 'text-amber-700'}>
                  #{node.elementId}
                </span>
              )}
              {node.classes.length > 0 && (
                <span className={muted}>.{node.classes.slice(0, 2).join('.')}</span>
              )}
              {node.inShadowDom && (
                <span className="ml-1 text-[8.5px] text-cyan-400">[shadow]</span>
              )}
              {node.inIframe && (
                <span className="ml-1 text-[8.5px] text-emerald-400">[iframe]</span>
              )}
              {node.isCanvas && <span className="ml-1 text-[8.5px] text-amber-400">[canvas]</span>}
              {node.textPreview && <span className={`ml-1 ${muted}`}>"{node.textPreview}"</span>}
            </button>
          </div>

          <button
            type="button"
            aria-label={node.isHidden ? 'Show layer' : 'Hide layer'}
            onClick={() => onToggleHide(nodeId)}
            className="shrink-0 rounded p-0.5 opacity-70 hover:bg-zinc-700 hover:opacity-100"
          >
            {node.isHidden ? (
              <EyeOff className="h-3 w-3 text-amber-400" aria-hidden="true" />
            ) : (
              <Eye className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </div>
        {hasChildren && isExpanded && node.childIds.map((childId) => renderNode(childId))}
      </div>
    );
  };

  return (
    <div
      data-testid="wis-panel-dom-layers"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      <div className="mb-2 flex items-center gap-1.5">
        <input
          type="text"
          data-testid="wis-layers-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search tag, #id, .class..."
          className={`flex-1 rounded border px-2 py-1 text-[10px] outline-none ${
            isDark
              ? 'border-zinc-700 bg-zinc-950 text-zinc-100'
              : 'border-zinc-300 bg-white text-zinc-900'
          }`}
        />
        <button
          type="button"
          onClick={onRefresh}
          title="Refresh DOM tree"
          className={`rounded border p-1 ${btn}`}
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onRestoreHidden}
          title="Restore hidden layers"
          aria-label="Restore hidden layers"
          className={`rounded border p-1 ${btn}`}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
        </button>
        {selectedNodeId && onInspectNode && (
          <button
            type="button"
            data-testid="wis-layers-inspect-selected"
            onClick={() => onInspectNode(selectedNodeId)}
            className={`rounded border px-2 py-0.5 text-[10px] font-medium ${tokens.pillActive} ${tokens.focusRing}`}
          >
            Inspect
          </button>
        )}
      </div>

      {!snapshot ? (
        <p className={muted}>Building DOM tree...</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {snapshot.limitations.length > 0 && (
            <div className={`mb-1 rounded border px-2 py-1 text-[9.5px] ${tokens.bannerWarning}`}>
              {snapshot.limitations.join(' ')}
            </div>
          )}
          {query.trim() && (
            <div className={`text-[9.5px] ${muted}`}>
              Matches: {searchResult.matchedIds.size} of {snapshot.totalNodes} nodes
            </div>
          )}
          {snapshot.rootIds.map((id) => renderNode(id))}
        </div>
      )}
    </div>
  );
}
