import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from '@wis/shared-types';
import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditManager, type EditManagerPort } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function createMockBridge(initial: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT): ToolbarBridge {
  let settings: StudioSettings = { ...initial.settings };
  let uiState: ToolbarUiState = { ...initial.uiState };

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
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let activeService: ReturnType<typeof createInspectionService> | null = null;
let activeEditManager: EditManagerPort | null = null;

function mountToolbar(
  bridge: ToolbarBridge,
  onClose: () => void = () => {},
  snapshot: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT,
) {
  container = document.createElement('div');
  document.body.appendChild(container);
  activeService = createInspectionService(document, window);
  activeEditManager = createEditManager(activeService.getRegistry(), () => {
    activeService?.refreshGeometry();
  });
  root = createRoot(container);
  act(() => {
    root?.render(
      <ToolbarApp
        initialSnapshot={snapshot}
        bridge={bridge}
        inspection={activeService!}
        editManager={activeEditManager!}
        onRequestClose={onClose}
      />,
    );
  });
  return container;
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
});

function byTestId(host: HTMLElement, id: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) {
    throw new Error(`Missing element with data-testid="${id}"`);
  }
  return el;
}

async function clickAndFlush(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
    await Promise.resolve();
  });
}

describe('ToolbarApp', () => {
  it('renders 14 main tools and reveals 7 additional tools when expanded', async () => {
    const host = mountToolbar(createMockBridge());

    const mainContainer = byTestId(host, 'wis-main-tools');
    expect(mainContainer.querySelectorAll('button')).toHaveLength(14);
    expect(host.querySelector('[data-testid="wis-more-tools"]')).toBeNull();

    await clickAndFlush(byTestId(host, 'wis-more-toggle'));

    const moreContainer = byTestId(host, 'wis-more-tools');
    expect(moreContainer.querySelectorAll('button')).toHaveLength(7);
  });

  it('opens active panels for Arrange and core Phase 2 tools', async () => {
    const host = mountToolbar(createMockBridge());

    await clickAndFlush(byTestId(host, 'wis-tool-arrange'));
    expect(byTestId(host, 'wis-panel-arrange')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-tool-inspect'));
    expect(byTestId(host, 'wis-panel-inspect')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-tool-colors'));
    expect(byTestId(host, 'wis-panel-colors')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-tool-fonts'));
    expect(byTestId(host, 'wis-panel-fonts')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-tool-measure'));
    expect(byTestId(host, 'wis-panel-measure')).toBeTruthy();
  });

  it('supports minimize/restore, theme toggle, settings panel, and close callback', async () => {
    const onClose = vi.fn();
    const host = mountToolbar(createMockBridge(), onClose);

    await clickAndFlush(byTestId(host, 'wis-theme-toggle'));
    expect(byTestId(host, 'wis-toolbar').getAttribute('data-theme')).toBe('light');

    await clickAndFlush(byTestId(host, 'wis-settings-toggle'));
    expect(byTestId(host, 'wis-settings-panel')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-minimize-btn'));
    expect(byTestId(host, 'wis-toolbar-minimized')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-restore-btn'));
    expect(byTestId(host, 'wis-toolbar')).toBeTruthy();

    byTestId(host, 'wis-close-btn').click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('honors defaultExpandedMore on initial mount and syncs live when toggled in settings', async () => {
    const initialWithDefault: StudioStateSnapshot = {
      settings: { ...DEFAULT_STUDIO_SNAPSHOT.settings, defaultExpandedMore: true },
      uiState: { ...DEFAULT_STUDIO_SNAPSHOT.uiState, moreExpanded: null },
    };
    const host = mountToolbar(createMockBridge(initialWithDefault), () => {}, initialWithDefault);

    expect(byTestId(host, 'wis-more-tools').querySelectorAll('button')).toHaveLength(7);

    await clickAndFlush(byTestId(host, 'wis-tool-inspect'));
    expect(byTestId(host, 'wis-more-tools').querySelectorAll('button')).toHaveLength(7);

    await clickAndFlush(byTestId(host, 'wis-settings-toggle'));
    await clickAndFlush(byTestId(host, 'wis-setting-default-expanded'));
    expect(host.querySelector('[data-testid="wis-more-tools"]')).toBeNull();
  });

  it('activates Edit Text panel and Visual Style Editor via header toggle with undo/redo', async () => {
    const targetHeading = document.createElement('h2');
    targetHeading.textContent = 'Phase 3 Heading';
    document.body.appendChild(targetHeading);

    const host = mountToolbar(createMockBridge());
    const nodeId = activeService!.getRegistry().getOrAssignId(targetHeading);
    act(() => {
      activeService!.inspectNode(nodeId);
    });

    await clickAndFlush(byTestId(host, 'wis-tool-edit-text'));
    expect(byTestId(host, 'wis-edit-text-panel')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-style-editor-toggle'));
    expect(byTestId(host, 'wis-visual-editor')).toBeTruthy();

    const colorInput = byTestId(host, 'wis-style-input-color') as HTMLInputElement;
    expect(colorInput).toBeTruthy();
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(colorInput, '#a855f7');
      colorInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(targetHeading.style.color).toBe('rgb(168, 85, 247)');

    await clickAndFlush(byTestId(host, 'wis-edit-undo'));
    expect(targetHeading.style.color).toBe('');

    await clickAndFlush(byTestId(host, 'wis-edit-redo'));
    expect(targetHeading.style.color).toBe('rgb(168, 85, 247)');

    await clickAndFlush(byTestId(host, 'wis-edit-reset-page'));
    expect(targetHeading.style.color).toBe('');
    targetHeading.remove();
  });

  it('activates Assets tool, scans page assets, and filters by category and search', async () => {
    const pic = document.createElement('img');
    pic.src = 'https://example.com/product-hero.webp';
    pic.alt = 'Product Hero';
    document.body.appendChild(pic);

    const host = mountToolbar(createMockBridge());
    await clickAndFlush(byTestId(host, 'wis-tool-assets'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const panel = byTestId(host, 'wis-panel-assets');
    expect(panel.textContent).toContain('product-hero.webp');

    await clickAndFlush(byTestId(host, 'wis-assets-cat-font'));
    expect(byTestId(host, 'wis-assets-empty')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-assets-cat-all'));
    expect(byTestId(host, 'wis-asset-item-0').textContent).toContain('product-hero.webp');

    // Detached workspace controls (minimize, maximize, close) and Detail Drawer + Esc hierarchy
    expect(byTestId(host, 'wis-workspace')).toBeTruthy();
    expect(byTestId(host, 'wis-toolbar').contains(byTestId(host, 'wis-workspace'))).toBe(false);

    await clickAndFlush(byTestId(host, 'wis-asset-open-detail-0'));
    expect(byTestId(host, 'wis-asset-detail-drawer')).toBeTruthy();

    // First Escape closes detail drawer without closing workspace
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[data-testid="wis-asset-detail-drawer"]')).toBeNull();
    expect(byTestId(host, 'wis-workspace')).toBeTruthy();

    // Second Escape closes active workspace without closing toolbar
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[data-testid="wis-workspace"]')).toBeNull();
    expect(byTestId(host, 'wis-toolbar')).toBeTruthy();

    // Contextual bulk bar appears when selected
    await clickAndFlush(byTestId(host, 'wis-tool-assets'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await clickAndFlush(byTestId(host, 'wis-asset-select-0'));
    expect(byTestId(host, 'wis-assets-bulk-bar').textContent).toContain('1 asset selected');
    await clickAndFlush(byTestId(host, 'wis-assets-deselect-all'));
    expect(host.querySelector('[data-testid="wis-assets-bulk-bar"]')).toBeNull();

    // Scoped shortcut switching works cleanly inside Studio
    await clickAndFlush(byTestId(host, 'wis-workspace-minimize'));
    expect(byTestId(host, 'wis-workspace').getAttribute('data-minimized')).toBe('true');
    await clickAndFlush(byTestId(host, 'wis-workspace-maximize'));
    expect(byTestId(host, 'wis-workspace').getAttribute('data-maximized')).toBe('true');

    pic.remove();
  });

  it('activates Design System and Design MD sharing one cached extraction and supports component inspection', async () => {
    document.body.innerHTML = `
      <main style="padding: 16px; background-color: #0f172a; color: #f8fafc;">
        <h1 style="font-size: 28px;">Studio Title</h1>
        <button id="ds-cta" type="button" style="background-color: #7c3aed; color: #ffffff; padding: 8px 16px; border-radius: 8px;">Get Started</button>
      </main>
    `;

    const host = mountToolbar(createMockBridge());
    const scanSpy = vi.spyOn(activeService!, 'scanDesignSystem');

    // Open More Tools -> Design System
    await clickAndFlush(byTestId(host, 'wis-more-toggle'));
    await clickAndFlush(byTestId(host, 'wis-tool-design-system'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(byTestId(host, 'wis-panel-design-system')).toBeTruthy();
    expect(byTestId(host, 'wis-ds-assessment').textContent).toBeTruthy();
    await clickAndFlush(byTestId(host, 'wis-ds-tab-colors'));
    expect(byTestId(host, 'wis-panel-design-system').textContent).toContain('#7C3AED');

    // Inspect component example -> switches to Inspect panel with node selected
    await clickAndFlush(byTestId(host, 'wis-ds-tab-components'));
    await clickAndFlush(byTestId(host, 'wis-ds-inspect-example'));
    expect(byTestId(host, 'wis-panel-inspect')).toBeTruthy();

    // Open Design MD -> reuses cached snapshot (no redundant forceRefresh scan)
    await clickAndFlush(byTestId(host, 'wis-tool-design-md'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(byTestId(host, 'wis-panel-design-md')).toBeTruthy();
    expect(byTestId(host, 'wis-md-preview').textContent).toContain('1. Project Overview');
    await clickAndFlush(byTestId(host, 'wis-md-view-raw'));
    expect(byTestId(host, 'wis-md-raw-code').textContent).toContain(
      '## 2. Extracted Color Palette',
    );

    expect(scanSpy.mock.calls.every((args) => !args[0]?.forceRefresh)).toBe(true);
    document.body.innerHTML = '';
  });

  it('activates Capture, Responsive, and Visual Diff tools with interactive panels', async () => {
    const captureDataUrl = 'data:image/png;base64,AAAA';
    const baseBridge = createMockBridge();
    const mockBridge: ToolbarBridge = {
      ...baseBridge,
      captureVisibleTab: vi.fn(() => Promise.resolve(captureDataUrl)),
      getResponsivePresets: vi.fn(() =>
        Promise.resolve([
          {
            id: 'iphone-14',
            name: 'Mobile M',
            width: 390,
            height: 844,
            category: 'mobile' as const,
            builtIn: true,
          },
          {
            id: 'desktop-1440',
            name: 'Desktop',
            width: 1440,
            height: 900,
            category: 'desktop' as const,
            builtIn: true,
          },
        ]),
      ),
      setResponsivePresets: vi.fn((presets) => Promise.resolve(presets)),
      listCaptureStorage: vi.fn(() =>
        Promise.resolve({
          captures: [],
          comparisons: [],
          quota: {
            captureCount: 0,
            comparisonCount: 0,
            totalBytes: 0,
            limits: { maxCaptures: 24, maxComparisons: 12, maxTotalBytes: 40 * 1024 * 1024 },
          },
        }),
      ),
    };

    const host = mountToolbar(mockBridge);

    // Capture tool panel renders mode, format, conditional JPEG quality, and backend controls
    await clickAndFlush(byTestId(host, 'wis-tool-capture'));
    expect(byTestId(host, 'wis-capture-panel')).toBeTruthy();
    expect(byTestId(host, 'wis-capture-mode-visible')).toBeTruthy();
    expect(byTestId(host, 'wis-capture-mode-full-page')).toBeTruthy();
    expect(byTestId(host, 'wis-capture-mode-region')).toBeTruthy();
    expect(byTestId(host, 'wis-capture-format-png')).toBeTruthy();
    expect(byTestId(host, 'wis-capture-format-jpeg')).toBeTruthy();
    expect(host.querySelector('[data-testid="wis-capture-jpeg-quality"]')).toBeNull();
    await clickAndFlush(byTestId(host, 'wis-capture-format-jpeg'));
    expect(byTestId(host, 'wis-capture-jpeg-quality')).toBeTruthy();
    await clickAndFlush(byTestId(host, 'wis-capture-format-png'));
    expect((byTestId(host, 'wis-capture-backend-companion') as HTMLButtonElement).disabled).toBe(
      true,
    );

    // Responsive tool panel renders simulated vs real mode toggle & presets
    await clickAndFlush(byTestId(host, 'wis-tool-responsive'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(byTestId(host, 'wis-responsive-panel')).toBeTruthy();
    expect(byTestId(host, 'wis-resp-mode-simulated')).toBeTruthy();
    expect(byTestId(host, 'wis-resp-mode-real')).toBeTruthy();
    expect(byTestId(host, 'wis-resp-preset-iphone-14')).toBeTruthy();

    // More tools -> Visual Diff panel renders comparison modes and dual slots
    await clickAndFlush(byTestId(host, 'wis-more-toggle'));
    await clickAndFlush(byTestId(host, 'wis-tool-visual-diff'));
    expect(byTestId(host, 'wis-visual-diff-panel')).toBeTruthy();
    expect(byTestId(host, 'wis-diff-mode-side-by-side')).toBeTruthy();
    expect(byTestId(host, 'wis-diff-mode-overlay')).toBeTruthy();
    expect(byTestId(host, 'wis-diff-mode-diff')).toBeTruthy();
    expect(byTestId(host, 'wis-diff-mode-split')).toBeTruthy();
  });

  it('activates Clone Page workspace with standalone fallback when companion is offline', async () => {
    document.body.innerHTML = `
      <main>
        <section>
          <h1>Fallback Studio Site</h1>
          <p>Cloned cleanly without running external companion.</p>
        </section>
      </main>
    `;
    const host = mountToolbar({
      ...createMockBridge(),
      getCompanionConfig: vi.fn(() =>
        Promise.resolve({ port: 47832, token: '', outputDir: '', allowPrivateNetworks: false }),
      ),
      checkCompanionHealth: vi.fn(() => Promise.reject(new Error('Offline'))),
      checkCompanionPermission: vi.fn(() => Promise.resolve({ granted: false })),
      startCloneJob: vi.fn(),
    });

    await clickAndFlush(byTestId(host, 'wis-tool-clone-page'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(byTestId(host, 'wis-clone-panel')).toBeTruthy();
    expect(byTestId(host, 'wis-clone-companion-status').textContent).toContain('Companion Offline');

    await clickAndFlush(byTestId(host, 'wis-clone-start-standalone'));
    expect(byTestId(host, 'wis-clone-results-view')).toBeTruthy();
    expect(byTestId(host, 'wis-clone-code-preview').textContent).toContain('HomePage');
    document.body.innerHTML = '';
  });
});
