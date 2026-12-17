import type { ResponsivePreset, StudioSettings, ToolbarUiState } from '@wis/shared-types';
import {
  DEFAULT_RESPONSIVE_PRESETS,
  DEFAULT_STUDIO_SNAPSHOT,
  validateAndNormalizeTargetUrl,
} from '@wis/shared-utils';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditManager } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import {
  compareResponsiveAudits,
  runResponsiveLayoutAudit,
} from '../../src/modules/responsive-engine/index.js';
import { tokenizeCodeLine } from '../../src/modules/toolbar/components/CodeHighlightView.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function createMockBridge(): ToolbarBridge {
  let settings: StudioSettings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
  let uiState: ToolbarUiState = { ...DEFAULT_STUDIO_SNAPSHOT.uiState };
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

let hostContainer: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  hostContainer?.remove();
  hostContainer = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function mockRect(el: HTMLElement, left: number, top: number, width: number, height: number) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  });
}

describe('Phase 7.2 — Presets, URL Normalization, Syntax Highlighter, & Audit Engine', () => {
  it('includes all required Mobile, Tablet (incl. 1024x768), Laptop (1280x800 & 1366x768), and Desktop presets', () => {
    const dimensions = DEFAULT_RESPONSIVE_PRESETS.map((p) => `${p.width}x${p.height}`);
    expect(dimensions).toEqual(
      expect.arrayContaining([
        '320x568',
        '375x812',
        '390x844',
        '430x932',
        '768x1024',
        '1024x768',
        '1280x800',
        '1366x768',
        '1440x900',
        '1920x1080',
      ]),
    );
  });

  it('validates and normalizes Clone Page target URLs safely', () => {
    expect(validateAndNormalizeTargetUrl('example.com')).toEqual({
      valid: true,
      normalizedUrl: 'https://example.com/',
      origin: 'https://example.com',
    });
    expect(validateAndNormalizeTargetUrl('https://site.dev/pricing#hero')).toEqual({
      valid: true,
      normalizedUrl: 'https://site.dev/pricing',
      origin: 'https://site.dev',
    });
    expect(validateAndNormalizeTargetUrl('chrome://extensions').valid).toBe(false);
    expect(validateAndNormalizeTargetUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateAndNormalizeTargetUrl('').valid).toBe(false);
  });

  it('tokenizes HTML, CSS, and TSX code lines without crashing on edge cases', () => {
    const htmlTokens = tokenizeCodeLine('<div class="hero">Hello</div>', 'html');
    expect(htmlTokens.some((t) => t.kind === 'tag' && t.text === 'div')).toBe(true);
    expect(htmlTokens.some((t) => t.kind === 'attr' && t.text === 'class')).toBe(true);
    expect(htmlTokens.some((t) => t.kind === 'string' && t.text === '"hero"')).toBe(true);

    const cssTokens = tokenizeCodeLine('  color: #7c3aed;', 'css');
    expect(cssTokens.some((t) => t.kind === 'property' && t.text === 'color')).toBe(true);
    expect(cssTokens.some((t) => t.kind === 'value' && t.text.includes('#7c3aed'))).toBe(true);

    const tsxTokens = tokenizeCodeLine("export const App = () => 'ok';", 'tsx');
    expect(tsxTokens.some((t) => t.kind === 'keyword' && t.text === 'export')).toBe(true);
    expect(tsxTokens.some((t) => t.kind === 'string' && t.text === "'ok'")).toBe(true);
  });

  it('detects expanded responsive layout issues (oversized image, fixed width, text overflow, flex, grid, sticky) with certainty and suggested fixes', () => {
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });

    document.body.innerHTML = `
      <header id="sticky-hdr" style="position: fixed; width: 390px; height: 260px;">Header</header>
      <div id="fixed-box" style="width: 640px; min-width: 640px; height: 60px;">Wide Card</div>
      <img id="hero-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />
      <p id="nowrap-p" style="white-space: nowrap;">Unbroken long label</p>
      <div id="flex-row" style="display: flex; flex-wrap: nowrap;">Flex</div>
      <div id="grid-wrap" style="display: grid;">Grid</div>
    `;

    const sticky = document.getElementById('sticky-hdr')!;
    const fixedBox = document.getElementById('fixed-box')!;
    const heroImg = document.getElementById('hero-img')!;
    const nowrapP = document.getElementById('nowrap-p')!;
    const flexRow = document.getElementById('flex-row')!;
    const gridWrap = document.getElementById('grid-wrap')!;

    mockRect(sticky, 0, 0, 390, 260);
    mockRect(fixedBox, 0, 260, 640, 60);
    mockRect(heroImg, 0, 320, 520, 120);
    mockRect(nowrapP, 0, 440, 300, 24);
    mockRect(flexRow, 0, 470, 350, 40);
    mockRect(gridWrap, 0, 520, 350, 80);

    Object.defineProperty(nowrapP, 'clientWidth', { value: 300, configurable: true });
    Object.defineProperty(nowrapP, 'scrollWidth', { value: 460, configurable: true });
    Object.defineProperty(flexRow, 'clientWidth', { value: 350, configurable: true });
    Object.defineProperty(flexRow, 'scrollWidth', { value: 520, configurable: true });
    Object.defineProperty(gridWrap, 'clientWidth', { value: 350, configurable: true });
    Object.defineProperty(gridWrap, 'scrollWidth', { value: 540, configurable: true });

    const mobilePreset: ResponsivePreset = DEFAULT_RESPONSIVE_PRESETS[2]!;
    const mobileAudit = runResponsiveLayoutAudit(document, window, mobilePreset, 'real-tab');
    const kinds = new Set(mobileAudit.issues.map((i) => i.kind));

    expect(kinds.has('horizontal-overflow')).toBe(true);
    expect(kinds.has('fixed-width-layout')).toBe(true);
    expect(kinds.has('oversized-image')).toBe(true);
    expect(kinds.has('text-overflow')).toBe(true);
    expect(kinds.has('flex-wrap-issue')).toBe(true);
    expect(kinds.has('grid-overflow')).toBe(true);
    expect(kinds.has('fixed-sticky-overlap')).toBe(true);
    expect(mobileAudit.issues.every((i) => Boolean(i.certainty) && Boolean(i.suggestedFix))).toBe(
      true,
    );

    // Compare against wide desktop preset to test two-size delta
    Object.defineProperty(window, 'innerWidth', { value: 1440, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    Object.defineProperty(nowrapP, 'scrollWidth', { value: 300, configurable: true });
    Object.defineProperty(flexRow, 'scrollWidth', { value: 350, configurable: true });
    Object.defineProperty(gridWrap, 'scrollWidth', { value: 350, configurable: true });
    mockRect(fixedBox, 0, 260, 640, 60);
    mockRect(heroImg, 0, 320, 520, 120);
    mockRect(sticky, 0, 0, 1440, 80);

    const desktopPreset = DEFAULT_RESPONSIVE_PRESETS.find((p) => p.id === 'desktop-1440')!;
    const desktopAudit = runResponsiveLayoutAudit(document, window, desktopPreset, 'real-tab');
    const diff = compareResponsiveAudits(mobileAudit, desktopAudit);
    expect(diff.widthDelta).toBe(1440 - 390);
    expect(diff.resolvedIssues.length).toBeGreaterThan(0);
  });

  it('supports multi-device studio controls, undo/redo, HTML preview, and HTML download in UI', async () => {
    hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const service = createInspectionService(document, window);
    const downloadHtmlSpy = vi.spyOn(service, 'downloadCloneHtmlFile').mockReturnValue(true);
    const editManager = createEditManager(service.getRegistry(), () => {});

    root = createRoot(hostContainer);
    act(() => {
      root?.render(
        <ToolbarApp
          initialSnapshot={DEFAULT_STUDIO_SNAPSHOT}
          bridge={createMockBridge()}
          inspection={service}
          editManager={editManager}
          onRequestClose={() => {}}
        />,
      );
    });

    // Open Responsive Studio -> verify default 3 simultaneous device cards, add 4th, undo/redo
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-responsive"]')?.click();
      await Promise.resolve();
    });

    expect(hostContainer.querySelectorAll('[data-testid^="wis-resp-device-card-"]').length).toBe(3);

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-add-device-btn"]')?.click();
    });
    act(() => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-resp-add-card-laptop-1280"]')
        ?.click();
    });
    expect(hostContainer.querySelectorAll('[data-testid^="wis-resp-device-card-"]').length).toBe(4);

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-undo"]')?.click();
    });
    expect(hostContainer.querySelectorAll('[data-testid^="wis-resp-device-card-"]').length).toBe(3);

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-redo"]')?.click();
    });
    expect(hostContainer.querySelectorAll('[data-testid^="wis-resp-device-card-"]').length).toBe(4);

    // Switch to Clone Page -> verify HTML + CSS split panels and Download .html
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-clone-page"]')?.click();
      await Promise.resolve();
    });
    act(() => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-clone-start-standalone"]')
        ?.click();
    });

    expect(hostContainer.querySelector('[data-testid="wis-clone-html-panel"]')).toBeTruthy();
    expect(hostContainer.querySelector('[data-testid="wis-clone-css-panel"]')).toBeTruthy();
    expect(hostContainer.querySelector('[data-testid="wis-clone-preview-iframe"]')).toBeTruthy();

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-clone-download-html"]')?.click();
    });
    expect(downloadHtmlSpy).toHaveBeenCalledTimes(1);

    editManager.destroy();
    service.destroy();
  });

  it('handles Chrome window bounds rejection gracefully across Resize, Restore, and Screenshot without uncaught promise errors', async () => {
    hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const service = createInspectionService(document, window);
    const editManager = createEditManager(service.getRegistry(), () => {});

    const bridge: ToolbarBridge = {
      ...createMockBridge(),
      captureVisibleTab: vi.fn<NonNullable<ToolbarBridge['captureVisibleTab']>>(() =>
        Promise.resolve('data:image/png;base64,AAAA'),
      ),
      getWindowBounds: vi.fn<NonNullable<ToolbarBridge['getWindowBounds']>>(() =>
        Promise.resolve({
          windowId: 5,
          left: 0,
          top: 0,
          width: 1366,
          height: 768,
          state: 'normal',
        }),
      ),
      setWindowBounds: vi.fn<NonNullable<ToolbarBridge['setWindowBounds']>>(() =>
        Promise.reject(
          new Error(
            'WINDOW_BOUNDS_ERROR: Invalid value for bounds. Bounds must be at least 50% within visible screen space.',
          ),
        ),
      ),
    };

    root = createRoot(hostContainer);
    act(() => {
      root?.render(
        <ToolbarApp
          initialSnapshot={DEFAULT_STUDIO_SNAPSHOT}
          bridge={bridge}
          inspection={service}
          editManager={editManager}
          onRequestClose={() => {}}
        />,
      );
    });

    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-responsive"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-mode-real"]')?.click();
    });

    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-apply-window"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(
      hostContainer.querySelector('[data-testid="wis-responsive-panel"]')?.textContent,
    ).toContain('50% within visible screen space');

    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-restore-window"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-resp-screenshot"]')?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    editManager.destroy();
    service.destroy();
  });
});
