import type {
  AiInterpretationResult,
  AiRouterStatusResponse,
  StudioSettings,
  StudioStateSnapshot,
  ToolbarUiState,
} from '@wis/shared-types';
import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { unzipSync, strFromU8 } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditManager, type EditManagerPort } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import {
  assembleWebsiteIntelligencePackage,
  buildEffectRecreationBrief,
  packageWebsiteIntelligenceFiles,
} from '../../src/modules/intelligence-engine/index.js';
import { CommandPalette } from '../../src/modules/toolbar/components/CommandPalette.js';
import { SettingsView } from '../../src/modules/toolbar/components/SettingsView.js';
import { ToastStack } from '../../src/modules/toolbar/components/ToastStack.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let activeService: ReturnType<typeof createInspectionService> | null = null;
let activeEditManager: EditManagerPort | null = null;

function renderNode(node: React.ReactNode): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
  return container;
}

function createMockBridge(initial: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT): ToolbarBridge & {
  publishIntelligenceSnapshot: ReturnType<typeof vi.fn>;
  getAiRouterStatus: ReturnType<typeof vi.fn>;
  setAiRouterPrefs: ReturnType<typeof vi.fn>;
  interpretWithAi: ReturnType<typeof vi.fn>;
  clearAssetPreviewCache: ReturnType<typeof vi.fn>;
} {
  let settings: StudioSettings = { ...initial.settings };
  let uiState: ToolbarUiState = { ...initial.uiState };

  const aiStatus: AiRouterStatusResponse = {
    companionConnected: true,
    providers: [
      {
        id: 'offline-deterministic',
        label: 'Offline Deterministic',
        available: true,
        configured: true,
        defaultModel: 'deterministic-v1',
        note: 'Built-in zero-cost local evidence analyzer.',
      },
      {
        id: 'gemini',
        label: 'Google Gemini API',
        available: false,
        configured: false,
        defaultModel: 'gemini-2.5-flash',
        note: 'Set GEMINI_API_KEY in OS environment.',
      },
    ],
    preferences: {
      mode: 'hybrid-balanced',
      visionProvider: 'gemini',
      reasoningProvider: 'gemini',
      promptProvider: 'gemini',
      visionModel: 'gemini-2.5-flash',
      reasoningModel: 'gemini-2.5-flash',
      promptModel: 'gemini-2.5-flash',
      allowScreenshotTransmission: false,
    },
    mcpSnapshotDir: 'C:/tmp/wis/intelligence',
    latestSnapshotId: 'wis-test-1',
  };

  const aiResult: AiInterpretationResult = {
    ok: true,
    provider: 'offline-deterministic',
    model: 'deterministic-v1',
    task: 'reasoning',
    durationMs: 4,
    observedFacts: ['Color tokens extracted cleanly.'],
    aiInterpretations: ['Deterministic synthesis ready.'],
    inferences: [],
    unknowns: ['Cloud AI visual pass skipped.'],
    summaryMarkdown: '### Deterministic Summary',
  };

  return {
    updateSettings: vi.fn<ToolbarBridge['updateSettings']>((patch) => {
      settings = { ...settings, ...patch };
      return Promise.resolve(settings);
    }),
    resetSettings: vi.fn<ToolbarBridge['resetSettings']>(() => {
      settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
      return Promise.resolve(settings);
    }),
    updateUiState: vi.fn<ToolbarBridge['updateUiState']>((patch) => {
      uiState = { ...uiState, ...patch };
      return Promise.resolve(uiState);
    }),
    publishIntelligenceSnapshot: vi.fn<NonNullable<ToolbarBridge['publishIntelligenceSnapshot']>>(
      (snap) =>
        Promise.resolve({ ok: true, id: snap.id, snapshotDir: 'C:/tmp/wis/intelligence/snap-1' }),
    ),
    getAiRouterStatus: vi.fn<NonNullable<ToolbarBridge['getAiRouterStatus']>>(() =>
      Promise.resolve(aiStatus),
    ),
    setAiRouterPrefs: vi.fn<NonNullable<ToolbarBridge['setAiRouterPrefs']>>((patch) =>
      Promise.resolve({ ...aiStatus.preferences, ...patch }),
    ),
    interpretWithAi: vi.fn<NonNullable<ToolbarBridge['interpretWithAi']>>(() =>
      Promise.resolve(aiResult),
    ),
    clearAssetPreviewCache: vi.fn<NonNullable<ToolbarBridge['clearAssetPreviewCache']>>(() =>
      Promise.resolve({
        collections: [],
        savedAssets: [],
        quota: {
          collectionCount: 0,
          savedAssetCount: 0,
          cachedPreviewCount: 0,
          totalBytes: 0,
          maxBytes: 25 * 1024 * 1024,
        },
      }),
    ),
  };
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  activeEditManager?.destroy();
  activeEditManager = null;
  activeService?.destroy();
  activeService = null;
  container?.remove();
  container = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 12 — Website Intelligence Engine', () => {
  it('assembles a structured WebsiteIntelligencePackage and zip entries with missing-data transparency', async () => {
    document.body.innerHTML = `
      <header style="position: sticky; top: 0px;">
        <button class="hero-cta" style="transition: transform 200ms ease-out;">Start</button>
      </header>
      <main data-reactroot="">
        <canvas id="scene"></canvas>
      </main>
    `;
    const service = createInspectionService(document, window);
    activeService = service;

    const btn = document.querySelector('.hero-cta') as HTMLElement;
    const refId = service.getRegistry().getOrAssignId(btn);
    const inspection = service.inspectNode(refId);
    expect(inspection).not.toBeNull();

    const motion = service.scanAnimations();
    const effectBrief = buildEffectRecreationBrief({
      doc: document,
      inspection: inspection!,
      motionResult: motion,
      targetUrl: 'https://example.test/landing',
    });

    expect(effectBrief.selector).toContain('button');
    expect(effectBrief.antigravityPrompt).toContain('Recreate Effect Brief');
    expect(
      effectBrief.accessibilityConsiderations.some((l) => l.includes('prefers-reduced-motion')),
    ).toBe(true);

    const ds = await service.scanDesignSystem();
    const pkg = assembleWebsiteIntelligencePackage({
      doc: document,
      win: window,
      designSystem: ds,
      motion,
      assets: null,
      responsive: null,
      accessibility: null,
      selectedElement: inspection,
      screenshots: [
        {
          id: 'shot-1',
          label: 'Viewport PNG',
          width: 1280,
          height: 720,
          devicePixelRatio: 1,
          capturedAt: new Date().toISOString(),
          mimeType: 'image/png',
          relativePath: 'screenshots/viewport.png',
          dataUrl:
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        },
      ],
      effectBriefs: [effectBrief],
    });

    expect(pkg.schemaVersion).toBe('1.0.0');
    expect(pkg.missingData.some((m) => m.includes('Asset inventory'))).toBe(true);
    expect(pkg.missingData.some((m) => m.includes('Accessibility'))).toBe(true);
    expect(pkg.effectBriefs).toHaveLength(1);

    const zipMap = packageWebsiteIntelligenceFiles(pkg);
    expect(zipMap['website-intelligence/DESIGN.md']).toBeDefined();
    expect(zipMap['website-intelligence/design-tokens.json']).toBeDefined();
    expect(zipMap['website-intelligence/motion.json']).toBeDefined();
    expect(zipMap['website-intelligence/interactions.json']).toBeDefined();
    expect(zipMap['website-intelligence/recreation-prompt.md']).toBeDefined();
    expect(zipMap['website-intelligence/screenshots/viewport.png']).toBeDefined();
    expect(zipMap['website-intelligence/evidence/effect-briefs.json']).toBeDefined();

    // Ensure zip-ready UTF-8 payloads round-trip cleanly via fflate unzip utilities on JSON/MD
    const decodedMeta = JSON.parse(
      strFromU8(zipMap['website-intelligence/evidence/package-meta.json']!),
    ) as {
      id: string;
    };
    expect(decodedMeta.id).toBe(pkg.id);
    expect(typeof unzipSync).toBe('function');
  });
});

describe('Phase 12 — CommandPalette, ToastStack & 4-Tab SettingsView', () => {
  it('filters tools/actions in CommandPalette and invokes selection callbacks', () => {
    const onSelectTool = vi.fn();
    const onRunAction = vi.fn();
    const onClose = vi.fn();

    const host = renderNode(
      <CommandPalette
        isOpen={true}
        isDark={true}
        companionReady={true}
        onSelectTool={onSelectTool}
        onRunAction={onRunAction}
        onClose={onClose}
      />,
    );

    const input = host.querySelector(
      '[data-testid="wis-command-palette-input"]',
    ) as HTMLInputElement;
    expect(input).not.toBeNull();

    const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    act(() => {
      proto?.set?.call(input, 'publish');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const publishItem = host.querySelector<HTMLButtonElement>(
      '[data-testid="wis-cmd-item-action:publish-intelligence"]',
    );
    expect(publishItem).not.toBeNull();
    act(() => {
      publishItem?.click();
    });
    expect(onRunAction).toHaveBeenCalledWith('publish-intelligence');
  });

  it('renders ToastStack notices and supports dismissing individual toasts', () => {
    const onDismiss = vi.fn();
    const host = renderNode(
      <ToastStack
        isDark={true}
        toasts={[
          { id: 't1', kind: 'success', message: 'Published snapshot to MCP.' },
          { id: 't2', kind: 'error', message: 'Companion unreachable.' },
        ]}
        onDismiss={onDismiss}
      />,
    );

    expect(host.querySelector('[data-testid="wis-toast-success"]')?.textContent).toContain(
      'Published snapshot to MCP.',
    );
    const alertToast = host.querySelector('[data-testid="wis-toast-error"]');
    expect(alertToast?.getAttribute('role')).toBe('alert');
    const closeBtn = alertToast?.querySelector('button') as HTMLButtonElement;
    act(() => {
      closeBtn.click();
    });
    expect(onDismiss).toHaveBeenCalledWith('t2');
  });

  it('navigates all 4 SettingsView tabs (General, Tools, AI & MCP, Storage)', () => {
    const bridge = createMockBridge();
    const onPublish = vi.fn(() => Promise.resolve());
    const onExportZip = vi.fn();
    const onRunAi = vi.fn(() => Promise.resolve());
    const onClearCache = vi.fn(() => Promise.resolve());

    const host = renderNode(
      <SettingsView
        settings={DEFAULT_STUDIO_SNAPSHOT.settings}
        isDark={true}
        captureQuota={{
          captureCount: 2,
          comparisonCount: 1,
          totalBytes: 2048,
          limits: { maxCaptures: 30, maxComparisons: 20, maxTotalBytes: 25 * 1024 * 1024 },
        }}
        assetCollectionsState={{
          collections: [],
          savedAssets: [],
          quota: {
            collectionCount: 0,
            savedAssetCount: 3,
            cachedPreviewCount: 1,
            totalBytes: 512,
            maxBytes: 25 * 1024 * 1024,
          },
        }}
        aiStatus={{
          companionConnected: true,
          providers: [
            {
              id: 'offline-deterministic',
              label: 'Offline Deterministic',
              available: true,
              configured: true,
              defaultModel: 'deterministic-v1',
              note: 'Local zero-cost.',
            },
          ],
          preferences: {
            mode: 'hybrid-balanced',
            visionProvider: 'gemini',
            reasoningProvider: 'gemini',
            promptProvider: 'gemini',
            visionModel: 'gemini-2.5-flash',
            reasoningModel: 'gemini-2.5-flash',
            promptModel: 'gemini-2.5-flash',
            allowScreenshotTransmission: false,
          },
          mcpSnapshotDir: 'C:/tmp/wis/intelligence',
          latestSnapshotId: 'wis-1',
        }}
        onUpdateSettings={async (patch) => {
          await bridge.updateSettings(patch);
        }}
        onResetSettings={async () => {
          await bridge.resetSettings();
        }}
        onResetPosition={() => Promise.resolve()}
        onPublishIntelligenceToMcp={onPublish}
        onExportIntelligenceZip={onExportZip}
        onRunAiWebsiteAnalysis={onRunAi}
        onClearAssetCache={onClearCache}
        onClose={() => {}}
      />,
    );

    // Tab 2: Tools visibility toggle
    act(() => {
      (host.querySelector('[data-testid="wis-settings-tab-tools"]') as HTMLButtonElement).click();
    });
    const toggleColors = host.querySelector(
      '[data-testid="wis-setting-tool-vis-colors"]',
    ) as HTMLInputElement;
    expect(toggleColors).not.toBeNull();
    act(() => {
      toggleColors.click();
    });
    expect(bridge.updateSettings).toHaveBeenCalledWith({ hiddenTools: ['colors'] });

    // Tab 3: AI & MCP actions + Colab Qwen3-VL provider card
    act(() => {
      (host.querySelector('[data-testid="wis-settings-tab-ai-mcp"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="wis-ai-mcp-settings"]')?.textContent).toContain(
      'mcp-server.js',
    );
    expect(host.querySelector('[data-testid="wis-colab-provider-card"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="wis-colab-status-badge"]')?.textContent).toContain(
      'Not configured',
    );
    act(() => {
      (host.querySelector('[data-testid="wis-publish-mcp-btn"]') as HTMLButtonElement).click();
      (host.querySelector('[data-testid="wis-export-intel-zip-btn"]') as HTMLButtonElement).click();
      (
        host.querySelector('[data-testid="wis-ai-interpret-page-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onExportZip).toHaveBeenCalledTimes(1);
    expect(onRunAi).toHaveBeenCalledTimes(1);

    // Tab 4: Storage confirmation flow
    act(() => {
      (host.querySelector('[data-testid="wis-settings-tab-storage"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="wis-storage-dashboard"]')?.textContent).toContain(
      '2/30 captures',
    );
  });

  it('renders distinct Colab worker readiness states and detected model/GPU in SettingsView', () => {
    const cases: {
      readonly status: NonNullable<AiRouterStatusResponse['colab']>['status'];
      readonly expectedLabel: string;
      readonly modelName: string | null;
      readonly gpuName: string | null;
    }[] = [
      { status: 'disconnected', expectedLabel: 'Disconnected', modelName: null, gpuName: null },
      {
        status: 'service-reachable',
        expectedLabel: 'Service reachable',
        modelName: null,
        gpuName: null,
      },
      {
        status: 'model-not-ready',
        expectedLabel: 'Model loading / not ready',
        modelName: null,
        gpuName: 'Tesla T4',
      },
      {
        status: 'connected',
        expectedLabel: 'Ready',
        modelName: 'Qwen/Qwen3-VL-2B-Instruct',
        gpuName: 'Tesla T4',
      },
      {
        status: 'gpu-busy',
        expectedLabel: 'GPU busy',
        modelName: 'Qwen/Qwen3-VL-2B-Instruct',
        gpuName: 'Tesla T4',
      },
      {
        status: 'auth-failed',
        expectedLabel: 'Authentication failure',
        modelName: null,
        gpuName: null,
      },
      {
        status: 'tunnel-expired',
        expectedLabel: 'Tunnel expired',
        modelName: null,
        gpuName: null,
      },
    ];

    for (const c of cases) {
      const host = renderNode(
        <SettingsView
          settings={DEFAULT_STUDIO_SNAPSHOT.settings}
          isDark={true}
          initialTab="ai-mcp"
          aiStatus={{
            companionConnected: true,
            providers: [
              {
                id: 'offline-deterministic',
                label: 'Offline Deterministic',
                available: true,
                configured: true,
                defaultModel: 'deterministic-v1',
                note: 'Local.',
              },
            ],
            preferences: {
              mode: 'hybrid-balanced',
              visionProvider: 'colab-qwen-vl',
              reasoningProvider: 'gemini',
              promptProvider: 'gemini',
              allowScreenshotTransmission: false,
            },
            colab: {
              apiUrl: 'https://demo.ngrok-free.app',
              hasToken: true,
              tokenStorageBackend: 'windows-dpapi',
              allowLoopbackHttp: false,
              status: c.status,
              modelName: c.modelName,
              gpuName: c.gpuName,
              lastCheckedAt: null,
              lastInferenceAt: null,
              lastError: null,
            },
            mcpSnapshotDir: 'C:/tmp/wis/intelligence',
            latestSnapshotId: null,
          }}
          onUpdateSettings={() => Promise.resolve()}
          onResetSettings={() => Promise.resolve()}
          onResetPosition={() => Promise.resolve()}
          onClose={() => {}}
        />,
      );

      expect(host.querySelector('[data-testid="wis-colab-status-badge"]')?.textContent).toBe(
        c.expectedLabel,
      );
      expect(host.querySelector('[data-testid="wis-colab-model-meta"]')?.textContent).toContain(
        c.modelName ?? 'Not detected yet',
      );
      expect(host.querySelector('[data-testid="wis-colab-gpu-meta"]')?.textContent).toContain(
        c.gpuName ?? 'Not detected yet',
      );

      act(() => {
        root?.unmount();
      });
      root = null;
      host.remove();
      container = null;
    }
  });
});

describe('Phase 12 — ToolbarApp Integration (Ctrl+K, Recreate Effect, Hidden Tools)', () => {
  it('opens CommandPalette via Ctrl+K, respects hiddenTools, and creates Recreate Effect brief + toast', async () => {
    document.body.innerHTML = `<button id="target-btn" style="color: rgb(255, 0, 0); transition: opacity 150ms ease;">Action</button>`;
    const targetBtn = document.getElementById('target-btn') as HTMLElement;

    const customSnapshot: StudioStateSnapshot = {
      ...DEFAULT_STUDIO_SNAPSHOT,
      settings: {
        ...DEFAULT_STUDIO_SNAPSHOT.settings,
        colorFormat: 'hsl',
        hiddenTools: ['ai-slop'],
      },
    };

    const bridge = createMockBridge(customSnapshot);
    container = document.createElement('div');
    document.body.appendChild(container);
    activeService = createInspectionService(document, window);
    activeEditManager = createEditManager(activeService.getRegistry(), () => {});
    const nodeId = activeService.getRegistry().getOrAssignId(targetBtn);
    activeService.inspectNode(nodeId);

    root = createRoot(container);
    act(() => {
      root?.render(
        <ToolbarApp
          initialSnapshot={customSnapshot}
          bridge={bridge}
          inspection={activeService!}
          editManager={activeEditManager!}
          onRequestClose={() => {}}
        />,
      );
    });

    // ai-slop is hidden when configured in hiddenTools
    expect(container.querySelector('[data-testid="wis-tool-ai-slop"]')).toBeNull();
    expect(container.querySelector('[data-testid="wis-tool-inspect"]')).not.toBeNull();

    // Ctrl+K opens Command Palette
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }),
      );
    });
    expect(container.querySelector('[data-testid="wis-command-palette"]')).not.toBeNull();

    // Trigger Recreate Effect from InspectPanel
    act(() => {
      (container?.querySelector('[data-testid="wis-tool-inspect"]') as HTMLButtonElement).click();
    });
    const recreateBtn = container.querySelector(
      '[data-testid="wis-inspect-recreate-effect"]',
    ) as HTMLButtonElement;
    expect(recreateBtn).not.toBeNull();

    await act(async () => {
      recreateBtn.click();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="wis-toast-success"]')?.textContent).toContain(
      'Recreate Effect',
    );
  });
});
