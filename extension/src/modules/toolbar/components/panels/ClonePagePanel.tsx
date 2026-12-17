import type {
  CloneDiscoverResult,
  CloneJobSnapshot,
  CloneJobStatus,
  CloneScope,
  CloneWaitStrategy,
  CompanionConfig,
  CompanionHealthInfo,
  VisualDiffImageRef,
} from '@wis/shared-types';
import { validateAndNormalizeTargetUrl } from '@wis/shared-utils';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  GitCompare,
  Globe,
  Monitor,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SkipForward,
  Smartphone,
  Square,
  Tablet,
  Terminal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { CodeHighlightView, type CodeLanguage } from '../CodeHighlightView.js';

interface ClonePagePanelProps {
  readonly isDark: boolean;
  readonly defaultUrl: string;
  readonly companionConfig: CompanionConfig;
  readonly companionHealth: CompanionHealthInfo | null;
  readonly companionPermissionGranted: boolean;
  readonly isCheckingCompanion: boolean;
  readonly discoveryResult: CloneDiscoverResult | null;
  readonly isDiscovering: boolean;
  readonly activeJob: CloneJobSnapshot | null;
  readonly error: string | null;
  readonly companionBridgeAvailable: boolean;
  readonly onUpdateCompanionConfig: (patch: Partial<CompanionConfig>) => Promise<void>;
  readonly onRequestCompanionPermission: () => Promise<void>;
  readonly onCheckCompanionHealth: () => Promise<void>;
  readonly onDiscoverPages: (opts: {
    readonly url: string;
    readonly maxPages: number;
    readonly maxDepth: number;
    readonly waitStrategy: CloneWaitStrategy;
    readonly sameOriginOnly: boolean;
    readonly includePatterns?: readonly string[];
    readonly excludePatterns?: readonly string[];
    readonly allowPrivateNetworks: boolean;
  }) => Promise<void>;
  readonly onStartCompanionClone: (opts: {
    readonly url: string;
    readonly scope: CloneScope;
    readonly maxPages: number;
    readonly maxDepth: number;
    readonly selectedUrls?: readonly string[];
    readonly waitStrategy: CloneWaitStrategy;
    readonly sameOriginOnly: boolean;
    readonly includePatterns?: readonly string[];
    readonly excludePatterns?: readonly string[];
    readonly collectAssets: boolean;
    readonly outputDir?: string;
    readonly allowPrivateNetworks: boolean;
  }) => Promise<void>;
  readonly onStartStandaloneClone: () => void;
  readonly onCancelJob: (jobId: string) => Promise<void>;
  readonly onSkipCurrentPage: (jobId: string) => Promise<void>;
  readonly onRetryFailedPages: (jobId: string) => Promise<void>;
  readonly onDownloadHtml?: (job: CloneJobSnapshot) => void;
  readonly onDownloadZip: (job: CloneJobSnapshot) => Promise<void>;
  readonly onSendFidelityToVisualDiff: (
    baseline: VisualDiffImageRef,
    candidate: VisualDiffImageRef,
  ) => void;
  readonly onExportIntelligenceZip?: () => void;
}

const PIPELINE_STAGES: readonly { readonly id: CloneJobStatus; readonly label: string }[] = [
  { id: 'validating-url', label: 'Validate URL' },
  { id: 'discovering', label: 'Discover' },
  { id: 'extracting', label: 'Extract DOM' },
  { id: 'collecting-assets', label: 'Assets' },
  { id: 'reconstructing', label: 'Reconstruct' },
  { id: 'verifying-visual', label: 'Fidelity' },
  { id: 'completed', label: 'Done' },
];

function parsePatternList(raw: string): readonly string[] | undefined {
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function formatElapsedMs(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function inferCodeLanguage(relativePath: string): CodeLanguage {
  if (relativePath.endsWith('.css')) return 'css';
  if (relativePath.endsWith('.html')) return 'html';
  if (relativePath.endsWith('.tsx')) return 'tsx';
  if (relativePath.endsWith('.ts')) return 'ts';
  if (relativePath.endsWith('.json')) return 'json';
  return 'md';
}

export function ClonePagePanel({
  isDark,
  defaultUrl,
  companionConfig,
  companionHealth,
  companionPermissionGranted,
  isCheckingCompanion,
  discoveryResult,
  isDiscovering,
  activeJob,
  error,
  companionBridgeAvailable,
  onUpdateCompanionConfig,
  onRequestCompanionPermission,
  onCheckCompanionHealth,
  onDiscoverPages,
  onStartCompanionClone,
  onStartStandaloneClone,
  onCancelJob,
  onSkipCurrentPage,
  onRetryFailedPages,
  onDownloadHtml,
  onDownloadZip,
  onSendFidelityToVisualDiff,
  onExportIntelligenceZip,
}: ClonePagePanelProps) {
  const tokens = getStudioTokens(isDark);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cloneOptionsOpen, setCloneOptionsOpen] = useState(false);
  const [companionHelpOpen, setCompanionHelpOpen] = useState(false);

  const [targetUrl, setTargetUrl] = useState(defaultUrl);
  const [scope, setScope] = useState<CloneScope>('current-page');
  const [maxPages, setMaxPages] = useState(5);
  const [maxDepth, setMaxDepth] = useState(1);
  const [waitStrategy, setWaitStrategy] = useState<CloneWaitStrategy>('networkidle');
  const [sameOriginOnly, setSameOriginOnly] = useState(true);
  const [includePatternsInput, setIncludePatternsInput] = useState('');
  const [excludePatternsInput, setExcludePatternsInput] = useState('');
  const [collectAssets, setCollectAssets] = useState(true);

  const [selectedFilePath, setSelectedFilePath] = useState<string>('src/App.tsx');
  const [resultSubTab, setResultSubTab] = useState<
    'overview' | 'code' | 'preview' | 'pages' | 'assets' | 'warnings' | 'report'
  >('overview');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>(
    'desktop',
  );
  const [copiedKey, setCopiedKey] = useState<'html' | 'css' | 'file' | null>(null);
  const [elapsedTick, setElapsedTick] = useState<number>(0);

  // Companion config draft fields (scoped to current companionConfig object)
  const [configOverride, setConfigOverride] = useState<{
    readonly source: CompanionConfig;
    readonly port: string;
    readonly token: string;
    readonly outputDir: string;
    readonly allowPrivate: boolean;
  } | null>(null);
  const activeOverride =
    configOverride && configOverride.source === companionConfig ? configOverride : null;
  const portDraft = activeOverride ? activeOverride.port : String(companionConfig.port);
  const tokenDraft = activeOverride ? activeOverride.token : companionConfig.token;
  const outputDirDraft = activeOverride ? activeOverride.outputDir : companionConfig.outputDir;
  const allowPrivateDraft = activeOverride
    ? activeOverride.allowPrivate
    : companionConfig.allowPrivateNetworks;

  const updateConfigDraft = (
    patch: Partial<{ port: string; token: string; outputDir: string; allowPrivate: boolean }>,
  ) => {
    setConfigOverride({
      source: companionConfig,
      port: patch.port ?? portDraft,
      token: patch.token ?? tokenDraft,
      outputDir: patch.outputDir ?? outputDirDraft,
      allowPrivate: patch.allowPrivate ?? allowPrivateDraft,
    });
  };

  // Discovered URL selection derived per discoveryResult without setState-in-effect
  const [urlSelectionOverride, setUrlSelectionOverride] = useState<{
    readonly source: CloneDiscoverResult | null;
    readonly urls: readonly string[];
  } | null>(null);
  const selectedUrls = useMemo(
    () =>
      urlSelectionOverride && urlSelectionOverride.source === discoveryResult
        ? urlSelectionOverride.urls
        : (discoveryResult?.pages.map((p) => p.url) ?? []),
    [discoveryResult, urlSelectionOverride],
  );
  const setSelectedUrls = (
    updater: readonly string[] | ((prev: readonly string[]) => readonly string[]),
  ) => {
    const nextUrls = typeof updater === 'function' ? updater(selectedUrls) : updater;
    setUrlSelectionOverride({ source: discoveryResult, urls: nextUrls });
  };

  const urlCheck = useMemo(() => validateAndNormalizeTargetUrl(targetUrl), [targetUrl]);

  const isRunning = Boolean(
    activeJob &&
    activeJob.status !== 'completed' &&
    activeJob.status !== 'failed' &&
    activeJob.status !== 'cancelled',
  );
  const doneWithFiles = Boolean(
    activeJob &&
    (activeJob.status === 'completed' || activeJob.status === 'cancelled') &&
    activeJob.files.length > 0,
  );

  // Elapsed timer tick while job runs
  useEffect(() => {
    if (!isRunning) return;
    const interval = window.setInterval(() => setElapsedTick(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [isRunning]);

  const currentPhaseKey = `${activeJob?.jobId ?? 'none'}:${isRunning ? 'run' : doneWithFiles ? 'done' : 'idle'}`;
  const [tabOverride, setTabOverride] = useState<{
    readonly phaseKey: string;
    readonly tab: 'setup' | 'progress' | 'results';
  } | null>(null);
  const effectiveTab: 'setup' | 'progress' | 'results' =
    tabOverride && tabOverride.phaseKey === currentPhaseKey
      ? isRunning && tabOverride.tab === 'setup'
        ? 'progress'
        : tabOverride.tab
      : doneWithFiles
        ? 'results'
        : isRunning
          ? 'progress'
          : 'setup';

  const setTab = (nextTab: 'setup' | 'progress' | 'results') => {
    setTabOverride({ phaseKey: currentPhaseKey, tab: nextTab });
    if (nextTab === 'results') {
      setResultSubTab('overview');
    }
  };

  const activeFile =
    activeJob?.files.find((f) => f.relativePath === selectedFilePath) ??
    activeJob?.files.find((f) => f.relativePath === 'src/App.tsx') ??
    activeJob?.files[0] ??
    null;

  const combinedCssPreview = useMemo(() => {
    if (!activeJob) return '';
    const cssFiles = activeJob.files.filter((f) => f.relativePath.endsWith('.css'));
    if (cssFiles.length === 0) return '/* No external stylesheet tokens generated. */';
    return cssFiles.map((f) => `/* === ${f.relativePath} === */\n${f.content.trim()}`).join('\n\n');
  }, [activeJob]);

  const standaloneHtmlText = useMemo(() => {
    if (!activeJob) return '';
    if (activeJob.standalonePreviewHtml?.trim()) {
      return activeJob.standalonePreviewHtml;
    }
    const indexHtml = activeJob.files.find((f) => f.relativePath === 'index.html');
    return indexHtml?.content ?? '<!-- No HTML output generated. -->';
  }, [activeJob]);

  const companionReady = Boolean(companionHealth?.ok && companionHealth?.playwrightReady);

  const toggleSelectedUrl = (url: string) => {
    setSelectedUrls((prev) =>
      prev.includes(url) ? prev.filter((item) => item !== url) : [...prev, url],
    );
  };

  const handleCopyText = async (text: string, key: 'html' | 'css' | 'file') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // ignore clipboard errors in headless environments
    }
  };

  const startCompanionWithOptions = async () => {
    if (!urlCheck.valid) return;
    const includePatterns = parsePatternList(includePatternsInput);
    const excludePatterns = parsePatternList(excludePatternsInput);
    await onStartCompanionClone({
      url: urlCheck.normalizedUrl,
      scope,
      maxPages,
      maxDepth,
      ...(scope === 'selected-pages' && selectedUrls.length > 0 ? { selectedUrls } : {}),
      waitStrategy,
      sameOriginOnly,
      ...(includePatterns ? { includePatterns } : {}),
      ...(excludePatterns ? { excludePatterns } : {}),
      collectAssets,
      ...(companionConfig.outputDir ? { outputDir: companionConfig.outputDir } : {}),
      allowPrivateNetworks: companionConfig.allowPrivateNetworks,
    });
  };

  const currentStageIndex = useMemo(() => {
    if (!activeJob) return 0;
    const idx = PIPELINE_STAGES.findIndex((s) => s.id === activeJob.status);
    if (activeJob.status === 'completed') return PIPELINE_STAGES.length - 1;
    if (idx >= 0) return idx;
    return 1;
  }, [activeJob]);

  const elapsedMs = activeJob
    ? Math.max(
        0,
        (isRunning && elapsedTick > 0 ? elapsedTick : new Date(activeJob.updatedAt).getTime()) -
          new Date(activeJob.createdAt).getTime(),
      )
    : 0;

  return (
    <div data-testid="wis-clone-panel" className="flex h-full min-h-0 flex-col gap-2">
      {/* Studio Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'setup', label: '1. Setup' },
              { id: 'progress', label: isRunning ? '2. Progress ●' : '2. Progress' },
              {
                id: 'results',
                label: activeJob?.files.length
                  ? `3. Results (${activeJob.files.length})`
                  : '3. Results',
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`wis-clone-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                effectiveTab === item.id ? tokens.pillActive : tokens.btn
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            data-testid="wis-clone-companion-status"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
              companionReady ? tokens.bannerSuccess : tokens.bannerWarning
            }`}
          >
            {companionReady ? (
              <>
                <CheckCircle2 className="h-3 w-3" />
                <span>Companion Connected (v{companionHealth?.version})</span>
              </>
            ) : isCheckingCompanion ? (
              <span>Checking Companion…</span>
            ) : !companionPermissionGranted && companionBridgeAvailable ? (
              <span>Companion Offline · Permission Needed (Standalone Ready)</span>
            ) : (
              <span>Companion Offline · Standalone Ready</span>
            )}
          </span>

          <button
            type="button"
            data-testid="wis-clone-settings-toggle"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${
              settingsOpen ? tokens.pillActive : tokens.btn
            }`}
          >
            <Settings className="h-3 w-3" />
            <span>Companion</span>
          </button>
        </div>
      </div>

      {/* Optional Companion Connection Drawer */}
      {settingsOpen && (
        <div
          data-testid="wis-clone-companion-settings"
          className={`space-y-2 rounded-lg border p-2.5 text-[11px] ${tokens.cardSurface}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
              <span>Local Companion Connection (127.0.0.1 Only)</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCompanionHelpOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
              >
                <Terminal className="h-3 w-3" />
                <span>{companionHelpOpen ? 'Hide CLI Setup' : 'Start Instructions'}</span>
              </button>
              {companionBridgeAvailable && !companionPermissionGranted && (
                <button
                  type="button"
                  data-testid="wis-clone-grant-permission"
                  onClick={() => void onRequestCompanionPermission()}
                  className={`rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                >
                  Grant 127.0.0.1 Host Access
                </button>
              )}
            </div>
          </div>

          {companionHelpOpen && (
            <div className={`space-y-1 rounded border p-2 text-[10px] ${tokens.subtleSurface}`}>
              <div className={`font-semibold ${tokens.textAccent}`}>
                Starting & Troubleshooting Local Companion
              </div>
              <div>
                1. Run <code>npm run dev:companion</code> (or <code>npx wis-companion</code>) in the
                project root.
              </div>
              <div>
                2. Copy the 64-char bearer token printed in the companion terminal and paste it
                below.
              </div>
              <div>
                3. If Playwright browsers are missing, run{' '}
                <code>npx playwright install chromium</code>.
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="space-y-1">
              <span className={`block text-[10px] ${tokens.textMuted}`}>Loopback Port</span>
              <input
                type="number"
                data-testid="wis-clone-port-input"
                value={portDraft}
                onChange={(e) => updateConfigDraft({ port: e.target.value })}
                className={`w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className={`block text-[10px] ${tokens.textMuted}`}>
                Per-Install Bearer Token (from companion terminal)
              </span>
              <input
                type="password"
                data-testid="wis-clone-token-input"
                value={tokenDraft}
                placeholder="Paste 64-char companion auth token"
                onChange={(e) => updateConfigDraft({ token: e.target.value })}
                className={`w-full rounded border px-2 py-1 font-mono text-[11px] ${tokens.input}`}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-3">
            <label className="space-y-1 sm:col-span-2">
              <span className={`block text-[10px] ${tokens.textMuted}`}>
                Approved Output Subdirectory (optional, inside companion export root)
              </span>
              <input
                type="text"
                data-testid="wis-clone-outdir-input"
                value={outputDirDraft}
                placeholder={
                  companionHealth?.approvedRootDir ?? 'Default ~/.web-inspector-studio/exports'
                }
                onChange={(e) => updateConfigDraft({ outputDir: e.target.value })}
                className={`w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
              />
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                data-testid="wis-clone-save-config"
                onClick={() =>
                  void onUpdateCompanionConfig({
                    port: Number(portDraft) || 47832,
                    token: tokenDraft,
                    outputDir: outputDirDraft,
                    allowPrivateNetworks: allowPrivateDraft,
                  }).then(() => onCheckCompanionHealth())
                }
                className={`rounded px-3 py-1.5 text-[11px] font-semibold ${tokens.btnPrimary}`}
              >
                Save & Test
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-[10px]">
            <input
              type="checkbox"
              data-testid="wis-clone-allow-private"
              checked={allowPrivateDraft}
              onChange={(e) => updateConfigDraft({ allowPrivate: e.target.checked })}
              className="accent-violet-500"
            />
            <span>
              Explicitly allow local/private targets (127.0.0.1 / LAN) for local dev testing
              (blocked by default for SSRF protection).
            </span>
          </label>
        </div>
      )}

      {error && (
        <div
          data-testid="wis-clone-error"
          role="alert"
          className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.bannerError}`}
        >
          {error}
        </div>
      )}

      {/* TAB 1: SETUP */}
      {effectiveTab === 'setup' && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          <div className={`rounded-lg border px-3 py-2 text-[10.5px] ${tokens.bannerWarning}`}>
            <strong>Approximation & Permission Notice:</strong> Website cloning generates an
            editable <strong>React + TypeScript + Vite</strong> project and standalone HTML
            approximation—not proprietary backend logic, authentication, or private source code.
            Only clone sites you own or have permission to reproduce.
          </div>

          <div className={`space-y-2.5 rounded-lg border p-3 ${tokens.cardSurface}`}>
            <label className="block space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold">Target Website URL</span>
                {urlCheck.valid && urlCheck.normalizedUrl !== targetUrl.trim() && (
                  <span
                    data-testid="wis-clone-normalized-url"
                    className={`truncate font-mono text-[10px] ${tokens.textMuted}`}
                  >
                    Normalized: {urlCheck.normalizedUrl}
                  </span>
                )}
              </div>
              <input
                type="url"
                data-testid="wis-clone-url-input"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://example.com"
                className={`w-full rounded-md border px-2.5 py-1.5 font-mono text-xs ${tokens.input}`}
              />
              {!urlCheck.valid && urlCheck.error && (
                <div data-testid="wis-clone-url-error" className="text-[10px] text-rose-400">
                  {urlCheck.error}
                </div>
              )}
            </label>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <span className={`block text-[10px] ${tokens.textMuted}`}>Page Scope</span>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'current-page', label: 'Current Page' },
                      { id: 'selected-pages', label: 'Selected Pages' },
                      { id: 'site-crawl', label: 'Site Crawl' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`wis-clone-scope-${item.id}`}
                      aria-pressed={scope === item.id}
                      onClick={() => setScope(item.id)}
                      className={`rounded border px-2 py-1 text-[10.5px] font-medium ${
                        scope === item.id ? tokens.pillActive : tokens.btn
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1">
                <span className={`block text-[10px] ${tokens.textMuted}`}>Max Pages (1–25)</span>
                <input
                  type="number"
                  data-testid="wis-clone-max-pages"
                  min={1}
                  max={25}
                  value={maxPages}
                  onChange={(e) =>
                    setMaxPages(Math.max(1, Math.min(25, Number(e.target.value) || 1)))
                  }
                  className={`w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
                />
              </label>

              <label className="space-y-1">
                <span className={`block text-[10px] ${tokens.textMuted}`}>Crawl Depth (0–3)</span>
                <input
                  type="number"
                  data-testid="wis-clone-max-depth"
                  min={0}
                  max={3}
                  value={maxDepth}
                  onChange={(e) =>
                    setMaxDepth(Math.max(0, Math.min(3, Number(e.target.value) || 0)))
                  }
                  className={`w-full rounded border px-2 py-1 text-[11px] ${tokens.input}`}
                />
              </label>
            </div>

            {/* Crawl & Output Options */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span className={`block text-[10px] ${tokens.textMuted}`}>
                  Include Path / URL Patterns (comma-separated, optional)
                </span>
                <input
                  type="text"
                  data-testid="wis-clone-include-patterns"
                  value={includePatternsInput}
                  onChange={(e) => setIncludePatternsInput(e.target.value)}
                  placeholder="e.g. /pricing, /docs/*"
                  className={`w-full rounded border px-2 py-1 font-mono text-[10.5px] ${tokens.input}`}
                />
              </label>
              <label className="space-y-1">
                <span className={`block text-[10px] ${tokens.textMuted}`}>
                  Exclude Path / URL Patterns (comma-separated, optional)
                </span>
                <input
                  type="text"
                  data-testid="wis-clone-exclude-patterns"
                  value={excludePatternsInput}
                  onChange={(e) => setExcludePatternsInput(e.target.value)}
                  placeholder="e.g. /auth*, *.pdf"
                  className={`w-full rounded border px-2 py-1 font-mono text-[10.5px] ${tokens.input}`}
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-[10.5px]">
                <span>
                  Output:{' '}
                  <strong className={tokens.textAccent}>
                    React + TS + Vite &amp; Standalone HTML
                  </strong>
                </span>
                <label className="flex items-center gap-1">
                  <span className={tokens.textMuted}>Wait:</span>
                  <select
                    aria-label="Wait strategy"
                    value={waitStrategy}
                    onChange={(e) => setWaitStrategy(e.target.value as CloneWaitStrategy)}
                    className={`rounded border px-1.5 py-0.5 text-[10.5px] ${tokens.input}`}
                  >
                    <option value="networkidle">Network Idle</option>
                    <option value="load">Page Load</option>
                  </select>
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={sameOriginOnly}
                    onChange={(e) => setSameOriginOnly(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>Same-origin links</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="checkbox"
                    checked={collectAssets}
                    onChange={(e) => setCollectAssets(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>Bundle assets</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {companionReady && (
                  <button
                    type="button"
                    data-testid="wis-clone-discover-btn"
                    disabled={isDiscovering || !urlCheck.valid}
                    onClick={() => {
                      const includePatterns = parsePatternList(includePatternsInput);
                      const excludePatterns = parsePatternList(excludePatternsInput);
                      void onDiscoverPages({
                        url: urlCheck.normalizedUrl,
                        maxPages,
                        maxDepth,
                        waitStrategy,
                        sameOriginOnly,
                        ...(includePatterns ? { includePatterns } : {}),
                        ...(excludePatterns ? { excludePatterns } : {}),
                        allowPrivateNetworks: companionConfig.allowPrivateNetworks,
                      });
                    }}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50 ${tokens.btn}`}
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{isDiscovering ? 'Discovering…' : 'Discover Pages'}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="wis-clone-start-standalone"
                  onClick={onStartStandaloneClone}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium ${tokens.btn}`}
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  <span>Standalone Quick Clone</span>
                </button>

                <button
                  type="button"
                  data-testid="wis-clone-start-companion"
                  disabled={!companionReady || !urlCheck.valid}
                  onClick={() => void startCompanionWithOptions()}
                  className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[11px] font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${tokens.btnPrimary}`}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Clone with Companion</span>
                </button>
              </div>
            </div>
          </div>

          {/* Stage C: Discovery Preview & Page Selection */}
          {discoveryResult && (
            <div
              data-testid="wis-clone-discovered-list"
              className={`space-y-1.5 rounded-lg border p-2.5 text-[11px] ${tokens.cardSurface}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                <span>
                  Discovered Pages ({discoveryResult.pages.length}/{maxPages} limit) · Selected{' '}
                  {selectedUrls.length}
                </span>
                <div className="flex items-center gap-2 text-[10px]">
                  <button
                    type="button"
                    onClick={() => setSelectedUrls(discoveryResult.pages.map((p) => p.url))}
                    className="text-violet-400 hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedUrls([])}
                    className={tokens.textMuted}
                  >
                    Clear
                  </button>
                </div>
              </div>
              {discoveryResult.warnings.map((w, idx) => (
                <div key={`disc-w-${idx}`} className={`text-[10px] ${tokens.textWarning}`}>
                  {w}
                </div>
              ))}
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {discoveryResult.pages.map((page) => {
                  const checked = selectedUrls.includes(page.url);
                  return (
                    <label
                      key={page.normalizedUrl}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded border px-2 py-1 ${tokens.subtleSurface}`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectedUrl(page.url)}
                          className="accent-violet-500"
                        />
                        <span className="truncate font-mono text-[10.5px] font-medium">
                          {page.routePath}
                        </span>
                        <span className={`truncate text-[10px] ${tokens.textMuted}`}>
                          {page.title}
                        </span>
                      </span>
                      <span className={`shrink-0 text-[9.5px] ${tokens.textMuted}`}>
                        {page.isNavLink ? 'Nav' : 'Link'} · depth {page.depth}
                        {page.httpStatus ? ` · HTTP ${page.httpStatus}` : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PROGRESS */}
      {effectiveTab === 'progress' && (
        <div
          data-testid="wis-clone-progress-view"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5"
        >
          {!activeJob ? (
            <div className={`py-10 text-center text-xs ${tokens.textMuted}`}>
              No active cloning job. Configure a target in Setup to begin.
            </div>
          ) : (
            <>
              <div className={`rounded-lg border p-3 ${tokens.cardSurface}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Globe className="h-3.5 w-3.5 text-violet-400" />
                      <span>{activeJob.stageMessage}</span>
                    </div>
                    <div className={`mt-0.5 text-[10.5px] ${tokens.textMuted}`}>
                      Status: <strong className="uppercase">{activeJob.status}</strong> · Elapsed:{' '}
                      <strong className="font-mono">{formatElapsedMs(elapsedMs)}</strong>
                      {activeJob.currentUrl ? ` · Current: ${activeJob.currentUrl}` : ''}
                    </div>
                  </div>

                  {isRunning && activeJob.mode === 'companion' && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="wis-clone-skip-page"
                        onClick={() => void onSkipCurrentPage(activeJob.jobId)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] ${tokens.btn}`}
                      >
                        <SkipForward className="h-3 w-3" />
                        <span>Skip Page</span>
                      </button>
                      <button
                        type="button"
                        data-testid="wis-clone-cancel-job"
                        onClick={() => void onCancelJob(activeJob.jobId)}
                        className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-medium ${tokens.btnDanger}`}
                      >
                        <Square className="h-3 w-3" />
                        <span>Cancel Job</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Multi-stage pipeline progress indicators */}
                <div className="mt-3 flex flex-wrap items-center gap-1">
                  {PIPELINE_STAGES.map((stage, idx) => {
                    const completed = idx < currentStageIndex || activeJob.status === 'completed';
                    const active = idx === currentStageIndex && activeJob.status !== 'completed';
                    return (
                      <div
                        key={stage.id}
                        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                          completed
                            ? tokens.bannerSuccess
                            : active
                              ? tokens.pillActive
                              : tokens.subtleSurface
                        }`}
                      >
                        {stage.label}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
                  {[
                    { label: 'Discovered', value: activeJob.pagesDiscovered },
                    { label: 'Processed', value: activeJob.pagesProcessed },
                    {
                      label: 'Remaining',
                      value: Math.max(0, activeJob.pagesDiscovered - activeJob.pagesProcessed),
                    },
                    { label: 'Succeeded', value: activeJob.pagesSucceeded },
                    { label: 'Failed', value: activeJob.pagesFailed },
                    {
                      label: 'Assets',
                      value: `${activeJob.assetsCollected} ok / ${activeJob.assetsFailed} fail`,
                    },
                  ].map((stat) => (
                    <div key={stat.label} className={`rounded border p-2 ${tokens.subtleSurface}`}>
                      <div className={`text-[10px] ${tokens.textMuted}`}>{stat.label}</div>
                      <div className="font-mono text-xs font-semibold">{stat.value}</div>
                    </div>
                  ))}
                </div>
              </div>

              {(activeJob.warnings.length > 0 || activeJob.errors.length > 0) && (
                <div
                  className={`space-y-1 rounded-lg border p-2.5 text-[10.5px] ${tokens.cardSurface}`}
                >
                  <div className="font-semibold">Pipeline Diagnostics</div>
                  {activeJob.errors.map((e, i) => (
                    <div key={`err-${i}`} className="flex items-start gap-1.5 text-rose-400">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                      <span>{e}</span>
                    </div>
                  ))}
                  {activeJob.warnings.map((w, i) => (
                    <div
                      key={`warn-${i}`}
                      className={`flex items-start gap-1.5 ${tokens.textMuted}`}
                    >
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-400" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: RESULTS */}
      {effectiveTab === 'results' && (
        <div data-testid="wis-clone-results-view" className="flex min-h-0 flex-1 flex-col gap-2">
          {!activeJob || activeJob.files.length === 0 ? (
            <div className={`py-10 text-center text-xs ${tokens.textMuted}`}>
              No generated project available yet. Run Companion Clone or Standalone Quick Clone
              first.
            </div>
          ) : (
            <>
              {/* Results Studio Action Header (inspired by reference Clone modal) */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 ${tokens.cardSurface}`}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {onDownloadHtml && (
                    <button
                      type="button"
                      data-testid="wis-clone-download-html"
                      onClick={() => onDownloadHtml(activeJob)}
                      className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold ${tokens.btnPrimary}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download .html</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="wis-clone-download-zip"
                    onClick={() => void onDownloadZip(activeJob)}
                    className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold ${
                      onDownloadHtml ? tokens.btn : tokens.btnPrimary
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download ZIP</span>
                  </button>

                  {onExportIntelligenceZip && (
                    <button
                      type="button"
                      data-testid="wis-clone-export-intelligence-zip"
                      onClick={onExportIntelligenceZip}
                      className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-semibold ${tokens.btn}`}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Intelligence ZIP</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="wis-clone-clone-options-btn"
                    onClick={() => setCloneOptionsOpen((o) => !o)}
                    title="View clone configuration details"
                    className={`rounded border p-1 ${cloneOptionsOpen ? tokens.pillActive : tokens.btn}`}
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>

                  <div className="ml-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <span className="truncate">
                        {activeJob.pages[0]?.title || 'Reconstructed Project'}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium uppercase ${
                          activeJob.status === 'completed'
                            ? tokens.bannerSuccess
                            : tokens.bannerWarning
                        }`}
                      >
                        {activeJob.status} · {activeJob.pagesSucceeded}/{activeJob.pagesDiscovered}{' '}
                        pages
                      </span>
                    </div>
                    <div className={`truncate font-mono text-[9.5px] ${tokens.textMuted}`}>
                      {activeJob.finalUrl}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {activeJob.canRetryFailedPages && (
                    <button
                      type="button"
                      data-testid="wis-clone-retry-failed"
                      onClick={() => void onRetryFailedPages(activeJob.jobId)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Retry Failed</span>
                    </button>
                  )}

                  {activeJob.report?.fidelity.desktop?.originalScreenshotDataUrl &&
                    activeJob.report.fidelity.desktop.reconstructedScreenshotDataUrl && (
                      <button
                        type="button"
                        data-testid="wis-clone-open-visual-diff"
                        onClick={() => {
                          const desk = activeJob.report?.fidelity.desktop;
                          if (
                            !desk?.originalScreenshotDataUrl ||
                            !desk.reconstructedScreenshotDataUrl
                          ) {
                            return;
                          }
                          onSendFidelityToVisualDiff(
                            {
                              id: `${activeJob.jobId}-orig`,
                              label: `Original (${activeJob.finalUrl})`,
                              source: 'studio-capture',
                              width: desk.originalWidth,
                              height: desk.originalHeight,
                              byteSize: desk.originalScreenshotDataUrl.length,
                              createdAt: activeJob.createdAt,
                              dataUrl: desk.originalScreenshotDataUrl,
                            },
                            {
                              id: `${activeJob.jobId}-recon`,
                              label: 'Reconstructed Preview',
                              source: 'studio-capture',
                              width: desk.reconstructedWidth,
                              height: desk.reconstructedHeight,
                              byteSize: desk.reconstructedScreenshotDataUrl.length,
                              createdAt: activeJob.updatedAt,
                              dataUrl: desk.reconstructedScreenshotDataUrl,
                            },
                          );
                        }}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                      >
                        <GitCompare className="h-3 w-3" />
                        <span>Visual Diff</span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => setTab('setup')}
                    title="Back to Clone Setup"
                    className={`rounded border p-1 ${tokens.iconBtn}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {cloneOptionsOpen && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[10.5px] ${tokens.subtleSurface}`}
                >
                  <span>
                    Engine: <strong>{activeJob.mode}</strong> · Scope:{' '}
                    <strong>{activeJob.report?.scope ?? scope}</strong> · Assets:{' '}
                    <strong>{activeJob.assetsCollected} bundled</strong> /{' '}
                    <strong>{activeJob.assetsFailed} failed or remote</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab('setup')}
                    className="text-violet-400 hover:underline"
                  >
                    Adjust Setup Options
                  </button>
                </div>
              )}

              {/* Results Navigation Tabs */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'overview', label: 'HTML / CSS & Live Preview' },
                    { id: 'code', label: `React Files (${activeJob.files.length})` },
                    { id: 'preview', label: 'Preview & Visual Fidelity' },
                    { id: 'pages', label: `Pages (${activeJob.pages.length})` },
                    { id: 'assets', label: `Assets (${activeJob.assets.length})` },
                    {
                      id: 'warnings',
                      label: `Warnings (${activeJob.warnings.length + (activeJob.report?.unsupportedBehaviors.length ?? 0)})`,
                    },
                    { id: 'report', label: 'Report' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    data-testid={`wis-clone-res-tab-${sub.id}`}
                    onClick={() => setResultSubTab(sub.id)}
                    className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                      resultSubTab === sub.id ? tokens.pillActive : tokens.btn
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {activeJob.outputDirectory && (
                <div
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[10px] ${tokens.subtleSurface}`}
                >
                  <FolderOpen className="h-3.5 w-3.5 text-violet-400" />
                  <span className="truncate font-mono">
                    Saved locally to: {activeJob.outputDirectory}
                  </span>
                </div>
              )}

              {/* SUB-TAB 1: OVERVIEW (Side-by-Side HTML & CSS + Live Preview + React Entry) */}
              {resultSubTab === 'overview' && (
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
                  {/* Side-by-Side HTML Preview & CSS Preview */}
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    <div
                      data-testid="wis-clone-html-panel"
                      className={`flex flex-col overflow-hidden rounded-lg border ${tokens.cardSurface}`}
                    >
                      <div className="flex items-center justify-between border-b border-zinc-800/80 px-2.5 py-1.5">
                        <span className="text-[11px] font-semibold">HTML preview</span>
                        <button
                          type="button"
                          data-testid="wis-clone-copy-html"
                          onClick={() => void handleCopyText(standaloneHtmlText, 'html')}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                        >
                          {copiedKey === 'html' ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === 'html' ? 'Copied' : 'Copy all'}</span>
                        </button>
                      </div>
                      <CodeHighlightView
                        code={standaloneHtmlText}
                        language="html"
                        isDark={isDark}
                        className="h-40 p-2.5"
                      />
                    </div>

                    <div
                      data-testid="wis-clone-css-panel"
                      className={`flex flex-col overflow-hidden rounded-lg border ${tokens.cardSurface}`}
                    >
                      <div className="flex items-center justify-between border-b border-zinc-800/80 px-2.5 py-1.5">
                        <span className="text-[11px] font-semibold">CSS preview</span>
                        <button
                          type="button"
                          data-testid="wis-clone-copy-css"
                          onClick={() => void handleCopyText(combinedCssPreview, 'css')}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                        >
                          {copiedKey === 'css' ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === 'css' ? 'Copied' : 'Copy all'}</span>
                        </button>
                      </div>
                      <CodeHighlightView
                        code={combinedCssPreview}
                        language="css"
                        isDark={isDark}
                        className="h-40 p-2.5"
                      />
                    </div>
                  </div>

                  {/* Live Scrollable & Viewport-Resizable Preview */}
                  <div
                    className={`flex flex-col overflow-hidden rounded-lg border ${tokens.cardSurface}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-2.5 py-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold">Preview</span>
                        <span className={`text-[10px] ${tokens.textMuted}`}>
                          Rendered from generated static reconstruction output
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            { id: 'desktop', label: 'Desktop', icon: Monitor },
                            { id: 'tablet', label: 'Tablet', icon: Tablet },
                            { id: 'mobile', label: 'Mobile', icon: Smartphone },
                          ] as const
                        ).map((vp) => {
                          const Icon = vp.icon;
                          return (
                            <button
                              key={vp.id}
                              type="button"
                              data-testid={`wis-clone-preview-vp-${vp.id}`}
                              onClick={() => setPreviewViewport(vp.id)}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${
                                previewViewport === vp.id ? tokens.pillActive : tokens.btn
                              }`}
                            >
                              <Icon className="h-3 w-3" />
                              <span>{vp.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      className={`flex justify-center overflow-auto p-2 ${
                        isDark ? 'bg-zinc-950' : 'bg-zinc-200/70'
                      }`}
                    >
                      <iframe
                        data-testid="wis-clone-preview-iframe"
                        title="Reconstructed website static preview"
                        sandbox="allow-same-origin"
                        srcDoc={activeJob.standalonePreviewHtml ?? ''}
                        style={{
                          width:
                            previewViewport === 'mobile'
                              ? '390px'
                              : previewViewport === 'tablet'
                                ? '768px'
                                : '100%',
                        }}
                        className="h-52 shrink-0 rounded border border-zinc-700 bg-white"
                      />
                    </div>
                  </div>

                  {/* Generated React Entry Source Bar (preserves code preview visibility) */}
                  {activeFile && (
                    <div
                      className={`flex flex-col overflow-hidden rounded-lg border ${tokens.cardSurface}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-2.5 py-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-[10.5px] font-semibold ${tokens.textAccent}`}
                          >
                            React + Vite Source: {activeFile.relativePath}
                          </span>
                          <select
                            aria-label="Select generated file"
                            value={activeFile.relativePath}
                            onChange={(e) => setSelectedFilePath(e.target.value)}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${tokens.input}`}
                          >
                            {activeJob.files.map((f) => (
                              <option key={f.relativePath} value={f.relativePath}>
                                {f.relativePath}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(activeFile.content, 'file')}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                        >
                          {copiedKey === 'file' ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedKey === 'file' ? 'Copied' : 'Copy all'}</span>
                        </button>
                      </div>
                      <CodeHighlightView
                        testId="wis-clone-code-preview"
                        code={activeFile.content}
                        language={inferCodeLanguage(activeFile.relativePath)}
                        isDark={isDark}
                        className="max-h-36 p-2.5"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 2: FULL PROJECT CODE EXPLORER */}
              {resultSubTab === 'code' && (
                <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 md:grid-cols-12">
                  <div
                    className={`min-h-0 overflow-y-auto rounded-lg border p-1.5 md:col-span-4 ${tokens.subtleSurface}`}
                  >
                    {activeJob.files.map((f) => {
                      const active = activeFile?.relativePath === f.relativePath;
                      return (
                        <button
                          key={f.relativePath}
                          type="button"
                          onClick={() => setSelectedFilePath(f.relativePath)}
                          className={`mb-0.5 block w-full truncate rounded px-2 py-1 text-left font-mono text-[10.5px] transition ${
                            active ? tokens.pillActive : tokens.textSecondary
                          }`}
                        >
                          {f.relativePath}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className={`flex min-h-0 flex-col rounded-lg border p-2 md:col-span-8 ${tokens.cardSurface}`}
                  >
                    {activeFile && (
                      <>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span
                            className={`truncate font-mono text-[11px] font-semibold ${tokens.textAccent}`}
                          >
                            {activeFile.relativePath}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(activeFile.content, 'file')}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                          >
                            {copiedKey === 'file' ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            <span>{copiedKey === 'file' ? 'Copied' : 'Copy all'}</span>
                          </button>
                        </div>
                        <CodeHighlightView
                          testId="wis-clone-code-preview"
                          code={activeFile.content}
                          language={inferCodeLanguage(activeFile.relativePath)}
                          isDark={isDark}
                          showLineNumbers
                          className="min-h-0 flex-1 rounded p-2.5"
                        />
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 3: PREVIEW & VISUAL FIDELITY */}
              {resultSubTab === 'preview' && (
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                  {activeJob.report?.fidelity && (
                    <div
                      className={`rounded-md border px-2.5 py-1.5 text-[10.5px] ${tokens.subtleSurface}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-3">
                          {activeJob.report.fidelity.desktop?.pixelDiffPercentage !== null &&
                            activeJob.report.fidelity.desktop?.pixelDiffPercentage !==
                              undefined && (
                              <span>
                                Desktop Delta:{' '}
                                <strong className={tokens.textAccent}>
                                  {activeJob.report.fidelity.desktop.pixelDiffPercentage}%
                                </strong>{' '}
                                (
                                {activeJob.report.fidelity.desktop.correctionPassApplied
                                  ? '1 CSS alignment pass applied'
                                  : 'baseline pass'}
                                )
                              </span>
                            )}
                          {activeJob.report.fidelity.mobile?.pixelDiffPercentage !== null &&
                            activeJob.report.fidelity.mobile?.pixelDiffPercentage !== undefined && (
                              <span>
                                Mobile Delta:{' '}
                                <strong>
                                  {activeJob.report.fidelity.mobile.pixelDiffPercentage}%
                                </strong>
                              </span>
                            )}
                        </div>
                        <div className="flex items-center gap-1">
                          {(['desktop', 'tablet', 'mobile'] as const).map((vp) => (
                            <button
                              key={`fullvp-${vp}`}
                              type="button"
                              onClick={() => setPreviewViewport(vp)}
                              className={`rounded border px-1.5 py-0.5 text-[10px] capitalize ${
                                previewViewport === vp ? tokens.pillActive : tokens.btn
                              }`}
                            >
                              {vp}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className={`mt-0.5 text-[10px] ${tokens.textMuted}`}>
                        {activeJob.report.fidelity.honestyNote}
                      </div>
                    </div>
                  )}

                  <div
                    className={`flex min-h-0 flex-1 justify-center overflow-auto rounded-lg border p-2 ${
                      isDark ? 'border-zinc-700 bg-zinc-950' : 'border-zinc-300 bg-zinc-200/70'
                    }`}
                  >
                    <iframe
                      data-testid="wis-clone-preview-iframe"
                      title="Reconstructed website static preview"
                      sandbox="allow-same-origin"
                      srcDoc={activeJob.standalonePreviewHtml ?? ''}
                      style={{
                        width:
                          previewViewport === 'mobile'
                            ? '390px'
                            : previewViewport === 'tablet'
                              ? '768px'
                              : '100%',
                      }}
                      className="h-full min-h-[260px] shrink-0 rounded border border-zinc-700 bg-white"
                    />
                  </div>
                </div>
              )}

              {/* SUB-TAB 4: PAGES */}
              {resultSubTab === 'pages' && (
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5 text-[11px]">
                  {activeJob.pages.map((p) => (
                    <div
                      key={p.normalizedUrl}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${tokens.cardSurface}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{p.title || p.routePath}</div>
                        <div className={`truncate font-mono text-[10px] ${tokens.textMuted}`}>
                          {p.routePath} · {p.normalizedUrl}
                        </div>
                        {p.reason && (
                          <div className={`text-[10px] ${tokens.textWarning}`}>{p.reason}</div>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          p.status === 'completed'
                            ? tokens.bannerSuccess
                            : p.status === 'failed'
                              ? tokens.bannerError
                              : tokens.subtleSurface
                        }`}
                      >
                        {p.status}
                        {p.httpStatus ? ` (${p.httpStatus})` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* SUB-TAB 5: ASSETS */}
              {resultSubTab === 'assets' && (
                <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5 text-[11px]">
                  {activeJob.assets.length === 0 ? (
                    <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
                      No external assets recorded for this reconstruction.
                    </div>
                  ) : (
                    activeJob.assets.map((asset) => (
                      <div
                        key={asset.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[10.5px] ${tokens.cardSurface}`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-mono">{asset.sourceUrl}</div>
                          <div className={`text-[10px] ${tokens.textMuted}`}>
                            {asset.category} · {asset.mimeType ?? 'unknown'} ·{' '}
                            {asset.byteSize > 0 ? `${Math.round(asset.byteSize / 1024)} KB` : 'ref'}
                            {asset.reason ? ` · ${asset.reason}` : ''}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded border px-2 py-0.5 text-[9.5px] font-semibold uppercase ${
                            asset.status === 'downloaded' || asset.status === 'inline'
                              ? tokens.bannerSuccess
                              : asset.status === 'blocked' || asset.status === 'failed'
                                ? tokens.bannerError
                                : tokens.subtleSurface
                          }`}
                        >
                          {asset.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* SUB-TAB 6: WARNINGS & UNSUPPORTED */}
              {resultSubTab === 'warnings' && (
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5 text-[11px]">
                  {activeJob.warnings.length > 0 && (
                    <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                      <div className={`font-semibold ${tokens.textWarning}`}>Pipeline Warnings</div>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[10.5px]">
                        {activeJob.warnings.map((w, i) => (
                          <li key={`w-${i}`}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {activeJob.report && activeJob.report.unsupportedBehaviors.length > 0 && (
                    <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                      <div className={`font-semibold ${tokens.textDanger}`}>
                        Unsupported Behaviors / Authentication Boundaries
                      </div>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[10.5px]">
                        {activeJob.report.unsupportedBehaviors.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* SUB-TAB 7: RECONSTRUCTION REPORT */}
              {resultSubTab === 'report' && activeJob.report && (
                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5 text-[11px]">
                  <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                    <div className="font-semibold">Summary</div>
                    <div className={`mt-1 text-[10.5px] ${tokens.textSecondary}`}>
                      Mode: <strong>{activeJob.report.mode}</strong> · Pages:{' '}
                      <strong>
                        {activeJob.pagesSucceeded}/{activeJob.pagesDiscovered}
                      </strong>{' '}
                      · Assets Downloaded: <strong>{activeJob.report.assetsDownloaded}</strong> ·
                      Blocked/Failed: <strong>{activeJob.report.assetsBlockedOrFailed}</strong>
                    </div>
                  </div>

                  {activeJob.report.unsupportedBehaviors.length > 0 && (
                    <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                      <div className={`font-semibold ${tokens.textWarning}`}>
                        Unsupported Behaviors
                      </div>
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px]">
                        {activeJob.report.unsupportedBehaviors.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                    <div className="font-semibold">Assets ({activeJob.assets.length})</div>
                    <div className="mt-1 max-h-36 space-y-1 overflow-y-auto">
                      {activeJob.assets.length === 0 ? (
                        <div className={tokens.textMuted}>No external assets recorded.</div>
                      ) : (
                        activeJob.assets.map((asset) => (
                          <div
                            key={asset.id}
                            className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-[10px] ${tokens.subtleSurface}`}
                          >
                            <span className="truncate font-mono">{asset.sourceUrl}</span>
                            <span className="shrink-0 font-medium uppercase">{asset.status}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
