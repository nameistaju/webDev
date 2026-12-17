import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatAnimationCssExport,
  formatAnimationsJsonExport,
  formatAnimationsMarkdownExport,
  splitCssCommaList,
} from '../../src/modules/animation-engine/index.js';
import { createEditManager } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function createMockBridge(): ToolbarBridge {
  let settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
  let uiState = { ...DEFAULT_STUDIO_SNAPSHOT.uiState };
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
const originalStyleSheetsDesc = Object.getOwnPropertyDescriptor(document, 'styleSheets');
const originalGetAnimationsDesc = Object.getOwnPropertyDescriptor(document, 'getAnimations');

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  hostContainer?.remove();
  hostContainer = null;
  if (originalStyleSheetsDesc) {
    Object.defineProperty(document, 'styleSheets', originalStyleSheetsDesc);
  } else {
    delete (document as unknown as Record<string, unknown>)['styleSheets'];
  }
  if (originalGetAnimationsDesc) {
    Object.defineProperty(document, 'getAnimations', originalGetAnimationsDesc);
  } else {
    delete (document as unknown as Record<string, unknown>)['getAnimations'];
  }
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 9 — Animation Inspector & Motion Analysis Engine', () => {
  it('parses comma-separated CSS animation/transition lists with nested parentheses accurately', () => {
    const easings = splitCssCommaList('cubic-bezier(0.4, 0, 0.2, 1), steps(4, end), ease-in-out');
    expect(easings).toEqual(['cubic-bezier(0.4, 0, 0.2, 1)', 'steps(4, end)', 'ease-in-out']);
  });

  it('extracts CSS animations, multi-layer animations, transitions, @keyframes (including nested @media), and reduced motion', () => {
    document.head.innerHTML = `
      <title>CSS Motion Fixture</title>
      <style>
        @keyframes fadeSlide {
          from { opacity: 0; transform: translateY(12px); }
          50% { opacity: 0.6; }
          to { opacity: 1; transform: translateY(0px); }
        }
        @keyframes pulseLoop {
          0% { transform: scale(1); }
          50% { transform: scale(1.08); }
          100% { transform: scale(1); }
        }
        @media (min-width: 600px) {
          @keyframes responsiveSlide {
            from { opacity: 0; }
            to { opacity: 1; }
          }
        }
        #hero-banner {
          animation-name: fadeSlide, pulseLoop;
          animation-duration: 600ms, 1.5s;
          animation-delay: 150ms, 0ms;
          animation-timing-function: cubic-bezier(0.2, 0.8, 0.2, 1), ease-in-out;
          animation-iteration-count: 1, infinite;
          animation-direction: normal, alternate;
          animation-fill-mode: both, none;
          animation-play-state: running, paused;
        }
        #cta-btn {
          transition-property: opacity, transform;
          transition-duration: 250ms, 350ms;
          transition-delay: 0ms, 50ms;
          transition-timing-function: ease, cubic-bezier(0.4, 0, 0.2, 1);
        }
        #static-box {
          transition-property: all;
          transition-duration: 0s;
        }
      </style>
    `;
    document.body.innerHTML = `
      <main>
        <div id="hero-banner" data-projection-id="42">Animated Hero</div>
        <button id="cta-btn">Transition CTA</button>
        <div id="static-box">No-op default 0s transition should not clutter results</div>
      </main>
    `;

    const service = createInspectionService(document, window);
    const result = service.scanAnimations();

    expect(result.nodesScanned).toBeGreaterThanOrEqual(4);
    expect(result.keyframeRules.map((k) => k.name)).toContain('fadeSlide');
    expect(result.keyframeRules.map((k) => k.name)).toContain('pulseLoop');
    expect(result.keyframeRules.map((k) => k.name)).toContain('responsiveSlide');
    const nestedKf = result.keyframeRules.find((k) => k.name === 'responsiveSlide');
    expect(nestedKf?.mediaQuery).toContain('min-width: 600px');

    const fadeEntry = result.entries.find(
      (e) => e.name === 'fadeSlide' && e.selector === '#hero-banner',
    );
    const pulseEntry = result.entries.find(
      (e) => e.name === 'pulseLoop' && e.selector === '#hero-banner',
    );
    expect(fadeEntry).toBeTruthy();
    expect(fadeEntry?.durationMs).toBe(600);
    expect(fadeEntry?.delayMs).toBe(150);
    expect(fadeEntry?.hasDelay).toBe(true);
    expect(fadeEntry?.easing).toBe('cubic-bezier(0.2, 0.8, 0.2, 1)');
    expect(fadeEntry?.keyframes.length).toBe(3);
    expect(fadeEntry?.keyframes[0]?.offsetLabel).toMatch(/^0%/);

    expect(pulseEntry).toBeTruthy();
    expect(pulseEntry?.isInfinite).toBe(true);
    expect(pulseEntry?.isPaused).toBe(true);
    expect(pulseEntry?.cssDetails?.direction).toBe('alternate');
    expect(result.summary.multiAnimationElements).toBe(1);

    // Configured transition is kept separate & static box (all 0s) is excluded
    const ctaTransition = result.entries.find((e) => e.selector === '#cta-btn');
    expect(ctaTransition?.kind).toBe('css-transition');
    expect(ctaTransition?.playState).toBe('configured');
    expect(ctaTransition?.isActive).toBe(false);
    expect(result.entries.find((e) => e.selector === '#static-box')).toBeUndefined();

    // Framework cue explicitly inferred only
    expect(result.frameworkCues.some((c) => c.framework === 'framer-motion' && !c.confirmed)).toBe(
      true,
    );

    // Missing prefers-reduced-motion flags confirmed-missing on infinite/running motion
    expect(result.reducedMotion.hasReducedMotionQueries).toBe(false);
    expect(
      result.reducedMotion.problematicMotion.some((m) => m.severity === 'confirmed-missing'),
    ).toBe(true);

    service.destroy();
  });

  it('handles WAAPI animations, active CSSTransition runtime controls, detached elements, reduced-motion coverage, and CORS stylesheets', () => {
    document.head.innerHTML = `
      <title>WAAPI + CORS Fixture</title>
      <style>
        @media (prefers-reduced-motion: reduce) {
          #reduced-box {
            animation: none !important;
            transition-duration: 0.01ms !important;
          }
        }
      </style>
    `;
    document.body.innerHTML = `
      <main>
        <div id="reduced-box">Hero Box</div>
        <button id="hover-btn">Hover Transition</button>
      </main>
    `;

    const box = document.getElementById('reduced-box')!;
    const btn = document.getElementById('hover-btn')!;

    // Simulate cross-origin stylesheet throwing SecurityError on cssRules access
    Object.defineProperty(document, 'styleSheets', {
      configurable: true,
      get: () => [
        {
          href: 'https://cdn.example.com/third-party.css',
          get cssRules() {
            throw new DOMException('Blocked by CORS', 'SecurityError');
          },
        },
        {
          href: null,
          cssRules: [
            {
              type: 4,
              conditionText: '(prefers-reduced-motion: reduce)',
              cssRules: [
                {
                  type: 1,
                  selectorText: '#reduced-box',
                  style: {
                    length: 2,
                    item: (idx: number) => (idx === 0 ? 'animation' : 'transition-duration'),
                    getPropertyValue: (p: string) => (p === 'animation' ? 'none' : '0.01ms'),
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    let waapiPlayState = 'running';
    let waapiRate = 1;
    let waapiCurrentTime = 120;
    const mockWaapiAnim = {
      id: 'waapi-card-enter',
      get playState() {
        return waapiPlayState;
      },
      get currentTime() {
        return waapiCurrentTime;
      },
      set currentTime(val: number) {
        waapiCurrentTime = val;
      },
      get startTime() {
        return 0;
      },
      get playbackRate() {
        return waapiRate;
      },
      set playbackRate(v: number) {
        waapiRate = v;
      },
      effect: {
        target: box,
        getComputedTiming: () => ({
          delay: 0,
          endDelay: 0,
          duration: 800,
          iterations: 1,
          easing: 'ease-out',
          direction: 'normal',
          fill: 'forwards',
        }),
        getKeyframes: () => [
          { offset: 0, computedOffset: 0, opacity: '0', transform: 'translateX(-20px)' },
          { offset: 1, computedOffset: 1, opacity: '1', transform: 'translateX(0px)' },
        ],
      },
      play: vi.fn(() => {
        waapiPlayState = 'running';
      }),
      pause: vi.fn(() => {
        waapiPlayState = 'paused';
      }),
      reverse: vi.fn(() => {
        waapiRate = -waapiRate;
      }),
      cancel: vi.fn(() => {
        waapiPlayState = 'idle';
      }),
    };

    const mockRuntimeTransition = {
      id: '',
      transitionProperty: 'background-color',
      playState: 'running',
      currentTime: 80,
      startTime: 0,
      playbackRate: 1,
      effect: {
        target: btn,
        getComputedTiming: () => ({
          delay: 0,
          duration: 240,
          iterations: 1,
          easing: 'ease',
        }),
        getKeyframes: () => [
          { offset: 0, computedOffset: 0, backgroundColor: 'rgb(0, 0, 0)' },
          { offset: 1, computedOffset: 1, backgroundColor: 'rgb(124, 58, 237)' },
        ],
      },
      play: vi.fn(),
      pause: vi.fn(),
      reverse: vi.fn(),
      cancel: vi.fn(),
    };

    const mockDetachedCssAnim = {
      id: '',
      animationName: 'missingCrossOriginAnim',
      playState: 'running',
      currentTime: 50,
      startTime: 0,
      playbackRate: 1,
      effect: {
        target: null,
        getComputedTiming: () => ({
          delay: 0,
          duration: 500,
          iterations: Infinity,
          easing: 'linear',
        }),
      },
      play: vi.fn(),
      pause: vi.fn(),
      reverse: vi.fn(),
      cancel: vi.fn(),
    };

    Object.defineProperty(document, 'getAnimations', {
      configurable: true,
      value: () => [mockWaapiAnim, mockRuntimeTransition, mockDetachedCssAnim],
    });

    const service = createInspectionService(document, window);
    const result = service.scanAnimations();

    expect(result.inaccessibleStylesheets).toContain('https://cdn.example.com/third-party.css');
    expect(result.reducedMotion.hasReducedMotionQueries).toBe(true);
    expect(result.reducedMotion.animationOverrideCount).toBe(1);
    expect(result.reducedMotion.transitionOverrideCount).toBe(1);

    const waapiEntry = result.entries.find((e) => e.kind === 'web-animation');
    expect(waapiEntry).toBeTruthy();
    expect(waapiEntry?.keyframes.length).toBe(2);
    expect(waapiEntry?.keyframes[0]?.properties[0]).toMatchObject({
      property: 'opacity',
      value: '0',
    });

    const activeTrans = result.entries.find((e) => e.sourceType === 'css-transition-runtime');
    expect(activeTrans?.isActive).toBe(true);
    expect(activeTrans?.transitionDetails?.property).toBe('background-color');

    const missingKfEntry = result.entries.find((e) => e.name === 'missingCrossOriginAnim');
    expect(missingKfEntry?.keyframeSource).toBe('inaccessible');
    expect(missingKfEntry?.keyframeLimitation).toContain('cross-origin stylesheet');
    expect(missingKfEntry?.selector).toBe('(document / detached target)');

    // Playback control checks
    const pauseOut = service.controlAnimation(waapiEntry!.id, 'pause');
    expect(pauseOut.ok).toBe(true);
    expect(pauseOut.playState).toBe('paused');

    const revOut = service.controlAnimation(waapiEntry!.id, 'reverse');
    expect(revOut.ok).toBe(true);
    expect(revOut.playbackRate).toBe(-1);

    const rateOut = service.controlAnimation(waapiEntry!.id, 'set-rate', 2);
    expect(rateOut.ok).toBe(true);
    expect(rateOut.playbackRate).toBe(2);

    const restartOut = service.controlAnimation(waapiEntry!.id, 'restart');
    expect(restartOut.ok).toBe(true);
    expect(restartOut.currentTimeMs).toBe(0);
    expect(restartOut.playState).toBe('running');

    const cancelOut = service.controlAnimation(waapiEntry!.id, 'cancel');
    expect(cancelOut.ok).toBe(true);
    expect(cancelOut.playState).toBe('idle');

    // Timeline sampling returns updated state cleanly
    const samples = service.sampleAnimationTimelines([waapiEntry!.id]);
    expect(samples[0]?.playState).toBe('idle');

    // Export validity & non-fabrication checks
    const cssOut = formatAnimationCssExport(missingKfEntry!, result.keyframeRules);
    expect(cssOut).toContain('could not be serialized');
    const jsonParsed = JSON.parse(formatAnimationsJsonExport(result, waapiEntry)) as {
      summary: { totalDetected: number };
      inaccessibleStylesheets: string[];
    };
    expect(jsonParsed.summary.totalDetected).toBe(3);
    expect(jsonParsed.inaccessibleStylesheets).toContain('https://cdn.example.com/third-party.css');
    const mdOut = formatAnimationsMarkdownExport(result, waapiEntry);
    expect(mdOut).toContain('# Animation & Motion Analysis Report');
    expect(mdOut).toContain('Cross-origin / inaccessible stylesheet');

    // Removing element from DOM marks handle detached cleanly
    box.remove();
    const detachedOut = service.controlAnimation(waapiEntry!.id, 'pause');
    expect(detachedOut.ok).toBe(false);
    expect(detachedOut.error).toContain('detached');

    service.destroy();
  });

  it('mounts AnimationPanel in ToolbarApp, filters, controls timeline, inspects/visual-edits, and clears session on tool switch', async () => {
    document.head.innerHTML = `
      <title>Toolbar Anim Test</title>
      <style>
        @keyframes spinLogo { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        #spin-badge {
          animation-name: spinLogo;
          animation-duration: 2s;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
      </style>
    `;
    document.body.innerHTML = `<main><div id="spin-badge">Badge</div></main>`;

    hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const service = createInspectionService(document, window);
    const clearSpy = vi.spyOn(service, 'clearAnimationSession');
    const hoverSpy = vi.spyOn(service, 'hoverNode');
    const exportSpy = vi.spyOn(service, 'exportAnimationsJson').mockReturnValue(true);
    const editManager = createEditManager(service.getRegistry(), () => {});
    const bridge = createMockBridge();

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
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-more-toggle"]')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-animations"]')?.click();
      await Promise.resolve();
    });

    expect(hostContainer.querySelector('[data-testid="wis-anim-panel"]')).toBeTruthy();

    const hostBefore = document.querySelector('main')?.outerHTML;
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-scan"]')?.click();
    });

    expect(hostContainer.querySelector('[data-testid="wis-anim-total-count"]')?.textContent).toBe(
      '1',
    );

    // Switch to Animations list tab and click infinite filter
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-tab-animations"]')?.click();
    });
    act(() => {
      hostContainer!
        .querySelector<HTMLElement>('[data-testid="wis-anim-filter-infinite"]')
        ?.click();
    });

    const row = hostContainer.querySelector<HTMLElement>('[data-testid^="wis-anim-row-"]');
    expect(row).toBeTruthy();
    act(() => {
      row?.click();
    });

    // Element Details & Keyframes + Visual Editor handoff
    expect(hostContainer.querySelector('[data-testid="wis-anim-details-card"]')).toBeTruthy();
    expect(
      hostContainer.querySelector('[data-testid="wis-anim-keyframes-inspector"]')?.textContent,
    ).toContain('0%');

    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-highlight-el"]')?.click();
    });
    expect(hoverSpy).toHaveBeenCalled();

    // Export tab
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-tab-export"]')?.click();
    });
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-export-json"]')?.click();
    });
    expect(exportSpy).toHaveBeenCalledTimes(1);

    // Open in Visual Editor switches cleanly to Inspect -> edit tab & clears animation session
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-tab-details"]')?.click();
    });
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-anim-visual-edit-el"]')?.click();
    });
    expect(hostContainer.querySelector('[data-testid="wis-panel-inspect"]')).toBeTruthy();
    expect(clearSpy).toHaveBeenCalled();
    expect(document.querySelector('main')?.outerHTML).toBe(hostBefore);

    editManager.destroy();
    service.destroy();
  });
});
