import { describe, expect, it, vi } from 'vitest';
import { createInMemoryCaptureStore } from '../../src/background/capture-store.js';
import { handleExtensionMessage, type BackgroundAdapter } from '../../src/background/controller.js';
import {
  computeSafeCanvasDimensions,
  dataUrlToBlob,
  estimateDataUrlByteSize,
  sanitizeCaptureFilename,
} from '../../src/modules/capture-engine/image-codec.js';
import {
  computeVerticalSliceOffsets,
  detectPrimaryScrollTarget,
  findFixedAndStickyElements,
  hideFixedElements,
  restoreFixedElements,
} from '../../src/modules/capture-engine/scroll-stitcher.js';
import {
  buildStaticSimulationHtml,
  evaluateMediaQueryWidthMatch,
  extractStylesheetBreakpoints,
} from '../../src/modules/responsive-engine/index.js';
import {
  computeNormalizedDimensions,
  computePixelDiffBuffers,
} from '../../src/modules/visual-comparison-engine/index.js';
import { DEFAULT_RESPONSIVE_PRESETS, sanitizeResponsivePresets } from '@wis/shared-utils';

describe('capture-engine pure helpers', () => {
  it('computes vertical slice offsets and caps very tall pages safely', () => {
    expect(computeVerticalSliceOffsets(600, 800)).toEqual([0]);
    expect(computeVerticalSliceOffsets(1600, 800)).toEqual([0, 800]);
    expect(computeVerticalSliceOffsets(2000, 800)).toEqual([0, 800, 1200]);

    const huge = computeVerticalSliceOffsets(50000, 800);
    expect(huge.length).toBe(24);
  });

  it('computes safe downscaled canvas dimensions when limits are exceeded', () => {
    expect(computeSafeCanvasDimensions(1440, 2400)).toEqual({
      width: 1440,
      height: 2400,
      scale: 1,
      downscaled: false,
    });

    const tall = computeSafeCanvasDimensions(1440, 24000);
    expect(tall.downscaled).toBe(true);
    expect(tall.height).toBeLessThanOrEqual(16384);
  });

  it('converts data URLs, estimates byte sizes, and sanitizes filenames', () => {
    const sampleDataUrl = 'data:image/png;base64,AAAA';
    const blob = dataUrlToBlob(sampleDataUrl);
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(3);
    expect(estimateDataUrlByteSize(sampleDataUrl)).toBe(3);
    expect(sanitizeCaptureFilename('Stripe / Pricing Page!')).toBe('stripe-pricing-page');
    expect(sanitizeCaptureFilename('   ')).toBe('capture');
  });

  it('hides and cleanly restores fixed/sticky element inline styles', () => {
    document.body.innerHTML = `<header id="nav" style="position: fixed; visibility: visible; opacity: 0.9; width: 100px; height: 40px;">Nav</header>`;
    const nav = document.getElementById('nav')!;
    vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 100,
      height: 40,
      right: 100,
      bottom: 40,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const handles = findFixedAndStickyElements(document, window);
    expect(handles).toHaveLength(1);
    hideFixedElements(handles);
    expect(nav.style.visibility).toBe('hidden');
    expect(nav.style.opacity).toBe('0');

    restoreFixedElements(handles);
    expect(nav.style.visibility).toBe('visible');
    expect(nav.style.opacity).toBe('0.9');
  });

  it('detects inner scroll container when window does not scroll', () => {
    document.body.innerHTML = `<div id="app-scroll" style="overflow-y: auto;"></div>`;
    const scroller = document.getElementById('app-scroll')!;
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 780, configurable: true });
    Object.defineProperty(scroller, 'scrollHeight', { value: 2400, configurable: true });
    Object.defineProperty(scroller, 'clientWidth', { value: 1000, configurable: true });
    Object.defineProperty(scroller, 'scrollWidth', { value: 1000, configurable: true });

    const detected = detectPrimaryScrollTarget(document, window);
    expect(detected.kind).toBe('element');
    expect(detected.selector).toBe('#app-scroll');
  });
});

describe('responsive-engine analysis and simulation hygiene', () => {
  it('evaluates min-width, max-width, and rem/em @media conditions accurately', () => {
    expect(evaluateMediaQueryWidthMatch('(min-width: 768px)', 1024)).toMatchObject({
      minWidthPx: 768,
      activeAtPreset: true,
    });
    expect(evaluateMediaQueryWidthMatch('(min-width: 768px)', 390)).toMatchObject({
      minWidthPx: 768,
      activeAtPreset: false,
    });
    expect(
      evaluateMediaQueryWidthMatch('(min-width: 48rem) and (max-width: 64rem)', 900),
    ).toMatchObject({
      minWidthPx: 768,
      maxWidthPx: 1024,
      activeAtPreset: true,
    });
  });

  it('handles unreadable cross-origin stylesheets without throwing', () => {
    const fakeDoc = {
      styleSheets: [
        {
          get cssRules() {
            throw new DOMException('Blocked', 'SecurityError');
          },
        },
      ],
    } as unknown as Document;

    const result = extractStylesheetBreakpoints(fakeDoc, 390);
    expect(result.breakpoints).toEqual([]);
    expect(result.unreadableCrossOriginCount).toBe(1);
  });

  it('strips scripts, inline handlers, and studio host from simulated preview HTML', () => {
    document.body.innerHTML = `
      <main onclick="alert(1)" data-ok="true"><h1>Preview</h1></main>
      <script>window.__hacked = true;</script>
      <web-inspector-studio-host></web-inspector-studio-host>
    `;
    const html = buildStaticSimulationHtml(document);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onclick=');
    expect(html).not.toContain('web-inspector-studio-host');
    expect(html).toContain('<h1>Preview</h1>');
  });

  it('sanitizes custom responsive presets and clamps extreme dimensions', () => {
    const cleaned = sanitizeResponsivePresets([
      { id: 'bad', name: ' ', width: 500, height: 500, category: 'mobile', builtIn: false },
      { id: 'c1', name: 'Tiny', width: 50, height: 9999, category: 'desktop', builtIn: false },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toMatchObject({
      id: 'c1',
      name: 'Tiny',
      width: 240,
      height: 3840,
      category: 'mobile',
      builtIn: false,
    });
    expect(sanitizeResponsivePresets([])).toEqual(DEFAULT_RESPONSIVE_PRESETS);
  });
});

describe('visual-comparison-engine pixel diffing', () => {
  it('computes crop-common vs pad-max normalized dimensions', () => {
    expect(computeNormalizedDimensions(800, 600, 1000, 500, 'crop-common')).toEqual({
      width: 800,
      height: 500,
      matched: false,
    });
    expect(computeNormalizedDimensions(800, 600, 1000, 500, 'pad-max')).toEqual({
      width: 1000,
      height: 600,
      matched: false,
    });
  });

  it('computes exact changed pixel counts and region boxes for RGBA buffers', () => {
    // 4x2 = 8 pixels
    const base = new Uint8ClampedArray(8 * 4).fill(20);
    const cand = new Uint8ClampedArray(8 * 4).fill(20);

    // Same buffers => 0 changed pixels
    const identical = computePixelDiffBuffers(base, cand, 4, 2, 24);
    expect(identical.changedPixels).toBe(0);
    expect(identical.changedPercentage).toBe(0);
    expect(identical.diffRegions).toEqual([]);

    // Change 2 pixels noticeably (> threshold 24)
    cand[0] = 200; // pixel (0, 0)
    cand[4 * 5 + 1] = 180; // pixel (1, 1)
    const diff = computePixelDiffBuffers(base, cand, 4, 2, 24);
    expect(diff.totalPixels).toBe(8);
    expect(diff.changedPixels).toBe(2);
    expect(diff.changedPercentage).toBe(25);
    expect(diff.maxColorDelta).toBe(180);
    expect(diff.diffRegions).toHaveLength(1);
    expect(diff.diffRegions[0]).toMatchObject({
      x: 0,
      y: 0,
      width: 4,
      height: 2,
      changedPixels: 2,
    });
  });
});

describe('IndexedDB capture store & background controller routes', () => {
  it('enforces capture count and byte budgets and supports rename/delete', async () => {
    const store = createInMemoryCaptureStore({
      maxCaptures: 2,
      maxComparisons: 1,
      maxTotalBytes: 2048,
    });

    const mkRecord = (id: string, createdAt: string) => ({
      metadata: {
        id,
        label: `Cap ${id}`,
        mode: 'visible' as const,
        url: 'https://example.com',
        title: 'Example',
        width: 100,
        height: 100,
        viewportWidth: 100,
        viewportHeight: 100,
        devicePixelRatio: 1,
        byteSize: 200,
        createdAt,
        sliceCount: 1,
        downscaled: false,
        fixedElementsHidden: 0,
        scrollContainerSelector: null,
        limitations: [],
      },
      mimeType: 'image/png' as const,
      dataUrl: 'data:image/png;base64,AAAA',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
    });

    await store.saveCapture(mkRecord('1', '2026-12-07T10:00:00Z'));
    await store.saveCapture(mkRecord('2', '2026-12-07T10:01:00Z'));
    await expect(store.saveCapture(mkRecord('3', '2026-12-07T10:02:00Z'))).rejects.toThrow(
      /Capture limit reached/,
    );

    await store.renameCapture('1', 'Homepage Hero');
    const renamed = await store.getCapture('1');
    expect(renamed?.metadata.label).toBe('Homepage Hero');

    const del = await store.deleteCapture('1');
    expect(del.deleted).toBe(true);
    expect(del.quota.captureCount).toBe(1);
  });

  it('routes Phase 6 capture, storage, preset, and window bounds requests in controller', async () => {
    const mem: Record<string, unknown> = {};
    const store = createInMemoryCaptureStore();
    const adapter: BackgroundAdapter = {
      storage: {
        get: (keys) => Promise.resolve(Object.fromEntries(keys.map((k) => [k, mem[k]]))),
        set: (items) => {
          Object.assign(mem, items);
          return Promise.resolve();
        },
      },
      captureStore: store,
      queryActiveTab: () => Promise.resolve({ id: 1, url: 'https://example.com' }),
      sendTabCommand: () => Promise.resolve(undefined),
      injectContentScript: () => Promise.resolve(),
      setTabWarningBadge: () => Promise.resolve(),
      clearTabBadge: () => Promise.resolve(),
      probe3DRuntime: () => Promise.resolve(null),
      captureVisibleTab: () => Promise.resolve('data:image/png;base64,TESTPNG'),
      getWindowBounds: () =>
        Promise.resolve({ windowId: 10, width: 1280, height: 800, state: 'normal' }),
      setWindowBounds: (_tabId, width, height) =>
        Promise.resolve({ windowId: 10, width, height, state: 'normal', adjustedByBrowser: false }),
    };

    const capRes = await handleExtensionMessage(adapter, {
      type: 'CAPTURE_VISIBLE_TAB',
      requestId: 'r1',
    });
    expect(capRes).toEqual({
      ok: true,
      requestId: 'r1',
      data: { dataUrl: 'data:image/png;base64,TESTPNG' },
    });

    const winRes = await handleExtensionMessage(adapter, {
      type: 'WINDOW_BOUNDS_SET',
      requestId: 'r2',
      payload: { width: 768, height: 1024 },
    });
    expect(winRes.ok).toBe(true);

    const presetsRes = await handleExtensionMessage(adapter, {
      type: 'RESPONSIVE_PRESETS_SET',
      requestId: 'r3',
      payload: { presets: DEFAULT_RESPONSIVE_PRESETS },
    });
    expect(presetsRes.ok).toBe(true);
  });
});
