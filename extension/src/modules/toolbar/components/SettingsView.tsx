import type {
  AiInterpretationResult,
  AiProviderId,
  AiRouterStatusResponse,
  AiRoutingPreferences,
  AssetLibraryStorageState,
  CaptureStorageQuotaInfo,
  ColabConfigUpdateRequest,
  ColabProviderState,
  ColabTestConnectionResult,
  ColorFormat,
  CssUnit,
  GeminiConfigUpdateRequest,
  GeminiTestConnectionResult,
  StudioSettings,
  ThemeMode,
  ToolId,
} from '@wis/shared-types';
import { DEFAULT_SETTINGS, TOOL_REGISTRY, formatBytes } from '@wis/shared-utils';
import {
  Check,
  Copy,
  Cpu,
  Database,
  Download,
  HelpCircle,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { getStudioTokens } from '../styles/tokens.js';
import { copyText } from '../utils/clipboard.js';

export type SettingsTabId = 'general' | 'tools' | 'ai-mcp' | 'storage';

interface SettingsViewProps {
  readonly settings: StudioSettings;
  readonly isDark: boolean;
  readonly initialTab?: SettingsTabId;
  readonly captureQuota?: CaptureStorageQuotaInfo | null;
  readonly assetCollectionsState?: AssetLibraryStorageState | null;
  readonly aiStatus?: AiRouterStatusResponse | null;
  readonly aiStatusError?: string | null;
  readonly companionPort?: number;
  readonly companionHasToken?: boolean;
  readonly companionPermissionGranted?: boolean;
  readonly latestAiInterpretation?: AiInterpretationResult | null;
  readonly isRunningIntelligence?: boolean;
  readonly onUpdateSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  readonly onResetSettings: () => Promise<void>;
  readonly onResetPosition: () => Promise<void>;
  readonly onRefreshAiStatus?: () => Promise<void>;
  readonly onRequestCompanionPermission?: () => Promise<boolean>;
  readonly onPairCompanionToken?: (token: string) => Promise<void>;
  readonly onUpdateAiPrefs?: (patch: Partial<AiRoutingPreferences>) => Promise<void>;
  readonly onPublishIntelligenceToMcp?: () => Promise<void>;
  readonly onExportIntelligenceZip?: () => void;
  readonly onRunAiWebsiteAnalysis?: () => Promise<void>;
  readonly onSaveColabConfig?: (patch: ColabConfigUpdateRequest) => Promise<void>;
  readonly onTestColabConnection?: () => Promise<ColabTestConnectionResult | null>;
  readonly onClearColabConfig?: () => Promise<void>;
  readonly onSaveGeminiConfig?: (patch: GeminiConfigUpdateRequest) => Promise<void>;
  readonly onTestGeminiConnection?: () => Promise<GeminiTestConnectionResult | null>;
  readonly onClearGeminiConfig?: () => Promise<void>;
  readonly onClearAssetCache?: () => Promise<void>;
  readonly onClose: () => void;
}

function formatColabStateLabel(state: ColabProviderState | undefined): string {
  switch (state) {
    case 'connected':
      return 'Ready';
    case 'connecting':
      return 'Connecting…';
    case 'service-reachable':
      return 'Service reachable';
    case 'model-not-ready':
      return 'Model loading / not ready';
    case 'gpu-busy':
      return 'GPU busy';
    case 'inference-running':
      return 'Inference running';
    case 'auth-failed':
      return 'Authentication failure';
    case 'tunnel-expired':
      return 'Tunnel expired';
    case 'disconnected':
      return 'Disconnected';
    case 'error':
      return 'Error';
    default:
      return 'Not configured';
  }
}

function getColabStateBadgeClass(
  state: ColabProviderState | undefined,
  tokens: ReturnType<typeof getStudioTokens>,
): string {
  switch (state) {
    case 'connected':
      return tokens.bannerSuccess;
    case 'auth-failed':
    case 'tunnel-expired':
    case 'error':
      return tokens.bannerError;
    case 'connecting':
    case 'inference-running':
      return tokens.badgeAccent;
    default:
      return tokens.bannerWarning;
  }
}

const ANTIGRAVITY_MCP_SNIPPET = `{
  "mcpServers": {
    "web-inspector-studio": {
      "command": "node",
      "args": ["D:/webdev/companion/dist/mcp-server.js"]
    }
  }
}`;

export function SettingsView({
  settings,
  isDark,
  initialTab = 'general',
  captureQuota = null,
  assetCollectionsState = null,
  aiStatus = null,
  aiStatusError = null,
  companionPort = 47832,
  companionHasToken = false,
  companionPermissionGranted = true,
  latestAiInterpretation = null,
  isRunningIntelligence = false,
  onUpdateSettings,
  onResetSettings,
  onResetPosition,
  onRefreshAiStatus,
  onRequestCompanionPermission,
  onPairCompanionToken,
  onUpdateAiPrefs,
  onPublishIntelligenceToMcp,
  onExportIntelligenceZip,
  onRunAiWebsiteAnalysis,
  onSaveColabConfig,
  onTestColabConnection,
  onClearColabConfig,
  onSaveGeminiConfig,
  onTestGeminiConnection,
  onClearGeminiConfig,
  onClearAssetCache,
  onClose,
}: SettingsViewProps) {
  const tokens = getStudioTokens(isDark);
  const [tab, setTab] = useState<SettingsTabId>(initialTab);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [colabUrlDraft, setColabUrlDraft] = useState<string | null>(null);
  const [colabTokenDraft, setColabTokenDraft] = useState('');
  const [colabAllowLoopbackDraft, setColabAllowLoopbackDraft] = useState<boolean | null>(null);
  const [isTestingColab, setIsTestingColab] = useState(false);
  const [isSavingColab, setIsSavingColab] = useState(false);
  const [colabTestFeedback, setColabTestFeedback] = useState<string | null>(null);
  const [geminiKeyDraft, setGeminiKeyDraft] = useState('');
  const [geminiModelDraft, setGeminiModelDraft] = useState<string | null>(null);
  const [isSavingGemini, setIsSavingGemini] = useState(false);
  const [isTestingGemini, setIsTestingGemini] = useState(false);
  const [geminiTestFeedback, setGeminiTestFeedback] = useState<string | null>(null);
  const [companionTokenDraft, setCompanionTokenDraft] = useState('');
  const [isPairingCompanion, setIsPairingCompanion] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [portDraftState, setPortDraftState] = useState<{
    readonly source: number;
    readonly value: string;
  }>({ source: settings.companionPort, value: String(settings.companionPort) });
  const portDraft =
    portDraftState.source === settings.companionPort
      ? portDraftState.value
      : String(settings.companionPort);
  const setPortDraft = (value: string) =>
    setPortDraftState({ source: settings.companionPort, value });

  const labelText = tokens.textMuted;
  const pillBase = tokens.btn;
  const pillActive = `${tokens.pillActive} ${tokens.focusRing}`;

  const commitPort = async () => {
    const parsed = Number.parseInt(portDraft, 10);
    if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
      await onUpdateSettings({ companionPort: parsed });
    } else {
      setPortDraft(String(settings.companionPort));
    }
  };

  const hiddenSet = new Set<ToolId>(settings.hiddenTools ?? []);
  const toggleToolVisibility = async (toolId: ToolId) => {
    const nextHidden = new Set(hiddenSet);
    if (nextHidden.has(toolId)) {
      nextHidden.delete(toolId);
    } else {
      if (TOOL_REGISTRY.length - nextHidden.size <= 3) return;
      nextHidden.add(toolId);
    }
    await onUpdateSettings({ hiddenTools: Array.from(nextHidden) });
  };

  const copyMcpSnippet = async () => {
    const ok = await copyText(ANTIGRAVITY_MCP_SNIPPET, rootRef.current?.getRootNode());
    if (ok) {
      setCopiedMcp(true);
      window.setTimeout(() => setCopiedMcp(false), 1800);
    }
  };

  return (
    <div
      ref={rootRef}
      data-testid="wis-settings-panel"
      className="flex min-h-0 flex-1 flex-col gap-2.5 text-[11px]"
    >
      {/* Top Section Tabs + Done */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-zinc-700/35 pb-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'general', label: 'General', icon: Sliders },
              { id: 'tools', label: 'Toolbar Tools', icon: HelpCircle },
              { id: 'ai-mcp', label: 'AI & MCP', icon: Cpu },
              { id: 'storage', label: 'Storage & Guide', icon: Database },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`wis-settings-tab-${id}`}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-medium transition ${
                tab === id ? pillActive : pillBase
              }`}
            >
              <Icon className="h-3 w-3" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          className={`rounded border px-2 py-1 text-[10px] font-medium ${pillBase}`}
        >
          Done
        </button>
      </div>

      {/* GENERAL SETTINGS */}
      {tab === 'general' && (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <div className={`mb-1 text-[10px] font-medium ${labelText}`}>Theme</div>
              <div className="flex gap-1">
                {(['dark', 'light'] satisfies readonly ThemeMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`wis-setting-theme-${mode}`}
                    onClick={() => void onUpdateSettings({ theme: mode })}
                    className={`flex-1 rounded border px-2 py-1 capitalize transition ${
                      settings.theme === mode ? pillActive : pillBase
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className={`mb-1 text-[10px] font-medium ${labelText}`}>CSS Unit</div>
              <div className="flex gap-1">
                {(['px', 'rem'] satisfies readonly CssUnit[]).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => void onUpdateSettings({ cssUnit: unit })}
                    className={`flex-1 rounded border px-2 py-1 font-mono transition ${
                      settings.cssUnit === unit ? pillActive : pillBase
                    }`}
                  >
                    {unit}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className={`mb-1 text-[10px] font-medium ${labelText}`}>Color Format</div>
              <div className="grid grid-cols-4 gap-1">
                {(['hex', 'rgb', 'hsl', 'oklch'] satisfies readonly ColorFormat[]).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => void onUpdateSettings({ colorFormat: fmt })}
                    className={`rounded border px-1 py-1 font-mono text-[10px] uppercase transition ${
                      settings.colorFormat === fmt ? pillActive : pillBase
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className={`mb-1 text-[10px] font-medium ${labelText}`}>
                Local Companion Port
              </div>
              <input
                type="number"
                min={1024}
                max={65535}
                value={portDraft}
                onChange={(e) => setPortDraft(e.target.value)}
                onBlur={() => void commitPort()}
                aria-label="Local companion port"
                className={`w-full rounded border px-2 py-1 font-mono text-[11px] outline-none ${tokens.input}`}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 border-t border-zinc-700/35 pt-2">
            <label className="flex cursor-pointer items-center gap-1.5 select-none">
              <input
                type="checkbox"
                data-testid="wis-setting-default-expanded"
                checked={settings.defaultExpandedMore}
                onChange={(e) => void onUpdateSettings({ defaultExpandedMore: e.target.checked })}
                className="accent-violet-500"
              />
              <span className={labelText}>Expand More Tools section by default</span>
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-zinc-700/35 pt-2">
            <span className={`text-[10px] ${labelText}`}>
              Shortcut: <kbd className="font-mono">Ctrl/Cmd+K</kbd> opens Command Palette ·{' '}
              <kbd className="font-mono">Alt+Shift+I</kbd> toggles dock
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void onResetPosition()}
                className={`rounded border px-2 py-0.5 text-[10px] ${pillBase}`}
              >
                Reset Pos
              </button>
              <button
                type="button"
                onClick={() => {
                  setPortDraft(String(DEFAULT_SETTINGS.companionPort));
                  void onResetSettings();
                }}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${pillBase}`}
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                Defaults
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOOLBAR VISIBILITY */}
      {tab === 'tools' && (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
          <div className={`text-[10.5px] ${tokens.textSecondary}`}>
            Choose which of the 21 tools appear in the floating dock. Hidden tools remain accessible
            via the <strong>Command Palette</strong> (<kbd className="font-mono">Ctrl/Cmd+K</kbd>).
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {TOOL_REGISTRY.map((tool) => {
              const visible = !hiddenSet.has(tool.id);
              return (
                <label
                  key={tool.id}
                  data-testid={`wis-setting-tool-vis-${tool.id}`}
                  className={`flex cursor-pointer items-center justify-between gap-1.5 rounded border px-2 py-1 text-[10.5px] ${tokens.subtleSurface}`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={visible}
                      onChange={() => void toggleToolVisibility(tool.id)}
                      className="accent-violet-500"
                    />
                    <span className="truncate font-medium">{tool.label}</span>
                  </span>
                  <span className={`font-mono text-[9px] ${tokens.textMuted}`}>
                    {tool.status === 'planned' ? `P${tool.plannedPhase}` : tool.shortcutHint}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* AI ROUTER & PRIVATE MCP */}
      {tab === 'ai-mcp' && (
        <div
          data-testid="wis-ai-mcp-settings"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5"
        >
          {/* Website Intelligence Quick Pipeline */}
          <div className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">Website Intelligence &amp; Antigravity MCP</div>
              <span
                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${
                  aiStatus?.companionConnected ? tokens.bannerSuccess : tokens.bannerWarning
                }`}
              >
                {aiStatus?.companionConnected ? 'Companion & MCP Ready' : 'Offline Mode Active'}
              </span>
            </div>

            <p className={`text-[10px] ${tokens.textMuted}`}>
              Export the current page&apos;s complete <code>website-intelligence/</code> package
              (DESIGN.md, W3C tokens, motion.json, assets, screenshots) locally or publish to
              Antigravity via private stdio MCP.
            </p>

            <div className="flex flex-wrap gap-1.5">
              {onPublishIntelligenceToMcp && (
                <button
                  type="button"
                  data-testid="wis-publish-mcp-btn"
                  disabled={isRunningIntelligence}
                  onClick={() => void onPublishIntelligenceToMcp()}
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-medium ${tokens.btnPrimary}`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>
                    {isRunningIntelligence ? 'Publishing…' : 'Publish to Antigravity MCP'}
                  </span>
                </button>
              )}
              {onExportIntelligenceZip && (
                <button
                  type="button"
                  data-testid="wis-export-intel-zip-btn"
                  onClick={onExportIntelligenceZip}
                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                >
                  <Download className="h-3 w-3" />
                  <span>Export intelligence.zip</span>
                </button>
              )}
              {onRunAiWebsiteAnalysis && (
                <button
                  type="button"
                  data-testid="wis-ai-interpret-page-btn"
                  disabled={isRunningIntelligence}
                  onClick={() => void onRunAiWebsiteAnalysis()}
                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10.5px] font-medium ${tokens.btn}`}
                >
                  <Cpu className="h-3 w-3" />
                  <span>AI Recreate Briefing</span>
                </button>
              )}
              {onRefreshAiStatus && (
                <button
                  type="button"
                  onClick={() => void onRefreshAiStatus()}
                  className={`rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                >
                  Refresh Status
                </button>
              )}
            </div>

            {latestAiInterpretation && (
              <div
                data-testid="wis-ai-interpretation-output"
                className={`space-y-1 rounded border p-2 text-[10px] ${tokens.subtleSurface}`}
              >
                <div className={`font-semibold ${tokens.textAccent}`}>
                  {latestAiInterpretation.provider} ({latestAiInterpretation.model}) ·{' '}
                  {latestAiInterpretation.durationMs}ms
                </div>
                {latestAiInterpretation.warning && (
                  <div className={tokens.textWarning}>{latestAiInterpretation.warning}</div>
                )}
                <pre className="max-h-28 overflow-auto whitespace-pre-wrap font-mono text-[9.5px]">
                  {latestAiInterpretation.summaryMarkdown}
                </pre>
              </div>
            )}
          </div>

          {/* Model Router Preferences */}
          <div className={`space-y-2 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
            <div className="font-semibold">
              Multi-Model Router (Hybrid + Balanced · Keys Stay in Companion OS Env)
            </div>
            {aiStatus ? (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <label className="flex flex-col gap-0.5">
                    <span className={`text-[9.5px] ${tokens.textMuted}`}>Routing Mode</span>
                    <select
                      aria-label="AI routing mode"
                      value={aiStatus.preferences.mode}
                      onChange={(e) =>
                        void onUpdateAiPrefs?.({
                          mode: e.target.value as AiRoutingPreferences['mode'],
                        })
                      }
                      className={`rounded border px-1.5 py-1 text-[10.5px] ${tokens.input}`}
                    >
                      <option value="hybrid-balanced">Hybrid + Balanced (Recommended)</option>
                      <option value="offline-only">
                        Offline Deterministic Only (Zero API calls)
                      </option>
                      <option value="manual">Manual Provider Pinning</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className={`text-[9.5px] ${tokens.textMuted}`}>
                      Vision Provider (Screenshots)
                    </span>
                    <select
                      aria-label="Preferred vision AI provider"
                      data-testid="wis-vision-provider-select"
                      value={aiStatus.preferences.visionProvider}
                      onChange={(e) =>
                        void onUpdateAiPrefs?.({
                          visionProvider: e.target.value as AiProviderId,
                        })
                      }
                      className={`rounded border px-1.5 py-1 text-[10.5px] ${tokens.input}`}
                    >
                      {aiStatus.providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.available ? 'Ready' : p.configured ? 'Standby' : 'Not set'})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className={`text-[9.5px] ${tokens.textMuted}`}>
                      Reasoning &amp; Prompt Provider
                    </span>
                    <select
                      aria-label="Preferred reasoning AI provider"
                      data-testid="wis-reasoning-provider-select"
                      value={aiStatus.preferences.reasoningProvider}
                      onChange={(e) => {
                        const prov = e.target.value as AiProviderId;
                        void onUpdateAiPrefs?.({
                          reasoningProvider: prov,
                          promptProvider: prov,
                        });
                      }}
                      className={`rounded border px-1.5 py-1 text-[10.5px] ${tokens.input}`}
                    >
                      {aiStatus.providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.available ? 'Ready' : p.configured ? 'Standby' : 'Not set'})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex cursor-pointer items-center gap-1.5 text-[10px]">
                  <input
                    type="checkbox"
                    data-testid="wis-ai-screenshot-consent"
                    checked={aiStatus.preferences.allowScreenshotTransmission}
                    onChange={(e) =>
                      void onUpdateAiPrefs?.({ allowScreenshotTransmission: e.target.checked })
                    }
                    className="accent-violet-500"
                  />
                  <span>
                    Allow sending selected screenshots to connected visual AI provider (never sent
                    automatically without explicit opt-in)
                  </span>
                </label>

                {/* Google Gemini API Card (Primary Vision & Reasoning) */}
                <div
                  data-testid="wis-gemini-provider-card"
                  className={`space-y-2 rounded-md border p-2 ${tokens.subtleSurface}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="font-semibold text-[10.5px]">
                      Google Gemini API (Primary Vision &amp; Reasoning)
                    </div>
                    <span
                      data-testid="wis-gemini-status-badge"
                      className={`rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                        aiStatus.gemini?.hasApiKey ? tokens.bannerSuccess : tokens.bannerWarning
                      }`}
                    >
                      {isTestingGemini
                        ? 'Testing…'
                        : aiStatus.gemini?.hasApiKey
                          ? 'Ready'
                          : 'Not configured'}
                    </span>
                  </div>

                  <p className={`text-[9.5px] ${tokens.textMuted}`}>
                    Paste your free-tier or paid key from <code>aistudio.google.com/apikey</code>.
                    Saved encrypted in local companion OS storage (
                    <code>{aiStatus.gemini?.keyStorageBackend ?? 'none'}</code>) — never in Chrome
                    storage, logs, or MCP exports.
                  </p>

                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-0.5">
                      <span className={`text-[9.5px] ${tokens.textMuted}`}>
                        Gemini API Key ({aiStatus.gemini?.hasApiKey ? 'Stored securely' : 'Not set'}
                        )
                      </span>
                      <input
                        type="password"
                        data-testid="wis-gemini-key-input"
                        autoComplete="off"
                        placeholder={
                          aiStatus.gemini?.hasApiKey
                            ? '•••••••• (enter to replace)'
                            : 'Paste AIza... Gemini API key'
                        }
                        value={geminiKeyDraft}
                        onChange={(e) => setGeminiKeyDraft(e.target.value)}
                        className={`rounded border px-1.5 py-1 text-[10px] ${tokens.input}`}
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <span className={`text-[9.5px] ${tokens.textMuted}`}>Gemini Model</span>
                      <select
                        data-testid="wis-gemini-model-select"
                        value={geminiModelDraft ?? aiStatus.gemini?.model ?? 'gemini-2.5-flash'}
                        onChange={(e) => setGeminiModelDraft(e.target.value)}
                        className={`rounded border px-1.5 py-1 text-[10px] ${tokens.input}`}
                      >
                        <option value="gemini-2.5-flash">gemini-2.5-flash (Fast · Balanced)</option>
                        <option value="gemini-2.5-pro">gemini-2.5-pro (Higher Reasoning)</option>
                        <option value="gemini-2.0-flash">gemini-2.0-flash</option>
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onSaveGeminiConfig && (
                      <button
                        type="button"
                        data-testid="wis-gemini-save-btn"
                        disabled={isSavingGemini}
                        onClick={() => {
                          setIsSavingGemini(true);
                          setGeminiTestFeedback(null);
                          void onSaveGeminiConfig({
                            ...(geminiKeyDraft.trim() ? { apiKey: geminiKeyDraft.trim() } : {}),
                            model: geminiModelDraft ?? aiStatus.gemini?.model ?? 'gemini-2.5-flash',
                          })
                            .then(() => {
                              setGeminiKeyDraft('');
                              setGeminiModelDraft(null);
                            })
                            .finally(() => setIsSavingGemini(false));
                        }}
                        className={`rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                      >
                        {isSavingGemini ? 'Saving…' : 'Save Gemini Key'}
                      </button>
                    )}
                    {onTestGeminiConnection && (
                      <button
                        type="button"
                        data-testid="wis-gemini-test-btn"
                        disabled={isTestingGemini}
                        onClick={() => {
                          setIsTestingGemini(true);
                          setGeminiTestFeedback(null);
                          void onTestGeminiConnection()
                            .then((res) => {
                              if (res) setGeminiTestFeedback(`${res.message} (${res.latencyMs}ms)`);
                            })
                            .finally(() => setIsTestingGemini(false));
                        }}
                        className={`rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                      >
                        {isTestingGemini ? 'Testing…' : 'Test Gemini'}
                      </button>
                    )}
                    {onClearGeminiConfig && aiStatus.gemini?.hasApiKey && (
                      <button
                        type="button"
                        data-testid="wis-gemini-clear-btn"
                        onClick={() => {
                          setGeminiKeyDraft('');
                          setGeminiTestFeedback(null);
                          void onClearGeminiConfig();
                        }}
                        className={`rounded border px-2 py-1 text-[10px] ${tokens.btnDanger}`}
                      >
                        Clear Key
                      </button>
                    )}
                  </div>

                  {(geminiTestFeedback || aiStatus.gemini?.lastError) && (
                    <div
                      data-testid="wis-gemini-feedback"
                      className={`text-[9.5px] ${
                        aiStatus.gemini?.hasApiKey && !aiStatus.gemini?.lastError
                          ? tokens.textSuccess
                          : tokens.textWarning
                      }`}
                    >
                      {geminiTestFeedback ?? aiStatus.gemini?.lastError}
                    </div>
                  )}
                </div>

                {/* Optional Advanced Colab GPU Worker (Collapsed by default when Gemini is primary) */}
                <details
                  className={`rounded-md border ${tokens.subtleSurface}`}
                  open={Boolean(
                    aiStatus.colab?.status && aiStatus.colab.status !== 'not-configured',
                  )}
                >
                  <summary
                    className={`cursor-pointer px-2 py-1.5 text-[10px] font-medium select-none ${tokens.textSecondary}`}
                  >
                    Optional: Advanced Google Colab Qwen3-VL Worker
                  </summary>
                  <div data-testid="wis-colab-provider-card" className="space-y-2 p-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="font-semibold text-[10.5px]">
                        Google Colab Qwen3-VL Worker (Optional · On-Demand)
                      </div>
                      <span
                        data-testid="wis-colab-status-badge"
                        className={`rounded border px-1.5 py-0.5 text-[9px] font-medium ${
                          isTestingColab
                            ? tokens.badgeAccent
                            : getColabStateBadgeClass(aiStatus.colab?.status, tokens)
                        }`}
                      >
                        {isTestingColab
                          ? 'Connecting…'
                          : formatColabStateLabel(aiStatus.colab?.status)}
                      </span>
                    </div>

                    <p className={`text-[9.5px] ${tokens.textMuted}`}>
                      Colab runtimes are temporary and must be started manually. Probes{' '}
                      <code>GET /health</code> (liveness) and authenticated{' '}
                      <code>GET /v1/status</code> (model &amp; GPU readiness) strictly via Local
                      Companion. Bearer token stays in OS secret storage (
                      <code>{aiStatus.colab?.tokenStorageBackend ?? 'none'}</code>) — never in
                      Chrome storage, logs, or MCP exports.
                    </p>

                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      <label className="flex flex-col gap-0.5">
                        <span className={`text-[9.5px] ${tokens.textMuted}`}>
                          Colab Tunnel API URL (HTTPS)
                        </span>
                        <input
                          type="url"
                          data-testid="wis-colab-url-input"
                          placeholder="https://xxxx.ngrok-free.app"
                          value={colabUrlDraft ?? aiStatus.colab?.apiUrl ?? ''}
                          onChange={(e) => setColabUrlDraft(e.target.value)}
                          className={`rounded border px-1.5 py-1 text-[10px] ${tokens.input}`}
                        />
                      </label>
                      <label className="flex flex-col gap-0.5">
                        <span className={`text-[9.5px] ${tokens.textMuted}`}>
                          Bearer Token ({aiStatus.colab?.hasToken ? 'Stored securely' : 'Not set'})
                        </span>
                        <input
                          type="password"
                          data-testid="wis-colab-token-input"
                          autoComplete="off"
                          placeholder={
                            aiStatus.colab?.hasToken
                              ? '•••••••• (enter to replace)'
                              : 'Paste Colab API token'
                          }
                          value={colabTokenDraft}
                          onChange={(e) => setColabTokenDraft(e.target.value)}
                          className={`rounded border px-1.5 py-1 text-[10px] ${tokens.input}`}
                        />
                      </label>
                    </div>

                    <label className="flex cursor-pointer items-center gap-1.5 text-[9.5px]">
                      <input
                        type="checkbox"
                        data-testid="wis-colab-loopback-toggle"
                        checked={
                          colabAllowLoopbackDraft ?? aiStatus.colab?.allowLoopbackHttp ?? false
                        }
                        onChange={(e) => setColabAllowLoopbackDraft(e.target.checked)}
                        className="accent-violet-500"
                      />
                      <span className={tokens.textMuted}>
                        Allow loopback <code>http://127.0.0.1</code> / <code>localhost</code> (local
                        dev only)
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {onSaveColabConfig && (
                        <button
                          type="button"
                          data-testid="wis-colab-save-btn"
                          disabled={isSavingColab}
                          onClick={() => {
                            setIsSavingColab(true);
                            setColabTestFeedback(null);
                            void onSaveColabConfig({
                              apiUrl: (colabUrlDraft ?? aiStatus.colab?.apiUrl ?? '').trim(),
                              ...(colabTokenDraft.trim()
                                ? { bearerToken: colabTokenDraft.trim() }
                                : {}),
                              allowLoopbackHttp:
                                colabAllowLoopbackDraft ??
                                aiStatus.colab?.allowLoopbackHttp ??
                                false,
                            })
                              .then(() => {
                                setColabTokenDraft('');
                                setColabUrlDraft(null);
                                setColabAllowLoopbackDraft(null);
                              })
                              .finally(() => setIsSavingColab(false));
                          }}
                          className={`rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                        >
                          {isSavingColab ? 'Saving…' : 'Save Colab Config'}
                        </button>
                      )}
                      {onTestColabConnection && (
                        <button
                          type="button"
                          data-testid="wis-colab-test-btn"
                          disabled={isTestingColab}
                          onClick={() => {
                            setIsTestingColab(true);
                            setColabTestFeedback(null);
                            void onTestColabConnection()
                              .then((res) => {
                                if (res)
                                  setColabTestFeedback(`${res.message} (${res.latencyMs}ms)`);
                              })
                              .finally(() => setIsTestingColab(false));
                          }}
                          className={`rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                        >
                          {isTestingColab ? 'Testing…' : 'Test Connection'}
                        </button>
                      )}
                      {onClearColabConfig &&
                        (aiStatus.colab?.apiUrl || aiStatus.colab?.hasToken) && (
                          <button
                            type="button"
                            data-testid="wis-colab-clear-btn"
                            onClick={() => {
                              setColabTokenDraft('');
                              setColabUrlDraft('');
                              setColabTestFeedback(null);
                              void onClearColabConfig();
                            }}
                            className={`rounded border px-2 py-1 text-[10px] ${tokens.btnDanger}`}
                          >
                            Disconnect / Clear Credentials
                          </button>
                        )}
                    </div>

                    <div
                      className={`flex flex-wrap gap-x-3 gap-y-0.5 text-[9.5px] ${tokens.textMuted}`}
                    >
                      <span data-testid="wis-colab-model-meta">
                        Model: {aiStatus.colab?.modelName ?? 'Not detected yet'}
                      </span>
                      <span data-testid="wis-colab-gpu-meta">
                        GPU: {aiStatus.colab?.gpuName ?? 'Not detected yet'}
                      </span>
                      <span>
                        Last inference:{' '}
                        {aiStatus.colab?.lastInferenceAt
                          ? new Date(aiStatus.colab.lastInferenceAt).toLocaleTimeString()
                          : 'None yet'}
                      </span>
                    </div>

                    {(colabTestFeedback || aiStatus.colab?.lastError) && (
                      <div
                        data-testid="wis-colab-feedback"
                        className={`text-[9.5px] ${
                          aiStatus.colab?.status === 'connected'
                            ? tokens.textSuccess
                            : aiStatus.colab?.status === 'auth-failed' ||
                                aiStatus.colab?.status === 'tunnel-expired' ||
                                aiStatus.colab?.status === 'error'
                              ? tokens.textDanger
                              : tokens.textWarning
                        }`}
                      >
                        {colabTestFeedback ?? aiStatus.colab?.lastError}
                      </div>
                    )}
                  </div>
                </details>
              </div>
            ) : (
              <div className="space-y-2">
                <div className={`text-[10px] ${tokens.textMuted}`}>
                  Connect to Local Companion (<code>127.0.0.1:{companionPort}</code>) to configure
                  the <strong>Google Colab Qwen3-VL Worker</strong> and cloud AI routing. Browser
                  inspection always works 100% offline.
                </div>
                {aiStatusError && (
                  <div
                    data-testid="wis-companion-ai-error"
                    className={`text-[9.5px] ${tokens.textWarning}`}
                  >
                    {aiStatusError}
                  </div>
                )}
                {onPairCompanionToken && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!companionPermissionGranted && onRequestCompanionPermission && (
                      <button
                        type="button"
                        data-testid="wis-ai-grant-localhost-btn"
                        onClick={() => void onRequestCompanionPermission()}
                        className={`rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
                      >
                        Allow 127.0.0.1
                      </button>
                    )}
                    <input
                      type="password"
                      data-testid="wis-ai-companion-token-input"
                      autoComplete="off"
                      placeholder={
                        companionHasToken
                          ? 'Companion token saved (paste to replace)'
                          : 'Paste Local Companion token from companion-config.json'
                      }
                      value={companionTokenDraft}
                      onChange={(e) => setCompanionTokenDraft(e.target.value)}
                      className={`min-w-[210px] flex-1 rounded border px-2 py-1 text-[10px] ${tokens.input}`}
                    />
                    <button
                      type="button"
                      data-testid="wis-ai-companion-connect-btn"
                      disabled={isPairingCompanion || !companionTokenDraft.trim()}
                      onClick={() => {
                        const trimmed = companionTokenDraft.trim();
                        if (!trimmed) return;
                        setIsPairingCompanion(true);
                        void onPairCompanionToken(trimmed)
                          .then(() => setCompanionTokenDraft(''))
                          .finally(() => setIsPairingCompanion(false));
                      }}
                      className={`rounded px-2.5 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                    >
                      {isPairingCompanion ? 'Connecting…' : 'Connect Companion'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Antigravity MCP Stdio Config */}
          <div className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Antigravity Private Stdio MCP Config</span>
              <button
                type="button"
                onClick={() => void copyMcpSnippet()}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
              >
                {copiedMcp ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedMcp ? 'Copied Config' : 'Copy JSON'}</span>
              </button>
            </div>
            <pre
              className={`overflow-x-auto rounded border p-2 font-mono text-[9.5px] ${tokens.subtleSurface}`}
            >
              {ANTIGRAVITY_MCP_SNIPPET}
            </pre>
          </div>
        </div>
      )}

      {/* STORAGE DASHBOARD & FIRST-RUN GUIDE */}
      {tab === 'storage' && (
        <div
          data-testid="wis-storage-dashboard"
          className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
              <div className="font-semibold">Captures &amp; Diffs (IndexedDB)</div>
              <div className={`mt-1 text-[10.5px] ${tokens.textSecondary}`}>
                {captureQuota
                  ? `${captureQuota.captureCount}/${captureQuota.limits.maxCaptures} captures · ${captureQuota.comparisonCount}/${captureQuota.limits.maxComparisons} comparisons · ${formatBytes(captureQuota.totalBytes) || '0 B'} / ${formatBytes(captureQuota.limits.maxTotalBytes)}`
                  : 'Open Capture or Visual Diff to inspect live storage usage.'}
              </div>
            </div>

            <div className={`rounded-lg border p-2.5 ${tokens.cardSurface}`}>
              <div className="font-semibold">Asset Collections &amp; Previews</div>
              <div className={`mt-1 text-[10.5px] ${tokens.textSecondary}`}>
                {assetCollectionsState
                  ? `${assetCollectionsState.collections.length} collections · ${assetCollectionsState.quota.savedAssetCount} saved assets (${assetCollectionsState.quota.cachedPreviewCount} cached offline) · ${formatBytes(assetCollectionsState.quota.totalBytes) || '0 B'} / ${formatBytes(assetCollectionsState.quota.maxBytes)}`
                  : 'Open Asset Library to load collection usage.'}
              </div>
              {onClearAssetCache && (
                <div className="mt-2">
                  {confirmClearCache ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearCache(false);
                          void onClearAssetCache();
                        }}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] ${tokens.btnDanger}`}
                      >
                        <Trash2 className="h-3 w-3" /> Confirm Clear Previews
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className={`rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCache(true)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                    >
                      <Trash2 className="h-3 w-3" /> Clear Offline Preview Cache
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div
            className={`space-y-1.5 rounded-lg border p-2.5 text-[10.5px] ${tokens.subtleSurface}`}
          >
            <div className="font-semibold">
              Workflow Guide: Browser -&gt; AI -&gt; Antigravity MCP
            </div>
            <ol className={`list-decimal space-y-1 pl-4 ${tokens.textSecondary}`}>
              <li>Inspect DOM, Colors, Fonts, Design System, and Animations locally in Chrome.</li>
              <li>
                Use <strong>Ctrl/Cmd+K</strong> anytime to jump across tools or trigger actions.
              </li>
              <li>
                Click <strong>Recreate Effect</strong> on an element or{' '}
                <strong>Publish to Antigravity MCP</strong>.
              </li>
              <li>
                Antigravity reads `DESIGN.md`, `motion.json`, and prompts directly via stdio MCP.
              </li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
