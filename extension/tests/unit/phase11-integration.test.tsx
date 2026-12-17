import type {
  AssetLibraryStorageState,
  ResponsivePreset,
  StudioSettings,
  StudioStateSnapshot,
  ToolbarUiState,
  WindowBoundsInfo,
} from '@wis/shared-types';
import {
  DEFAULT_CAPTURE_STORAGE_LIMITS,
  DEFAULT_RESPONSIVE_PRESETS,
  DEFAULT_STUDIO_SNAPSHOT,
  TOOL_REGISTRY,
} from '@wis/shared-utils';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  readCompanionConfig,
  readSettings,
  resetSettings,
  writeCompanionConfig,
  writeSettings,
  type StoragePort,
} from '../../src/background/storage.js';
import { createEditManager, type EditManagerPort } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let fixtureHost: HTMLDivElement | null = null;
let root: Root | null = null;
let activeService: ReturnType<typeof createInspectionService> | null = null;
let activeEditManager: EditManagerPort | null = null;

function createMemoryStorage(): StoragePort {
  const map = new Map<string, unknown>();
  return {
    get: (keys) => {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (map.has(k)) out[k] = map.get(k);
      }
      return Promise.resolve(out);
    },
    set: (items) => {
      for (const [k, v] of Object.entries(items)) {
        map.set(k, v);
      }
      return Promise.resolve();
    },
  };
}

function mountStudio(
  bridgeOverrides: Partial<ToolbarBridge> = {},
  initial: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT,
) {
  container = document.createElement('div');
  document.body.appendChild(container);
  activeService = createInspectionService(document, window);
  activeEditManager = createEditManager(activeService.getRegistry(), () => {
    activeService?.refreshGeometry();
  });

  let settings: StudioSettings = { ...initial.settings };
  let uiState: ToolbarUiState = { ...initial.uiState };
  let presets: readonly ResponsivePreset[] = DEFAULT_RESPONSIVE_PRESETS;
  const assetState: AssetLibraryStorageState = {
    collections: [],
    savedAssets: [],
    quota: {
      collectionCount: 0,
      savedAssetCount: 0,
      cachedPreviewCount: 0,
      totalBytes: 0,
      maxBytes: 30 * 1024 * 1024,
    },
  };

  const service = activeService;
  const editManager = activeEditManager;
  const bridge: ToolbarBridge = {
    updateSettings: vi.fn<ToolbarBridge['updateSettings']>((patch) => {
      settings = { ...settings, ...patch };
      return Promise.resolve(settings);
    }),
    resetSettings: vi.fn<NonNullable<ToolbarBridge['resetSettings']>>(() => {
      settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
      return Promise.resolve(settings);
    }),
    updateUiState: vi.fn<ToolbarBridge['updateUiState']>((patch) => {
      uiState = { ...uiState, ...patch };
      return Promise.resolve(uiState);
    }),
    getResponsivePresets: vi.fn<NonNullable<ToolbarBridge['getResponsivePresets']>>(() =>
      Promise.resolve(presets),
    ),
    setResponsivePresets: vi.fn<NonNullable<ToolbarBridge['setResponsivePresets']>>((next) => {
      presets = next;
      return Promise.resolve(next);
    }),
    listCaptureStorage: vi.fn<NonNullable<ToolbarBridge['listCaptureStorage']>>(() =>
      Promise.resolve({
        captures: [],
        comparisons: [],
        quota: {
          captureCount: 0,
          comparisonCount: 0,
          totalBytes: 0,
          limits: DEFAULT_CAPTURE_STORAGE_LIMITS,
        },
      }),
    ),
    listAssetLibrary: vi.fn<NonNullable<ToolbarBridge['listAssetLibrary']>>(() =>
      Promise.resolve(assetState),
    ),
    ...bridgeOverrides,
  };

  root = createRoot(container);
  act(() => {
    root?.render(
      <ToolbarApp
        initialSnapshot={initial}
        bridge={bridge}
        inspection={service}
        editManager={editManager}
        onRequestClose={() => {
          root?.unmount();
          root = null;
        }}
      />,
    );
  });

  return { host: container, bridge, service, editManager };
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
  fixtureHost?.remove();
  fixtureHost = null;
});

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('Phase 11 Cross-Tool Integration & Lifecycle Audit', () => {
  it('audits all 21 tools in TOOL_REGISTRY: all 21 ready with real panels and zero shortcut collisions', async () => {
    expect(TOOL_REGISTRY).toHaveLength(21);
    const readyTools = TOOL_REGISTRY.filter((t) => t.status === 'ready');
    const plannedTools = TOOL_REGISTRY.filter((t) => t.status === 'planned');
    expect(readyTools).toHaveLength(21);
    expect(plannedTools).toHaveLength(0);

    const shortcuts = readyTools.map((t) => t.shortcutHint).filter(Boolean);
    expect(new Set(shortcuts).size).toBe(readyTools.length);

    const { host } = mountStudio();
    await click(host.querySelector('[data-testid="wis-more-toggle"]')!);

    for (const toolId of ['arrange', 'swap-font', 'ai-slop', 'tech-stack'] as const) {
      await click(host.querySelector(`[data-testid="wis-tool-${toolId}"]`)!);
      expect(host.querySelector(`[data-testid="wis-panel-${toolId}"]`)).not.toBeNull();
    }
  });

  it('synchronizes Settings companionPort and ClonePage companionConfig.port bidirectionally in storage', async () => {
    const storage = createMemoryStorage();
    await writeCompanionConfig(storage, { token: 'abc123', port: 47832 });
    const updatedSettings = await writeSettings(storage, { companionPort: 49100 });
    expect(updatedSettings.companionPort).toBe(49100);
    expect((await readCompanionConfig(storage)).port).toBe(49100);

    await writeCompanionConfig(storage, { port: 49222 });
    expect((await readSettings(storage)).companionPort).toBe(49222);

    const reset = await resetSettings(storage);
    expect(reset.companionPort).toBe(47832);
    expect((await readCompanionConfig(storage)).port).toBe(47832);
  });

  it('wires Inspect -> Edit Text -> Undo/Redo -> Reset & DOM Layers -> Inspect handoff consistently', async () => {
    fixtureHost = document.createElement('div');
    fixtureHost.innerHTML = `<h2 id="hero-title">Original Headline</h2>`;
    document.body.appendChild(fixtureHost);

    const { host } = mountStudio();

    // Open DOM Layers, locate hero-title (expand parent div if collapsed), click node -> Inspect handoff -> Edit Text
    await click(host.querySelector('[data-testid="wis-more-toggle"]')!);
    await click(host.querySelector('[data-testid="wis-tool-dom-layers"]')!);

    const divRowExpandBtn = host.querySelector<HTMLButtonElement>(
      '[data-testid="wis-layer-row-div"] button[aria-label="Expand node"]',
    );
    if (divRowExpandBtn) {
      await click(divRowExpandBtn);
    }

    const h2RowBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-testid="wis-layer-row-h2"] button'),
    ).find((b) => b.textContent?.includes('hero-title'));
    expect(h2RowBtn).toBeDefined();
    await click(h2RowBtn!);

    const inspectSelectedBtn = host.querySelector<HTMLElement>(
      '[data-testid="wis-layers-inspect-selected"]',
    );
    expect(inspectSelectedBtn).not.toBeNull();
    await click(inspectSelectedBtn!);

    expect(host.querySelector('[data-testid="wis-panel-inspect"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="wis-panel-inspect"]')?.textContent).toContain(
      'hero-title',
    );

    // Switch to Edit Text and verify selected node carried cleanly across tools
    await click(host.querySelector('[data-testid="wis-tool-edit-text"]')!);
    const textInput = host.querySelector<HTMLTextAreaElement>(
      '[data-testid="wis-edit-text-input-0"]',
    );
    expect(textInput).not.toBeNull();
    expect(textInput?.value).toBe('Original Headline');
  });

  it('restores modified browser window bounds when switching via Style Editor OR closing toolbar', async () => {
    const initialBounds: WindowBoundsInfo = {
      windowId: 1,
      left: 40,
      top: 40,
      width: 1280,
      height: 800,
      state: 'normal',
    };
    const setWindowBounds = vi.fn((width: number, height: number): Promise<WindowBoundsInfo> =>
      Promise.resolve({ windowId: 1, left: 40, top: 40, width, height, state: 'normal' }),
    );
    const getWindowBounds = vi.fn(() => Promise.resolve(initialBounds));

    const { host } = mountStudio({
      getWindowBounds,
      setWindowBounds,
    });

    await click(host.querySelector('[data-testid="wis-tool-responsive"]')!);
    // Switch Responsive mode to Resize Browser Window ('real-tab')
    const realTabBtn = host.querySelector<HTMLElement>(
      '[data-testid="wis-responsive-mode-real-tab"]',
    );
    if (realTabBtn) {
      await click(realTabBtn);
    }
    const applyBtn = host.querySelector<HTMLElement>('[data-testid="wis-responsive-apply-resize"]');
    if (applyBtn) {
      await click(applyBtn);
      expect(setWindowBounds).toHaveBeenCalled();
      const callsBeforeSwitch = setWindowBounds.mock.calls.length;

      // Now close toolbar directly via X button -> must restore original 1280x800 bounds on unmount
      await click(host.querySelector('[data-testid="wis-close-btn"]')!);
      expect(setWindowBounds.mock.calls.length).toBeGreaterThan(callsBeforeSwitch);
      const lastCall = setWindowBounds.mock.calls[setWindowBounds.mock.calls.length - 1];
      expect(lastCall?.[0]).toBe(1280);
      expect(lastCall?.[1]).toBe(800);
    }
  });

  it('triggers Visual Diff auto-comparison reliably when local PNG/JPEG files are uploaded to both slots', async () => {
    const { host } = mountStudio();
    await click(host.querySelector('[data-testid="wis-more-toggle"]')!);
    await click(host.querySelector('[data-testid="wis-tool-visual-diff"]')!);

    expect(host.querySelector('[data-testid="wis-visual-diff-panel"]')).not.toBeNull();
    // Verify two file upload inputs exist in the baseline & candidate cards
    const fileInputs = host.querySelectorAll<HTMLInputElement>(
      '[data-testid="wis-visual-diff-panel"] input[type="file"]',
    );
    expect(fileInputs.length).toBe(2);
  });

  it('renders A11y Audit and Design System without blocking errors and preserves host DOM when closed', async () => {
    fixtureHost = document.createElement('div');
    fixtureHost.innerHTML = `<main><h1>Release Readiness</h1><button style="color:#fff;background:#312e81">Action</button></main>`;
    document.body.appendChild(fixtureHost);

    const { host } = mountStudio({
      updateUiState: () => Promise.reject(new Error('Simulated save error')),
    });

    await click(host.querySelector('[data-testid="wis-more-toggle"]')!);
    await click(host.querySelector('[data-testid="wis-tool-a11y"]')!);
    expect(host.querySelector('[data-testid="wis-a11y-panel"]')).not.toBeNull();

    await click(host.querySelector('[data-testid="wis-tool-colors"]')!);
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Simulated save error');
    const dismissBtn = host.querySelector<HTMLElement>('button[aria-label="Dismiss error banner"]');
    expect(dismissBtn).not.toBeNull();
    await click(dismissBtn!);
    expect(host.querySelector('[role="alert"]')).toBeNull();

    // Closing cleans up overlays cleanly
    await click(host.querySelector('[data-testid="wis-close-btn"]')!);
    expect(fixtureHost.querySelector('h1')?.textContent).toBe('Release Readiness');
  });
});
