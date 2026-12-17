import type {
  AnimationControlResult,
  AnimationKeyframeRuleInfo,
  AnimationLiveTimelineSample,
  AnimationPlaybackCommand,
  AnimationScanOptions,
  AnimationScanResult,
  DetectedAnimationEntry,
} from '@wis/shared-types';
import {
  AlertTriangle,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Film,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  extractMotionSystem,
  formatAnimationCssExport,
  formatAnimationsMarkdownExport,
  formatDurationMs,
  formatMotionSystemSpec,
} from '../../../animation-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

type AnimTabId = 'overview' | 'animations' | 'transitions' | 'timeline' | 'details' | 'export';

type AnimFilterId =
  'all' | 'css-animation' | 'css-transition' | 'web-animation' | 'running' | 'paused' | 'infinite';

type AnimSortKey = 'duration' | 'name' | 'type';
type AnimGroupKey = 'flat' | 'element' | 'name';

const SPEED_PRESETS = [0.25, 0.5, 1, 2, 4] as const;

interface AnimationPanelProps {
  readonly isDark: boolean;
  readonly currentUrl: string;
  readonly result: AnimationScanResult | null;
  readonly options: AnimationScanOptions;
  readonly selectedId: string | null;
  readonly onUpdateOptions: (next: AnimationScanOptions) => void;
  readonly onScan: () => void;
  readonly onSelectAnimation: (id: string) => void;
  readonly onSampleTimelines: (ids: readonly string[]) => readonly AnimationLiveTimelineSample[];
  readonly onControlAnimation: (
    id: string,
    command: AnimationPlaybackCommand,
    value?: number,
  ) => AnimationControlResult;
  readonly onControlAll: (
    command: 'pause' | 'resume' | 'set-rate',
    rate?: number,
  ) => { readonly ok: boolean; readonly affectedCount: number; readonly message: string };
  readonly onHighlightNode: (nodeId: string | null) => void;
  readonly onScrollToNode: (nodeId: string) => void;
  readonly onInspectNode: (nodeId: string, openVisualEditor?: boolean) => void;
  readonly onExportCss: (
    entry: DetectedAnimationEntry,
    keyframeRules: readonly AnimationKeyframeRuleInfo[],
  ) => void;
  readonly onExportJson: (
    result: AnimationScanResult,
    selectedEntry?: DetectedAnimationEntry | null,
  ) => void;
  readonly onExportMarkdown: (
    result: AnimationScanResult,
    selectedEntry?: DetectedAnimationEntry | null,
  ) => void;
  readonly onGenerateEffectBrief?: (entry: DetectedAnimationEntry) => void;
}

function playStateBadgeClass(
  playState: DetectedAnimationEntry['playState'],
  isDark: boolean,
): string {
  if (playState === 'running') {
    return isDark
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : 'border-emerald-300 bg-emerald-50 text-emerald-700';
  }
  if (playState === 'paused') {
    return isDark
      ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
      : 'border-amber-300 bg-amber-50 text-amber-700';
  }
  if (playState === 'configured') {
    return isDark
      ? 'border-zinc-700 bg-zinc-800/80 text-zinc-300'
      : 'border-zinc-300 bg-zinc-100 text-zinc-700';
  }
  return isDark
    ? 'border-violet-500/35 bg-violet-500/15 text-violet-300'
    : 'border-violet-300 bg-violet-50 text-violet-700';
}

function matchesFilter(entry: DetectedAnimationEntry, filter: AnimFilterId): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'css-animation':
    case 'css-transition':
    case 'web-animation':
      return entry.kind === filter;
    case 'running':
      return entry.playState === 'running';
    case 'paused':
      return entry.playState === 'paused';
    case 'infinite':
      return entry.isInfinite;
  }
}

export function AnimationPanel({
  isDark,
  currentUrl,
  result,
  options,
  selectedId,
  onUpdateOptions,
  onScan,
  onSelectAnimation,
  onSampleTimelines,
  onControlAnimation,
  onControlAll,
  onHighlightNode,
  onScrollToNode,
  onInspectNode,
  onExportCss,
  onExportJson,
  onExportMarkdown,
  onGenerateEffectBrief,
}: AnimationPanelProps) {
  const tokens = getStudioTokens(isDark);
  const [activeTab, setActiveTab] = useState<AnimTabId>('overview');
  const [filterId, setFilterId] = useState<AnimFilterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<AnimSortKey>('duration');
  const [groupKey, setGroupKey] = useState<AnimGroupKey>('flat');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [globalRate, setGlobalRate] = useState<number>(1);
  const [liveSamples, setLiveSamples] = useState<
    Readonly<Record<string, AnimationLiveTimelineSample>>
  >({});

  const selectedEntry = useMemo(() => {
    if (!result || result.entries.length === 0) return null;
    if (selectedId) {
      const found = result.entries.find((e) => e.id === selectedId);
      if (found) return found;
    }
    return result.entries[0] ?? null;
  }, [result, selectedId]);

  const effectiveEntry = (entry: DetectedAnimationEntry): DetectedAnimationEntry => {
    const sample = liveSamples[entry.id];
    if (!sample) return entry;
    return {
      ...entry,
      currentTimeMs: sample.currentTimeMs,
      playState: sample.playState,
      playbackRate: sample.playbackRate,
      isPaused: sample.playState === 'paused',
      isActive: sample.playState === 'running' || sample.playState === 'paused',
    };
  };

  // Run rAF timeline polling ONLY when Timeline tab is active & live runtime handles are active
  const motionSystem = useMemo(() => {
    if (!result || typeof document === 'undefined') return null;
    return extractMotionSystem(document, result);
  }, [result]);

  useEffect(() => {
    if (activeTab !== 'timeline' || !result) return;
    const controllableIds = result.entries
      .filter((e) => e.capabilities.canScrubTime && e.playState === 'running')
      .map((e) => e.id);
    if (controllableIds.length === 0) return;

    let cancelled = false;
    let rafId = 0;
    let lastSampleAt = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      // Throttle live timeline sampling to ~10Hz and skip hidden tabs to save CPU & RAM
      if (!document.hidden && now - lastSampleAt >= 100) {
        lastSampleAt = now;
        const samples = onSampleTimelines(controllableIds);
        if (samples.length > 0) {
          const nextMap: Record<string, AnimationLiveTimelineSample> = {};
          for (const s of samples) {
            nextMap[s.id] = s;
          }
          setLiveSamples((prev) => ({ ...prev, ...nextMap }));
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeTab, result, onSampleTimelines]);

  const handleCopy = async (label: string, text: string) => {
    const ok = await copyText(text);
    setFeedback(ok ? `Copied ${label}.` : `Clipboard unavailable for ${label}.`);
  };

  const applyControl = (id: string, command: AnimationPlaybackCommand, value?: number) => {
    const res = onControlAnimation(id, command, value);
    if (res.ok) {
      setLiveSamples((prev) => ({
        ...prev,
        [id]: {
          id,
          currentTimeMs: res.currentTimeMs ?? prev[id]?.currentTimeMs ?? 0,
          playState: res.playState ?? prev[id]?.playState ?? 'unknown',
          playbackRate: res.playbackRate ?? prev[id]?.playbackRate ?? 1,
          durationMs: prev[id]?.durationMs ?? null,
        },
      }));
      setFeedback(`${command} ok — ${res.scopeNote}`);
    } else {
      setFeedback(res.error || 'Animation command failed.');
    }
  };

  const applyGlobalControl = (command: 'pause' | 'resume' | 'set-rate', rate?: number) => {
    const out = onControlAll(command, rate);
    if (command === 'set-rate' && typeof rate === 'number') {
      setGlobalRate(rate);
    }
    setFeedback(out.message);
    if (result) {
      const refreshed = onSampleTimelines(
        result.entries.filter((e) => e.capabilities.canScrubTime).map((e) => e.id),
      );
      if (refreshed.length > 0) {
        setLiveSamples((prev) => {
          const next = { ...prev };
          for (const s of refreshed) next[s.id] = s;
          return next;
        });
      }
    }
  };

  const filteredEntries = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = result.entries.map(effectiveEntry).filter((entry) => {
      if (!matchesFilter(entry, filterId)) return false;
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.selector.toLowerCase().includes(q) ||
        entry.easing.toLowerCase().includes(q) ||
        entry.kind.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name);
      if (sortKey === 'type') return a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name);
      return (b.durationMs ?? 0) - (a.durationMs ?? 0);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, filterId, searchQuery, sortKey, liveSamples]);

  const groupedEntries = useMemo(() => {
    if (groupKey === 'flat') {
      return [{ groupTitle: null as string | null, items: filteredEntries }];
    }
    const groups = new Map<string, DetectedAnimationEntry[]>();
    for (const entry of filteredEntries) {
      const k = groupKey === 'element' ? entry.selector : entry.name;
      const arr = groups.get(k) ?? [];
      arr.push(entry);
      groups.set(k, arr);
    }
    return Array.from(groups.entries()).map(([groupTitle, items]) => ({ groupTitle, items }));
  }, [filteredEntries, groupKey]);

  const activeTransitions = useMemo(
    () =>
      (result?.entries ?? [])
        .filter((e) => e.sourceType === 'css-transition-runtime')
        .map(effectiveEntry),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, liveSamples],
  );

  const configuredTransitions = useMemo(
    () => (result?.entries ?? []).filter((e) => e.sourceType === 'css-transition-configured'),
    [result],
  );

  const selectedLive = selectedEntry ? effectiveEntry(selectedEntry) : null;

  const tabs: ReadonlyArray<{ readonly id: AnimTabId; readonly label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'animations', label: `Animations (${result?.summary.totalDetected ?? 0})` },
    {
      id: 'transitions',
      label: `Transitions (${result?.summary.activeCssTransitions ?? 0}/${result?.summary.configuredCssTransitions ?? 0})`,
    },
    { id: 'timeline', label: 'Timeline' },
    { id: 'details', label: 'Element Details' },
    { id: 'export', label: 'CSS Export' },
  ];

  const filters: ReadonlyArray<{ readonly id: AnimFilterId; readonly label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'css-animation', label: 'CSS Animations' },
    { id: 'css-transition', label: 'Transitions' },
    { id: 'web-animation', label: 'WAAPI' },
    { id: 'running', label: 'Running' },
    { id: 'paused', label: 'Paused' },
    { id: 'infinite', label: 'Infinite' },
  ];

  return (
    <div data-testid="wis-anim-panel" className="flex h-full min-h-0 flex-col gap-2">
      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${tokens.cardSurface}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Film className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
            <span className="text-[11.5px] font-semibold">Animation Inspector</span>
          </div>
          <div
            className={`max-w-[380px] truncate font-mono text-[10px] ${tokens.textMuted}`}
            title={result?.url || currentUrl}
          >
            {result?.url || currentUrl}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="wis-anim-scan"
            onClick={onScan}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold ${tokens.btnPrimary}`}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            {result ? 'Rescan Animations' : 'Scan Animations'}
          </button>

          {result && (
            <button
              type="button"
              data-testid="wis-anim-refresh"
              onClick={onScan}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Refresh
            </button>
          )}

          <button
            type="button"
            data-testid="wis-anim-settings-toggle"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${settingsOpen ? tokens.pillActive : tokens.btn}`}
          >
            <Settings className="h-3 w-3" aria-hidden="true" />
            Settings
          </button>
        </div>
      </div>

      {/* Settings Drawer */}
      {settingsOpen && (
        <div
          data-testid="wis-anim-settings"
          className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-[10.5px] ${tokens.subtleSurface}`}
        >
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.includeConfiguredTransitions !== false}
              onChange={(e) =>
                onUpdateOptions({ ...options, includeConfiguredTransitions: e.target.checked })
              }
            />
            <span>Include configured idle CSS transitions</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.includeDocumentRootAnimations !== false}
              onChange={(e) =>
                onUpdateOptions({ ...options, includeDocumentRootAnimations: e.target.checked })
              }
            />
            <span>Include WAAPI animations without element targets</span>
          </label>
        </div>
      )}

      {feedback && (
        <div
          data-testid="wis-anim-feedback"
          className={`flex items-center justify-between rounded-md border px-2.5 py-1 text-[10.5px] ${tokens.badgeAccent}`}
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="ml-2 font-mono text-[10px] underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Empty State */}
      {!result && (
        <div
          className={`flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border p-6 text-center ${tokens.cardSurface}`}
        >
          <Film className="h-6 w-6 text-violet-400" aria-hidden="true" />
          <div className="text-xs font-semibold">Inspect Motion, Keyframes & Reduced Motion</div>
          <p className={`max-w-[460px] text-[11px] leading-relaxed ${tokens.textMuted}`}>
            Scans CSS `@keyframes`, active and configured CSS transitions, Web Animations API
            timelines (`document.getAnimations()`), and `prefers-reduced-motion` media queries
            without mutating host animations.
          </p>
        </div>
      )}

      {/* Loaded Summary Strip + Navigation Tabs */}
      {result && (
        <>
          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Total</div>
              <div
                data-testid="wis-anim-total-count"
                className={`font-mono text-xs font-bold ${tokens.textAccent}`}
              >
                {result.summary.totalDetected}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>CSS Anim</div>
              <div className="font-mono text-xs font-bold">{result.summary.cssAnimations}</div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Transitions</div>
              <div className="font-mono text-xs font-bold">
                {result.summary.activeCssTransitions}{' '}
                <span className={`text-[9.5px] font-normal ${tokens.textMuted}`}>
                  ({result.summary.configuredCssTransitions} idle)
                </span>
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>WAAPI</div>
              <div className="font-mono text-xs font-bold">{result.summary.webAnimations}</div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Infinite</div>
              <div className="font-mono text-xs font-bold">{result.summary.infiniteCount}</div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Paused</div>
              <div className="font-mono text-xs font-bold">{result.summary.pausedCount}</div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Limited</div>
              <div
                className={`font-mono text-xs font-bold ${
                  result.summary.unsupportedOrInaccessibleCount > 0 ? tokens.textWarning : ''
                }`}
              >
                {result.summary.unsupportedOrInaccessibleCount}
              </div>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="flex flex-wrap items-center gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`wis-anim-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`rounded border px-2 py-1 text-[10.5px] font-medium ${
                  activeTab === t.id ? tokens.pillActive : tokens.btn
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Main Tab Content */}
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto pr-0.5">
            {/* OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div className="space-y-2">
                {motionSystem && (
                  <div
                    data-testid="wis-anim-motion-system"
                    className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold">
                          Motion System &amp; :hover Micro-Interactions
                        </div>
                        <div className={`text-[9.5px] ${tokens.textMuted}`}>
                          {motionSystem.durations.length} durations · {motionSystem.easings.length}{' '}
                          curves · {motionSystem.hoverDeltas.length} interactive state rules
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="wis-anim-copy-motion-spec"
                        onClick={() =>
                          void handleCopy('Motion Spec', formatMotionSystemSpec(motionSystem))
                        }
                        className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-semibold ${tokens.btnPrimary}`}
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" /> Copy Motion Spec
                      </button>
                    </div>

                    {motionSystem.easings.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {motionSystem.easings.slice(0, 5).map((curve) => {
                          const [x1, y1, x2, y2] = curve.bezier ?? [0.25, 0.1, 0.25, 1];
                          const pathD = `M 2 18 C ${(2 + x1 * 28).toFixed(1)} ${(18 - y1 * 16).toFixed(1)}, ${(2 + x2 * 28).toFixed(1)} ${(18 - y2 * 16).toFixed(1)}, 30 2`;
                          return (
                            <div
                              key={curve.raw}
                              className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[9.5px] ${tokens.subtleSurface}`}
                              title={`${curve.raw} (${curve.count}×)`}
                            >
                              <svg
                                viewBox="0 0 32 20"
                                className="h-4 w-6 shrink-0"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path
                                  d={pathD}
                                  stroke="#a78bfa"
                                  strokeWidth="1.6"
                                  strokeLinecap="round"
                                />
                              </svg>
                              <div className="min-w-0">
                                <div className="truncate font-medium">{curve.feel}</div>
                                <div
                                  className={`truncate font-mono text-[8.5px] ${tokens.textMuted}`}
                                >
                                  {curve.raw}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {motionSystem.hoverDeltas.length > 0 && (
                      <details
                        className={`rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                      >
                        <summary className="cursor-pointer font-medium">
                          Observed :hover / :focus-visible Deltas ({motionSystem.hoverDeltas.length}
                          )
                        </summary>
                        <div className="mt-1.5 max-h-28 space-y-1 overflow-auto font-mono text-[9.5px]">
                          {motionSystem.hoverDeltas.slice(0, 12).map((d, idx) => (
                            <div key={`${d.selector}-${idx}`} className="truncate">
                              <span className="text-violet-400">{d.selector}</span>{' '}
                              <span className={tokens.textMuted}>
                                {'{ '}
                                {Object.entries(d.declarations)
                                  .map(([k, v]) => `${k}: ${v}`)
                                  .join('; ')}
                                {' }'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {motionSystem.layoutThrashWarnings.length > 0 && (
                      <div
                        data-testid="wis-anim-gpu-warnings"
                        className={`rounded border px-2 py-1.5 text-[10px] ${tokens.bannerWarning}`}
                      >
                        <strong>GPU Perf Warning:</strong>{' '}
                        {motionSystem.layoutThrashWarnings
                          .slice(0, 3)
                          .map((w) => `${w.selectorOrName} (${w.properties.join(', ')})`)
                          .join(' · ')}{' '}
                        — prefer composited <code>transform</code> / <code>opacity</code>.
                      </div>
                    )}
                  </div>
                )}

                {result.inaccessibleStylesheets.length > 0 && (
                  <div
                    data-testid="wis-anim-cross-origin-banner"
                    className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${tokens.bannerWarning}`}
                  >
                    <strong>Partial Stylesheet Access:</strong>{' '}
                    {result.inaccessibleStylesheets.length} cross-origin or restricted stylesheet(s)
                    could not be read (`cssRules` SecurityError). Keyframes or reduced-motion rules
                    in those sheets are not guessed.
                  </div>
                )}

                {result.limitations.length > 0 && (
                  <div
                    className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${tokens.subtleSurface}`}
                  >
                    <strong>Scan Notes:</strong> {result.limitations.join(' ')}
                  </div>
                )}

                {/* Reduced Motion Analysis */}
                <div
                  data-testid="wis-anim-reduced-motion"
                  className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      Reduced Motion (`prefers-reduced-motion`) Analysis
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] ${
                        result.reducedMotion.hasReducedMotionQueries
                          ? tokens.bannerSuccess
                          : tokens.bannerWarning
                      }`}
                    >
                      {result.reducedMotion.queries.length} Media Rules ·{' '}
                      {result.reducedMotion.animationOverrideCount} Anim /{' '}
                      {result.reducedMotion.transitionOverrideCount} Trans Overrides
                    </span>
                  </div>
                  <p className={`text-[10.5px] ${tokens.textSecondary}`}>
                    {result.reducedMotion.reviewNotice}
                  </p>
                  {result.reducedMotion.problematicMotion.length > 0 && (
                    <div className="space-y-1">
                      {result.reducedMotion.problematicMotion.slice(0, 6).map((item) => (
                        <div
                          key={item.animationId}
                          className={`rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-semibold">
                              [{item.severity === 'confirmed-missing' ? 'Missing Rule' : 'Review'}]{' '}
                              {item.name}
                            </span>
                            <code className="text-[9.5px] opacity-80">{item.selector}</code>
                          </div>
                          <div className={tokens.textMuted}>{item.reason}</div>
                          <div className={`mt-0.5 font-mono text-[9.5px] ${tokens.textAccent}`}>
                            {item.recommendation}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Accessible @keyframes Summary */}
                <div className={`space-y-1 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                  <div className="text-[11px] font-semibold">
                    Discovered `@keyframes` Definitions ({result.keyframeRules.length})
                  </div>
                  {result.keyframeRules.length === 0 ? (
                    <div className={`text-[10.5px] ${tokens.textMuted}`}>
                      No accessible `@keyframes` rules extracted from readable stylesheets.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                      {result.keyframeRules.map((kf, i) => (
                        <div
                          key={`${kf.name}-${i}`}
                          className={`rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`font-mono font-semibold ${tokens.textAccent}`}>
                              @keyframes {kf.name}
                            </span>
                            <span className={tokens.textMuted}>{kf.steps.length} stops</span>
                          </div>
                          {kf.mediaQuery && (
                            <div className={`font-mono text-[9.5px] ${tokens.textWarning}`}>
                              @media {kf.mediaQuery}
                            </div>
                          )}
                          <div className={`truncate text-[9.5px] ${tokens.textMuted}`}>
                            {kf.source}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Framework Motion Cues */}
                {result.frameworkCues.length > 0 && (
                  <div
                    data-testid="wis-anim-framework-cues"
                    className={`space-y-1 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                  >
                    <div className="text-[11px] font-semibold">
                      Inferred Framework Cues (Unconfirmed)
                    </div>
                    {result.frameworkCues.map((cue, idx) => (
                      <div
                        key={`${cue.framework}-${idx}`}
                        className={`rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                      >
                        <span className={`font-semibold uppercase ${tokens.textWarning}`}>
                          {cue.framework} (Inferred)
                        </span>{' '}
                        — {cue.evidence}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ANIMATIONS LIST TAB */}
            {activeTab === 'animations' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1">
                  {filters.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`wis-anim-filter-${f.id}`}
                      onClick={() => setFilterId(f.id)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                        filterId === f.id ? tokens.pillActive : tokens.btn
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative min-w-[180px] flex-1">
                    <Search
                      className={`pointer-events-none absolute top-1.5 left-2 h-3 w-3 ${tokens.textMuted}`}
                    />
                    <input
                      data-testid="wis-anim-search"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by animation name, selector, or easing…"
                      className={`w-full rounded border py-1 pr-2 pl-6 text-[10.5px] ${tokens.input}`}
                    />
                  </div>
                  <select
                    aria-label="Sort animations"
                    data-testid="wis-anim-sort"
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as AnimSortKey)}
                    className={`rounded border px-2 py-1 text-[10.5px] ${tokens.input}`}
                  >
                    <option value="duration">Sort: Duration</option>
                    <option value="name">Sort: Name</option>
                    <option value="type">Sort: Type</option>
                  </select>
                  <select
                    aria-label="Group animations"
                    data-testid="wis-anim-group"
                    value={groupKey}
                    onChange={(e) => setGroupKey(e.target.value as AnimGroupKey)}
                    className={`rounded border px-2 py-1 text-[10.5px] ${tokens.input}`}
                  >
                    <option value="flat">Group: Flat List</option>
                    <option value="element">Group: By Element</option>
                    <option value="name">Group: By Animation Name</option>
                  </select>
                </div>

                {filteredEntries.length === 0 ? (
                  <div
                    className={`rounded-lg border p-4 text-center text-[11px] ${tokens.cardSurface} ${tokens.textMuted}`}
                  >
                    No animations match the current filter or search query.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {groupedEntries.map((group, gIdx) => (
                      <div key={group.groupTitle ?? `flat-${gIdx}`} className="space-y-1">
                        {group.groupTitle && (
                          <div
                            className={`px-1 font-mono text-[10px] font-semibold ${tokens.textMuted}`}
                          >
                            {group.groupTitle} ({group.items.length})
                          </div>
                        )}
                        {group.items.map((entry) => {
                          const isSelected = selectedLive?.id === entry.id;
                          return (
                            <div
                              key={entry.id}
                              data-testid={`wis-anim-row-${entry.id}`}
                              onClick={() => {
                                onSelectAnimation(entry.id);
                                setActiveTab('details');
                              }}
                              onMouseEnter={() => {
                                if (entry.nodeId) onHighlightNode(entry.nodeId);
                              }}
                              onMouseLeave={() => onHighlightNode(null)}
                              className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[10.5px] transition-colors ${
                                isSelected ? tokens.pillActive : tokens.cardSurface
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono font-semibold">{entry.name}</span>
                                  <span
                                    className={`rounded border px-1 py-0.2 text-[9px] ${tokens.badgeAccent}`}
                                  >
                                    {entry.kind}
                                  </span>
                                  <span
                                    className={`rounded border px-1 py-0.2 text-[9px] ${playStateBadgeClass(entry.playState, isDark)}`}
                                  >
                                    {entry.playState}
                                  </span>
                                  {entry.isInfinite && (
                                    <span className={`font-mono text-[9.5px] ${tokens.textAccent}`}>
                                      ∞
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={`truncate font-mono text-[9.5px] ${tokens.textMuted}`}
                                >
                                  {entry.selector}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                                <span>{formatDurationMs(entry.durationMs)}</span>
                                {entry.delayMs > 0 && (
                                  <span className={tokens.textMuted}>
                                    +{formatDurationMs(entry.delayMs)}
                                  </span>
                                )}
                                <span className={`max-w-[110px] truncate ${tokens.textMuted}`}>
                                  {entry.easing}
                                </span>

                                {entry.capabilities.canPlayPause && (
                                  <button
                                    type="button"
                                    title={entry.playState === 'paused' ? 'Resume' : 'Pause'}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      applyControl(
                                        entry.id,
                                        entry.playState === 'paused' ? 'resume' : 'pause',
                                      );
                                    }}
                                    className={`rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                                  >
                                    {entry.playState === 'paused' ? 'Play' : 'Pause'}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TRANSITIONS TAB */}
            {activeTab === 'transitions' && (
              <div className="space-y-2">
                <div
                  data-testid="wis-anim-transitions-notice"
                  className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${tokens.subtleSurface}`}
                >
                  <strong>Active vs Configured Transitions:</strong> Active `CSSTransition`
                  instances are currently interpolating property values on screen; Configured
                  entries declare transition rules that trigger only when hover/focus/DOM states
                  change.
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold">
                    Active Running / Paused Transitions ({activeTransitions.length})
                  </div>
                  {activeTransitions.length === 0 ? (
                    <div
                      className={`rounded border p-2.5 text-[10.5px] ${tokens.cardSurface} ${tokens.textMuted}`}
                    >
                      No transitions were actively running at the moment of scan. Trigger a state
                      transition on the page and click Refresh.
                    </div>
                  ) : (
                    activeTransitions.map((entry) => (
                      <div
                        key={entry.id}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[10.5px] ${tokens.cardSurface}`}
                      >
                        <div>
                          <div className="font-mono font-semibold">{entry.name}</div>
                          <div className={`font-mono text-[9.5px] ${tokens.textMuted}`}>
                            {entry.selector} · {formatDurationMs(entry.durationMs)} · {entry.easing}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[9.5px] ${playStateBadgeClass(entry.playState, isDark)}`}
                          >
                            {entry.playState}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectAnimation(entry.id);
                              setActiveTab('timeline');
                            }}
                            className={`rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                          >
                            Timeline
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold">
                    Configured CSS Transition Declarations ({configuredTransitions.length})
                  </div>
                  {configuredTransitions.map((entry) => (
                    <div
                      key={entry.id}
                      data-testid={`wis-anim-configured-tr-${entry.id}`}
                      onClick={() => {
                        onSelectAnimation(entry.id);
                        setActiveTab('details');
                      }}
                      className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[10.5px] ${tokens.cardSurface}`}
                    >
                      <div>
                        <div className="font-mono font-semibold">{entry.name}</div>
                        <div className={`font-mono text-[9.5px] ${tokens.textMuted}`}>
                          {entry.selector} · {formatDurationMs(entry.durationMs)} · delay{' '}
                          {formatDurationMs(entry.delayMs)} · {entry.easing}
                        </div>
                      </div>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] ${playStateBadgeClass('configured', isDark)}`}
                      >
                        configured (idle)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TIMELINE TAB */}
            {activeTab === 'timeline' && (
              <div className="space-y-2">
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${tokens.cardSurface}`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="wis-anim-pause-all"
                      onClick={() => applyGlobalControl('pause')}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                    >
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      Pause All Live
                    </button>
                    <button
                      type="button"
                      data-testid="wis-anim-resume-all"
                      onClick={() => applyGlobalControl('resume')}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Resume All Live
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className={`text-[10px] ${tokens.textMuted}`}>Speed:</span>
                    {SPEED_PRESETS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        data-testid={`wis-anim-rate-${rate}`}
                        onClick={() => applyGlobalControl('set-rate', rate)}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                          globalRate === rate ? tokens.pillActive : tokens.btn
                        }`}
                      >
                        {rate}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className={`rounded border px-2.5 py-1 text-[10px] ${tokens.subtleSurface}`}>
                  Global speed & pause controls affect discovered live CSS/WAAPI runtime handles.
                  Unlinked JS `requestAnimationFrame` loops are not externally altered.
                </div>

                {result.entries.filter((e) => e.sourceType !== 'css-transition-configured')
                  .length === 0 ? (
                  <div
                    className={`rounded-lg border p-4 text-center text-[11px] ${tokens.cardSurface} ${tokens.textMuted}`}
                  >
                    No active or declared animations detected to plot on timeline.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {result.entries
                      .filter((e) => e.sourceType !== 'css-transition-configured')
                      .map((rawEntry) => {
                        const entry = effectiveEntry(rawEntry);
                        const dur = entry.durationMs ?? 1000;
                        const totalSpan = Math.max(1, entry.delayMs + dur);
                        const delayPct = Math.min(80, (entry.delayMs / totalSpan) * 100);
                        const durPct = Math.max(15, 100 - delayPct);
                        const playheadPct =
                          entry.currentTimeMs !== null && dur > 0
                            ? Math.min(100, ((entry.currentTimeMs - entry.delayMs) / dur) * 100)
                            : null;

                        return (
                          <div
                            key={entry.id}
                            data-testid={`wis-anim-timeline-${entry.id}`}
                            onClick={() => onSelectAnimation(entry.id)}
                            className={`space-y-1.5 rounded-lg border p-2.5 ${
                              selectedLive?.id === entry.id ? tokens.pillActive : tokens.cardSurface
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold">{entry.name}</span>
                                <span
                                  className={`rounded border px-1 py-0.2 text-[9px] ${playStateBadgeClass(entry.playState, isDark)}`}
                                >
                                  {entry.playState}
                                </span>
                                {entry.isInfinite && (
                                  <span className={`rounded px-1 text-[9px] ${tokens.badgeAccent}`}>
                                    ∞ loop
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 font-mono text-[9.5px]">
                                <span>
                                  t={formatDurationMs(entry.currentTimeMs)} /{' '}
                                  {formatDurationMs(entry.durationMs)} ({entry.playbackRate}×)
                                </span>
                              </div>
                            </div>

                            {/* Timeline Bar */}
                            <div className="relative h-4 w-full overflow-hidden rounded bg-zinc-900/80 ring-1 ring-zinc-700/70">
                              {entry.delayMs > 0 && (
                                <div
                                  style={{ width: `${delayPct}%` }}
                                  title={`Delay ${formatDurationMs(entry.delayMs)}`}
                                  className="absolute top-0 bottom-0 left-0 bg-amber-500/35"
                                />
                              )}
                              <div
                                style={{ left: `${delayPct}%`, width: `${durPct}%` }}
                                className="absolute top-0.5 bottom-0.5 rounded bg-violet-500/55"
                              />
                              {playheadPct !== null && Number.isFinite(playheadPct) && (
                                <div
                                  style={{
                                    left: `${Math.max(0, Math.min(99, playheadPct))}%`,
                                  }}
                                  className="absolute top-0 bottom-0 w-0.5 bg-white"
                                />
                              )}
                            </div>

                            {/* Per-Animation Playback Controls */}
                            {entry.capabilities.canPlayPause && (
                              <div className="flex flex-wrap items-center gap-1">
                                <button
                                  type="button"
                                  data-testid={`wis-anim-play-${entry.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    applyControl(entry.id, 'play');
                                  }}
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                                >
                                  <Play className="h-2.5 w-2.5" aria-hidden="true" /> Play
                                </button>
                                <button
                                  type="button"
                                  data-testid={`wis-anim-pause-${entry.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    applyControl(entry.id, 'pause');
                                  }}
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                                >
                                  <Pause className="h-2.5 w-2.5" aria-hidden="true" /> Pause
                                </button>
                                {entry.capabilities.canReverse && (
                                  <button
                                    type="button"
                                    data-testid={`wis-anim-reverse-${entry.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      applyControl(entry.id, 'reverse');
                                    }}
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                                  >
                                    Reverse
                                  </button>
                                )}
                                {entry.capabilities.canRestart && (
                                  <button
                                    type="button"
                                    data-testid={`wis-anim-restart-${entry.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      applyControl(entry.id, 'restart');
                                    }}
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                                  >
                                    <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" /> Restart
                                  </button>
                                )}
                                {entry.capabilities.canCancel && (
                                  <button
                                    type="button"
                                    data-testid={`wis-anim-cancel-${entry.id}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      applyControl(entry.id, 'cancel');
                                    }}
                                    className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btnDanger}`}
                                  >
                                    <Square className="h-2.5 w-2.5" aria-hidden="true" /> Cancel
                                  </button>
                                )}
                                {entry.durationMs !== null && entry.durationMs > 0 && (
                                  <input
                                    type="range"
                                    aria-label={`Seek ${entry.name}`}
                                    data-testid={`wis-anim-seek-${entry.id}`}
                                    min={0}
                                    max={Math.round(entry.delayMs + entry.durationMs)}
                                    value={Math.max(
                                      0,
                                      Math.min(
                                        Math.round(entry.delayMs + entry.durationMs),
                                        Math.round(entry.currentTimeMs ?? 0),
                                      ),
                                    )}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      applyControl(entry.id, 'seek', Number(e.target.value))
                                    }
                                    className="ml-auto h-1.5 w-28 accent-violet-500"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {/* ELEMENT DETAILS & KEYFRAME INSPECTOR TAB */}
            {activeTab === 'details' && (
              <div className="space-y-2">
                {!selectedLive ? (
                  <div
                    className={`rounded-lg border p-4 text-center text-[11px] ${tokens.cardSurface} ${tokens.textMuted}`}
                  >
                    Select an animation from Overview, Animations, or Timeline to inspect keyframes
                    and host element actions.
                  </div>
                ) : (
                  <>
                    <div
                      data-testid="wis-anim-details-card"
                      className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-mono text-xs font-bold">{selectedLive.name}</div>
                          <div className={`font-mono text-[10px] ${tokens.textMuted}`}>
                            {selectedLive.selector} · {selectedLive.sourceType}
                          </div>
                        </div>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] ${playStateBadgeClass(selectedLive.playState, isDark)}`}
                        >
                          {selectedLive.playState}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-4">
                        <div className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}>
                          <div className={tokens.textMuted}>Duration</div>
                          <div className="font-mono font-semibold">
                            {formatDurationMs(selectedLive.durationMs)}
                          </div>
                        </div>
                        <div className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}>
                          <div className={tokens.textMuted}>Delay</div>
                          <div className="font-mono font-semibold">
                            {formatDurationMs(selectedLive.delayMs)}
                          </div>
                        </div>
                        <div className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}>
                          <div className={tokens.textMuted}>Iterations</div>
                          <div className="font-mono font-semibold">{selectedLive.iterations}</div>
                        </div>
                        <div className={`rounded border px-2 py-1 ${tokens.subtleSurface}`}>
                          <div className={tokens.textMuted}>Easing</div>
                          <div className="truncate font-mono font-semibold">
                            {selectedLive.easing}
                          </div>
                        </div>
                      </div>

                      <div className={`text-[10px] ${tokens.textMuted}`}>
                        <strong>Control Scope ({selectedLive.capabilities.scope}):</strong>{' '}
                        {selectedLive.capabilities.scopeNote}
                      </div>

                      {/* Element Actions */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedLive.nodeId && (
                          <>
                            <button
                              type="button"
                              data-testid="wis-anim-highlight-el"
                              onClick={() => onHighlightNode(selectedLive.nodeId)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                            >
                              <Eye className="h-3 w-3" aria-hidden="true" /> Highlight Element
                            </button>
                            <button
                              type="button"
                              data-testid="wis-anim-scroll-el"
                              onClick={() => {
                                if (selectedLive.nodeId) onScrollToNode(selectedLive.nodeId);
                              }}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                            >
                              Scroll to Element
                            </button>
                            <button
                              type="button"
                              data-testid="wis-anim-inspect-el"
                              onClick={() => {
                                if (selectedLive.nodeId) onInspectNode(selectedLive.nodeId, false);
                              }}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btnPrimary}`}
                            >
                              <ExternalLink className="h-3 w-3" aria-hidden="true" /> Inspect
                              Element
                            </button>
                            <button
                              type="button"
                              data-testid="wis-anim-visual-edit-el"
                              onClick={() => {
                                if (selectedLive.nodeId) onInspectNode(selectedLive.nodeId, true);
                              }}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                            >
                              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" /> Open in
                              Visual Editor
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          data-testid="wis-anim-copy-selector"
                          onClick={() => {
                            void handleCopy('selector', selectedLive.selector);
                          }}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" /> Copy Selector
                        </button>
                        <button
                          type="button"
                          data-testid="wis-anim-copy-css"
                          onClick={() => {
                            void handleCopy(
                              'animation CSS',
                              formatAnimationCssExport(selectedLive, result.keyframeRules),
                            );
                          }}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" /> Copy Animation CSS
                        </button>
                        {onGenerateEffectBrief && (
                          <button
                            type="button"
                            data-testid="wis-anim-recreate-effect"
                            onClick={() => onGenerateEffectBrief(selectedLive)}
                            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" /> Recreate Effect
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Keyframe Inspector */}
                    <div
                      data-testid="wis-anim-keyframes-inspector"
                      className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold">Keyframe Inspector</span>
                        <span className={`font-mono text-[9.5px] ${tokens.textMuted}`}>
                          Source: {selectedLive.keyframeSource}
                        </span>
                      </div>

                      {selectedLive.keyframes.length === 0 ? (
                        <div className={`rounded border p-2 text-[10.5px] ${tokens.subtleSurface}`}>
                          {selectedLive.keyframeLimitation ||
                            'No keyframe steps available for this entry.'}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {selectedLive.keyframes.map((step, sIdx) => (
                            <div
                              key={`${step.offsetLabel}-${sIdx}`}
                              className={`rounded border px-2.5 py-1.5 text-[10px] ${tokens.subtleSurface}`}
                            >
                              <div className={`font-mono font-semibold ${tokens.textAccent}`}>
                                {step.offsetLabel}
                              </div>
                              {step.properties.length === 0 ? (
                                <div className={tokens.textMuted}>No explicit declarations</div>
                              ) : (
                                <div className="mt-0.5 grid grid-cols-1 gap-0.5 font-mono text-[9.5px] sm:grid-cols-2">
                                  {step.properties.map((p, pIdx) => (
                                    <div key={`${p.property}-${pIdx}`}>
                                      <span className={tokens.textAccent}>{p.property}</span>:{' '}
                                      <span>{p.value}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* CSS & MOTION EXPORT TAB */}
            {activeTab === 'export' && (
              <div className="space-y-2">
                <div
                  className={`flex flex-wrap items-center gap-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                >
                  <button
                    type="button"
                    data-testid="wis-anim-export-json"
                    onClick={() => onExportJson(result, selectedLive)}
                    className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btnPrimary}`}
                  >
                    <Download className="h-3 w-3" aria-hidden="true" /> Export JSON Report
                  </button>
                  <button
                    type="button"
                    data-testid="wis-anim-export-md"
                    onClick={() => onExportMarkdown(result, selectedLive)}
                    className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                  >
                    <Download className="h-3 w-3" aria-hidden="true" /> Export Markdown
                  </button>
                  <button
                    type="button"
                    data-testid="wis-anim-copy-md"
                    onClick={() => {
                      void handleCopy(
                        'Markdown report',
                        formatAnimationsMarkdownExport(result, selectedLive),
                      );
                    }}
                    className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" /> Copy Markdown
                  </button>
                  {selectedLive && (
                    <button
                      type="button"
                      data-testid="wis-anim-export-css"
                      onClick={() => onExportCss(selectedLive, result.keyframeRules)}
                      className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                    >
                      <Download className="h-3 w-3" aria-hidden="true" /> Download Selected `.css`
                    </button>
                  )}
                </div>

                {selectedLive ? (
                  <div className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold">
                        CSS Export Preview — {selectedLive.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopy(
                            'CSS snippet',
                            formatAnimationCssExport(selectedLive, result.keyframeRules),
                          );
                        }}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" /> Copy CSS
                      </button>
                    </div>
                    <pre
                      data-testid="wis-anim-css-preview"
                      className={`max-h-[260px] overflow-auto rounded border p-2.5 font-mono text-[10px] whitespace-pre-wrap ${tokens.subtleSurface}`}
                    >
                      {formatAnimationCssExport(selectedLive, result.keyframeRules)}
                    </pre>
                  </div>
                ) : (
                  <div
                    className={`rounded-lg border p-4 text-center text-[11px] ${tokens.cardSurface} ${tokens.textMuted}`}
                  >
                    No animation entry available to preview CSS snippet.
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
