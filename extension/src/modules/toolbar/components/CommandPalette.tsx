import type { ToolDefinition, ToolId } from '@wis/shared-types';
import { TOOL_REGISTRY } from '@wis/shared-utils';
import { BookOpen, Command, CornerDownLeft, Moon, Search, Sparkles, Sun, X } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { searchVocabulary } from '../../semantic-vocabulary/index.js';
import { getStudioTokens } from '../styles/tokens.js';
import { copyText } from '../utils/clipboard.js';
import { ToolIcon } from './ToolIcon.js';

export type PaletteQuickActionId =
  | 'toggle-theme'
  | 'open-settings'
  | 'open-ai-mcp'
  | 'publish-intelligence'
  | 'export-intelligence-zip'
  | 'recreate-effect'
  | 'reset-position';

interface CommandItem {
  readonly id: string;
  readonly kind: 'tool' | 'action' | 'vocabulary';
  readonly label: string;
  readonly category: string;
  readonly description: string;
  readonly shortcut?: string;
  readonly toolId?: ToolId;
  readonly actionId?: PaletteQuickActionId;
  readonly plannedPhase?: number;
  readonly copyPayload?: string;
}

function getToolWorkflowCategory(id: ToolId): string {
  switch (id) {
    case 'inspect':
    case 'dom-layers':
    case 'measure':
    case 'flex-grid':
      return 'Inspect';
    case 'colors':
    case 'fonts':
    case 'design-system':
    case 'edit-text':
    case 'swap-font':
    case 'arrange':
      return 'Design & Edit';
    case 'assets':
    case 'asset-library':
      return 'Assets';
    case 'animations':
      return 'Motion';
    case 'capture':
    case 'responsive':
    case 'visual-diff':
      return 'Capture & Compare';
    case 'design-md':
    case 'clone-page':
    case 'tech-stack':
      return 'Reconstruct';
    case 'a11y':
    case 'ai-slop':
      return 'Audit';
  }
}

interface CommandPaletteProps {
  readonly isOpen: boolean;
  readonly isDark: boolean;
  readonly companionReady: boolean;
  readonly onSelectTool: (id: ToolId) => void;
  readonly onRunAction: (action: PaletteQuickActionId) => void;
  readonly onVocabularyCopied?: (term: string) => void;
  readonly onClose: () => void;
}

export function CommandPalette({
  isOpen,
  isDark,
  companionReady,
  onSelectTool,
  onRunAction,
  onVocabularyCopied,
  onClose,
}: CommandPaletteProps) {
  const tokens = getStudioTokens(isDark);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [isOpen]);

  const items: readonly CommandItem[] = useMemo(() => {
    const toolItems: CommandItem[] = TOOL_REGISTRY.map((t: ToolDefinition) => ({
      id: `tool:${t.id}`,
      kind: 'tool',
      label: t.label,
      category:
        t.status === 'planned'
          ? `Planned · Phase ${t.plannedPhase}`
          : getToolWorkflowCategory(t.id),
      description: t.description,
      ...(t.shortcutHint && t.status === 'ready' ? { shortcut: t.shortcutHint } : {}),
      toolId: t.id,
      ...(t.status === 'planned' ? { plannedPhase: t.plannedPhase } : {}),
    }));

    const quickActions: CommandItem[] = [
      {
        id: 'action:publish-intelligence',
        kind: 'action',
        label: 'Publish Website Intelligence to Antigravity MCP',
        category: 'AI & MCP',
        description: companionReady
          ? 'Collect current page design, motion, assets, and push snapshot to local MCP store.'
          : 'Requires Local Companion running on 127.0.0.1 (or export ZIP locally below).',
        actionId: 'publish-intelligence',
      },
      {
        id: 'action:export-intelligence-zip',
        kind: 'action',
        label: 'Export Website Intelligence ZIP Package',
        category: 'Export',
        description:
          'Download website-intelligence.zip with DESIGN.md, tokens, motion.json, and recreation prompt.',
        actionId: 'export-intelligence-zip',
      },
      {
        id: 'action:recreate-effect',
        kind: 'action',
        label: 'Generate Recreate Effect Brief (Selected Element)',
        category: 'Motion & Effect',
        description:
          'Build a structured Antigravity effect implementation prompt from the inspected element.',
        actionId: 'recreate-effect',
      },
      {
        id: 'action:open-ai-mcp',
        kind: 'action',
        label: 'Open AI Router, Model & MCP Settings',
        category: 'Settings',
        description:
          'Configure hybrid AI routing, screenshot opt-in, and view Antigravity stdio MCP setup.',
        actionId: 'open-ai-mcp',
      },
      {
        id: 'action:open-settings',
        kind: 'action',
        label: 'Open Studio Preferences & Storage Dashboard',
        category: 'Settings',
        description: 'Manage theme, units, visible tools, IndexedDB storage, and dock placement.',
        actionId: 'open-settings',
      },
      {
        id: 'action:toggle-theme',
        kind: 'action',
        label: isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme',
        category: 'Appearance',
        description: 'Toggle color theme across the toolbar and all workspaces.',
        actionId: 'toggle-theme',
      },
      {
        id: 'action:reset-position',
        kind: 'action',
        label: 'Reset Toolbar & Workspace Position',
        category: 'Layout',
        description: 'Center dock at bottom and restore default workspace placement.',
        actionId: 'reset-position',
      },
    ];

    const q = query.trim().toLowerCase();
    const all = [...quickActions.slice(0, 3), ...toolItems, ...quickActions.slice(3)];
    if (!q) return all;
    const matchedStandard = all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        (item.shortcut && item.shortcut.toLowerCase() === q),
    );
    const vocabMatches: CommandItem[] =
      q.length >= 2
        ? searchVocabulary(q, 6).map(({ entry }) => ({
            id: `vocab:${entry.id}`,
            kind: 'vocabulary',
            label: entry.term,
            category: `UI Vocab · ${entry.category}`,
            description: entry.definition,
            shortcut: 'Copy',
            copyPayload: `${entry.term}: ${entry.promptTemplate.replaceAll('{{target}}', 'the target element')}${entry.cssRecipe ? `\nCSS: ${entry.cssRecipe}` : ''}`,
          }))
        : [];
    return [...matchedStandard, ...vocabMatches];
  }, [companionReady, isDark, query]);

  if (!isOpen) return null;

  const clampedIndex = Math.min(selectedIndex, Math.max(0, items.length - 1));

  const executeItem = (item: CommandItem) => {
    if (item.kind === 'vocabulary' && item.copyPayload) {
      void copyText(item.copyPayload, dialogRef.current?.getRootNode()).then((ok) => {
        if (ok) onVocabularyCopied?.(item.label);
      });
      onClose();
      setQuery('');
      return;
    }
    onClose();
    setQuery('');
    if (item.kind === 'tool' && item.toolId) {
      onSelectTool(item.toolId);
    } else if (item.kind === 'action' && item.actionId) {
      onRunAction(item.actionId);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        items.length === 0 ? 0 : (prev - 1 + items.length) % items.length,
      );
      return;
    }
    if (e.key === 'Enter' && items[clampedIndex]) {
      e.preventDefault();
      executeItem(items[clampedIndex]);
    }
  };

  return (
    <div
      data-testid="wis-command-palette-backdrop"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      className="pointer-events-auto fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-3 pt-14"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Web Inspector Studio Command Palette"
        data-testid="wis-command-palette"
        data-wis-ui="true"
        onClick={(e) => e.stopPropagation()}
        className={`wis-surface flex max-h-[75vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border ${tokens.shellSurface}`}
      >
        <div className={`flex items-center gap-2 border-b px-3 py-2 ${tokens.divider}`}>
          <Search className={`h-4 w-4 shrink-0 ${tokens.textMuted}`} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            data-testid="wis-command-palette-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search tools, workflows, or UI terms (e.g. glow, hit area, loading)..."
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-zinc-500"
          />
          <kbd
            className={`hidden rounded border px-1.5 py-0.5 font-mono text-[9.5px] sm:inline-block ${tokens.subtleSurface}`}
          >
            Esc
          </kbd>
          <button
            type="button"
            aria-label="Close command palette"
            onClick={onClose}
            className={`rounded p-1 ${tokens.iconBtn}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
              No matching tools or actions found.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === clampedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`wis-cmd-item-${item.id}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                    active
                      ? tokens.pillActive
                      : isDark
                        ? 'text-zinc-200 hover:bg-zinc-800/70'
                        : 'text-zinc-800 hover:bg-zinc-100'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${tokens.subtleSurface}`}
                    >
                      {item.kind === 'tool' && item.toolId ? (
                        <ToolIcon id={item.toolId} className="h-3.5 w-3.5" />
                      ) : item.kind === 'vocabulary' ? (
                        <BookOpen className="h-3.5 w-3.5 text-violet-400" />
                      ) : item.actionId === 'toggle-theme' ? (
                        isDark ? (
                          <Sun className="h-3.5 w-3.5" />
                        ) : (
                          <Moon className="h-3.5 w-3.5" />
                        )
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
                        <span className="truncate">{item.label}</span>
                        <span className={`text-[9.5px] font-normal ${tokens.textMuted}`}>
                          {item.category}
                        </span>
                      </div>
                      <div className={`truncate text-[10px] ${tokens.textMuted}`}>
                        {item.description}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.shortcut && (
                      <kbd
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] ${tokens.subtleSurface}`}
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                    {active && <CornerDownLeft className="h-3 w-3 opacity-70" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div
          className={`flex items-center justify-between border-t px-3 py-1.5 text-[10px] ${tokens.divider} ${tokens.textMuted}`}
        >
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" aria-hidden="true" />
            Navigate with ↑ ↓ · Run with Enter
          </span>
          <span>Local-first · No cloud telemetry</span>
        </div>
      </div>
    </div>
  );
}
