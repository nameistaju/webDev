import type {
  AnimationCapabilities,
  AnimationControlResult,
  AnimationKeyframeRuleInfo,
  AnimationKeyframeStep,
  AnimationLiveTimelineSample,
  AnimationPlaybackCommand,
  AnimationPlayState,
  AnimationScanOptions,
  AnimationScanResult,
  DetectedAnimationEntry,
  KeyframePropertyValue,
  ReducedMotionAnalysis,
  ReducedMotionIssue,
} from '@wis/shared-types';
import {
  type DomNodeRegistry,
  buildCssSelector,
  isExtensionOwnElement,
  scanAccessibleDom,
} from '../dom-engine/index.js';
import { detectFrameworkMotionCues } from './framework-cues.js';
import { extractStylesheetMotionMetadata } from './keyframe-extractor.js';
import {
  formatDurationMs,
  parseCssIterationCount,
  parseCssTimeToMs,
  pickCssLayerValue,
  splitCssCommaList,
} from './time-parser.js';

interface RuntimeAnimHandle {
  readonly id: string;
  readonly animRef: WeakRef<Animation>;
  readonly elRef: WeakRef<Element> | null;
  readonly kind: DetectedAnimationEntry['kind'];
  readonly selector: string;
  readonly scopeNote: string;
}

export interface AnimationEngineController {
  scan(options?: AnimationScanOptions): AnimationScanResult;
  sampleTimelines(ids: readonly string[]): readonly AnimationLiveTimelineSample[];
  controlAnimation(
    id: string,
    command: AnimationPlaybackCommand,
    value?: number,
  ): AnimationControlResult;
  controlAllAnimations(
    command: 'pause' | 'resume' | 'set-rate',
    rate?: number,
  ): { readonly ok: boolean; readonly affectedCount: number; readonly message: string };
  clear(): void;
}

const DEFAULT_MAX_NODES = 2500;

function normalizePlayState(raw: string | null | undefined): AnimationPlayState {
  switch (raw) {
    case 'running':
    case 'paused':
    case 'idle':
    case 'finished':
      return raw;
    default:
      return 'unknown';
  }
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw * 100) / 100;
  }
  return null;
}

function getCssAnimationName(anim: Animation): string | null {
  if ('animationName' in anim) {
    const val = (anim as Animation & { animationName?: unknown }).animationName;
    if (typeof val === 'string' && val.trim()) return val;
  }
  return null;
}

function getCssTransitionProperty(anim: Animation): string | null {
  if ('transitionProperty' in anim) {
    const val = (anim as Animation & { transitionProperty?: unknown }).transitionProperty;
    if (typeof val === 'string' && val.trim()) return val;
  }
  return null;
}

function getEffectTarget(anim: Animation): Element | null {
  try {
    const effect = anim.effect;
    if (effect && 'target' in effect) {
      const target = (effect as KeyframeEffect).target;
      return target instanceof Element ? target : null;
    }
  } catch {
    return null;
  }
  return null;
}

function extractWaapiKeyframes(anim: Animation): {
  readonly steps: readonly AnimationKeyframeStep[];
  readonly accessible: boolean;
  readonly limitation?: string;
} {
  try {
    const effect = anim.effect as KeyframeEffect | null;
    if (!effect || typeof effect.getKeyframes !== 'function') {
      return {
        steps: [],
        accessible: false,
        limitation: 'Animation effect does not expose KeyframeEffect.getKeyframes().',
      };
    }
    const rawFrames = effect.getKeyframes();
    const steps: AnimationKeyframeStep[] = rawFrames.map((frame) => {
      const offsetRaw =
        typeof frame.computedOffset === 'number'
          ? frame.computedOffset
          : typeof frame.offset === 'number'
            ? frame.offset
            : null;
      const offsetLabel = offsetRaw !== null ? `${Math.round(offsetRaw * 1000) / 10}%` : 'auto';
      const frameEasing = typeof frame.easing === 'string' ? frame.easing : undefined;
      const props: KeyframePropertyValue[] = [];
      for (const [k, v] of Object.entries(frame)) {
        if (k === 'offset' || k === 'computedOffset' || k === 'easing' || k === 'composite') {
          continue;
        }
        if (v !== undefined && v !== null) {
          props.push({
            property: k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
            value: String(v),
            ...(frameEasing ? { easing: frameEasing } : {}),
          });
        }
      }
      return {
        offset: offsetRaw,
        offsetLabel,
        properties: props,
      };
    });
    return {
      steps,
      accessible: true,
    };
  } catch (err) {
    return {
      steps: [],
      accessible: false,
      limitation: err instanceof Error ? err.message : 'Keyframes inaccessible.',
    };
  }
}

function resolveKeyframeMatch(
  animName: string,
  keyframesByName: ReadonlyMap<string, readonly AnimationKeyframeRuleInfo[]>,
  inaccessibleStylesheets: readonly string[],
): {
  readonly steps: readonly AnimationKeyframeStep[];
  readonly source: DetectedAnimationEntry['keyframeSource'];
  readonly rawCssText?: string;
  readonly limitation?: string;
} {
  const candidates = keyframesByName.get(animName);
  if (candidates && candidates.length > 0) {
    const picked = candidates[0]!;
    return {
      steps: picked.steps,
      source: 'stylesheet',
      ...(picked.rawCssText ? { rawCssText: picked.rawCssText } : {}),
    };
  }
  return {
    steps: [],
    source: 'inaccessible',
    limitation:
      inaccessibleStylesheets.length > 0
        ? `@keyframes "${animName}" was not found in accessible stylesheets; ${inaccessibleStylesheets.length} cross-origin stylesheet(s) could not be read.`
        : `@keyframes "${animName}" declaration was not found in active stylesheets (it may reside in a cross-origin stylesheet or constructed/shadow rule outside document.styleSheets).`,
  };
}

function buildRuntimeCapabilities(
  kind: DetectedAnimationEntry['kind'],
  isCssLayer: boolean,
): AnimationCapabilities {
  if (kind === 'web-animation') {
    return {
      canPlayPause: true,
      canReverse: true,
      canCancel: true,
      canRestart: true,
      canSetPlaybackRate: true,
      canScrubTime: true,
      scope: 'single-instance',
      scopeNote: 'Controls this Web Animations API instance directly.',
    };
  }
  if (kind === 'css-animation' || kind === 'css-transition') {
    return {
      canPlayPause: true,
      canReverse: true,
      canCancel: true,
      canRestart: true,
      canSetPlaybackRate: true,
      canScrubTime: true,
      scope: isCssLayer ? 'element-shared' : 'single-instance',
      scopeNote:
        'Targets the live browser Animation instance. Cancelling or pausing affects runtime playback; host CSS state/pseudo-classes or inline styles may re-trigger or override transitions.',
    };
  }
  return {
    canPlayPause: false,
    canReverse: false,
    canCancel: false,
    canRestart: false,
    canSetPlaybackRate: false,
    canScrubTime: false,
    scope: 'read-only-configured',
    scopeNote: 'Read-only CSS declaration snapshot.',
  };
}

function matchesAnyReducedMotionSelector(
  el: Element | null,
  queries: ReducedMotionAnalysis['queries'],
): boolean {
  if (!el) {
    return queries.some(
      (q) => q.selector.includes('*') && (q.overridesAnimation || q.overridesTransition),
    );
  }
  for (const q of queries) {
    if (!q.overridesAnimation && !q.overridesTransition) continue;
    const sel = q.selector.trim();
    if (sel === '*' || sel === 'html' || sel === 'body') return true;
    try {
      if (el.matches(sel)) return true;
    } catch {
      // Ignore pseudo-element or unsupported complex selector matching errors
    }
  }
  return false;
}

export function createAnimationEngine(
  topDocument: Document,
  topWindow: Window,
  registry: DomNodeRegistry,
): AnimationEngineController {
  const runtimeHandles = new Map<string, RuntimeAnimHandle>();

  const collectRuntimeAnimations = (
    documents: readonly Document[],
    shadowRoots: readonly ShadowRoot[],
  ): { readonly animations: readonly Animation[]; readonly liveSupported: boolean } => {
    const seen = new Set<Animation>();
    const out: Animation[] = [];
    let supported = false;

    for (const doc of documents) {
      if (typeof doc.getAnimations === 'function') {
        supported = true;
        try {
          for (const anim of doc.getAnimations()) {
            if (!seen.has(anim)) {
              seen.add(anim);
              out.push(anim);
            }
          }
        } catch {
          // Ignore document access error cleanly
        }
      }
    }

    for (const root of shadowRoots) {
      if (
        typeof (root as ShadowRoot & { getAnimations?: () => Animation[] }).getAnimations ===
        'function'
      ) {
        supported = true;
        try {
          for (const anim of (
            root as ShadowRoot & { getAnimations: () => Animation[] }
          ).getAnimations()) {
            if (!seen.has(anim)) {
              seen.add(anim);
              out.push(anim);
            }
          }
        } catch {
          // Ignore ShadowRoot getAnimations error cleanly
        }
      }
    }

    return { animations: out, liveSupported: supported };
  };

  return {
    scan(options = {}) {
      const startMs = Date.now();
      runtimeHandles.clear();

      const maxNodesCap = options.maxNodes ?? DEFAULT_MAX_NODES;
      const includeConfiguredTransitions = options.includeConfiguredTransitions !== false;
      const includeDocumentRootAnimations = options.includeDocumentRootAnimations !== false;

      const domResult = scanAccessibleDom(topDocument, maxNodesCap);
      const capReached = domResult.nodes.length >= maxNodesCap;
      const shadowRoots: ShadowRoot[] = [];
      const scannedElements: Element[] = [];
      for (const node of domResult.nodes) {
        scannedElements.push(node.element);
        if (node.element.shadowRoot) {
          shadowRoots.push(node.element.shadowRoot);
        }
      }

      const metadata = extractStylesheetMotionMetadata(domResult.sameOriginDocuments, shadowRoots);
      const runtime = collectRuntimeAnimations(domResult.sameOriginDocuments, shadowRoots);
      const limitations: string[] = [...domResult.limitations];
      if (!runtime.liveSupported) {
        limitations.push(
          'document.getAnimations() is unavailable in this environment; only static CSS animation/transition declarations are inspected.',
        );
      }
      if (capReached) {
        limitations.push(
          `DOM element scan stopped at ${maxNodesCap} accessible nodes to keep the inspected page responsive.`,
        );
      }

      const entries: DetectedAnimationEntry[] = [];
      const runtimeCssAnimCounts = new Map<Element, Map<string, number>>();
      const activeTransitionCounts = new Map<Element, number>();
      const elementAnimCounts = new Map<Element, number>();
      const elementByEntryId = new Map<string, Element>();
      const waapiIds: string[] = [];
      let counter = 0;

      const nextId = (prefix: string): string => {
        counter += 1;
        return `anim-${prefix}-${counter}`;
      };

      const bumpElementCount = (el: Element | null) => {
        if (!el) return;
        elementAnimCounts.set(el, (elementAnimCounts.get(el) ?? 0) + 1);
      };

      // 1. Live runtime Animation instances (CSSAnimation, CSSTransition, Web Animations API)
      for (const anim of runtime.animations) {
        const target = getEffectTarget(anim);
        if (target && isExtensionOwnElement(target)) continue;
        if (!target && !includeDocumentRootAnimations) continue;

        const cssAnimName = getCssAnimationName(anim);
        const cssTransProp = getCssTransitionProperty(anim);
        const targetSelector = target ? buildCssSelector(target) : '(document / detached target)';
        const nodeId = target ? registry.getOrAssignId(target) : null;
        const elementTag = target ? target.tagName.toLowerCase() : null;

        let timing: EffectTiming;
        try {
          const eff = anim.effect;
          timing = eff
            ? typeof eff.getComputedTiming === 'function'
              ? eff.getComputedTiming()
              : eff.getTiming()
            : {};
        } catch {
          timing = {};
        }

        const delayMs = toFiniteNumber(timing.delay) ?? 0;
        const durationRaw = timing.duration === 'auto' ? null : toFiniteNumber(timing.duration);
        const iterations =
          timing.iterations === Infinity
            ? 'infinite'
            : typeof timing.iterations === 'number' && Number.isFinite(timing.iterations)
              ? Math.round(timing.iterations * 100) / 100
              : 1;
        const easing =
          typeof timing.easing === 'string' && timing.easing ? timing.easing : 'linear';
        const direction =
          typeof timing.direction === 'string' && timing.direction ? timing.direction : 'normal';
        const fill = typeof timing.fill === 'string' && timing.fill ? timing.fill : 'none';
        const playState = normalizePlayState(anim.playState);
        const currentTimeMs = toFiniteNumber(anim.currentTime);
        const startTimeMs = toFiniteNumber(anim.startTime);
        const playbackRate = typeof anim.playbackRate === 'number' ? anim.playbackRate : 1;
        const isInfinite = iterations === 'infinite';
        const isPaused = playState === 'paused';
        const hasDelay = delayMs > 0;
        const isActive = playState === 'running' || playState === 'paused';

        if (cssAnimName) {
          const id = nextId('css');
          if (target) {
            const perName = runtimeCssAnimCounts.get(target) ?? new Map<string, number>();
            perName.set(cssAnimName, (perName.get(cssAnimName) ?? 0) + 1);
            runtimeCssAnimCounts.set(target, perName);
            elementByEntryId.set(id, target);
            bumpElementCount(target);
          }

          const kfMatch = resolveKeyframeMatch(
            cssAnimName,
            metadata.keyframesByName,
            metadata.inaccessibleStylesheets,
          );
          const caps = buildRuntimeCapabilities('css-animation', false);
          runtimeHandles.set(id, {
            id,
            animRef: new WeakRef(anim),
            elRef: target ? new WeakRef(target) : null,
            kind: 'css-animation',
            selector: targetSelector,
            scopeNote: caps.scopeNote,
          });

          entries.push({
            id,
            name: cssAnimName,
            kind: 'css-animation',
            sourceType: 'css-animation-runtime',
            selector: targetSelector,
            nodeId,
            elementTag,
            durationMs: durationRaw,
            delayMs,
            iterations,
            easing,
            playState,
            currentTimeMs,
            playbackRate,
            isInfinite,
            isPaused,
            hasDelay,
            isActive,
            keyframes: kfMatch.steps,
            keyframeSource: kfMatch.source,
            ...(kfMatch.limitation ? { keyframeLimitation: kfMatch.limitation } : {}),
            cssDetails: {
              animationName: cssAnimName,
              durationMs: durationRaw ?? 0,
              delayMs,
              timingFunction: easing,
              iterationCount: iterations,
              direction,
              fillMode: fill,
              playState,
              hasDelay,
              isInfinite,
              layerIndex: 0,
              layerCount: 1,
            },
            capabilities: caps,
            rawCssDeclaration: `animation: ${cssAnimName} ${formatDurationMs(durationRaw)} ${easing} ${formatDurationMs(delayMs)} ${iterations} ${direction} ${fill} ${playState};`,
            ...(kfMatch.rawCssText ? { rawKeyframesCss: kfMatch.rawCssText } : {}),
          });
        } else if (cssTransProp) {
          const id = nextId('tr-live');
          if (target) {
            activeTransitionCounts.set(target, (activeTransitionCounts.get(target) ?? 0) + 1);
            elementByEntryId.set(id, target);
            bumpElementCount(target);
          }
          const caps = buildRuntimeCapabilities('css-transition', false);
          runtimeHandles.set(id, {
            id,
            animRef: new WeakRef(anim),
            elRef: target ? new WeakRef(target) : null,
            kind: 'css-transition',
            selector: targetSelector,
            scopeNote: caps.scopeNote,
          });

          const waapiKf = extractWaapiKeyframes(anim);
          entries.push({
            id,
            name: `transition: ${cssTransProp}`,
            kind: 'css-transition',
            sourceType: 'css-transition-runtime',
            selector: targetSelector,
            nodeId,
            elementTag,
            durationMs: durationRaw,
            delayMs,
            iterations,
            easing,
            playState,
            currentTimeMs,
            playbackRate,
            isInfinite: false,
            isPaused,
            hasDelay,
            isActive: true,
            keyframes: waapiKf.steps,
            keyframeSource: waapiKf.accessible ? 'waapi' : 'not-applicable',
            ...(waapiKf.limitation ? { keyframeLimitation: waapiKf.limitation } : {}),
            transitionDetails: {
              properties: [cssTransProp],
              property: cssTransProp,
              durationMs: durationRaw ?? 0,
              delayMs,
              timingFunction: easing,
              isActiveTransition: true,
              activeAnimationCount: 1,
            },
            capabilities: caps,
            rawCssDeclaration: `transition: ${cssTransProp} ${formatDurationMs(durationRaw)} ${easing} ${formatDurationMs(delayMs)};`,
          });
        } else {
          const id = nextId('waapi');
          if (anim.id) waapiIds.push(anim.id);
          if (target) {
            elementByEntryId.set(id, target);
            bumpElementCount(target);
          }
          const waapiKf = extractWaapiKeyframes(anim);
          const name = anim.id?.trim() || `waapi-${counter}`;
          const caps = buildRuntimeCapabilities('web-animation', false);
          runtimeHandles.set(id, {
            id,
            animRef: new WeakRef(anim),
            elRef: target ? new WeakRef(target) : null,
            kind: 'web-animation',
            selector: targetSelector,
            scopeNote: caps.scopeNote,
          });

          entries.push({
            id,
            name,
            kind: 'web-animation',
            sourceType: 'web-animation-api',
            selector: targetSelector,
            nodeId,
            elementTag,
            durationMs: durationRaw,
            delayMs,
            iterations,
            easing,
            playState,
            currentTimeMs,
            playbackRate,
            isInfinite,
            isPaused,
            hasDelay,
            isActive,
            keyframes: waapiKf.steps,
            keyframeSource: waapiKf.accessible ? 'waapi' : 'inaccessible',
            ...(waapiKf.limitation ? { keyframeLimitation: waapiKf.limitation } : {}),
            waapiDetails: {
              id: anim.id || '',
              animationName: name,
              durationMs: durationRaw,
              delayMs,
              endDelayMs: toFiniteNumber(timing.endDelay) ?? 0,
              easing,
              iterations,
              direction,
              fill,
              currentTimeMs,
              startTimeMs,
              playbackRate,
              playState,
              hasAssociatedElement: Boolean(target),
              replaceState:
                'replaceState' in anim && typeof anim.replaceState === 'string'
                  ? anim.replaceState
                  : 'active',
              keyframesAccessible: waapiKf.accessible,
            },
            capabilities: caps,
          });
        }
      }

      // 2. Computed CSS animations (supplementing missing/finished/mock layers) and configured transitions
      for (const el of scannedElements) {
        const win = el.ownerDocument.defaultView ?? topWindow;
        let computed: CSSStyleDeclaration;
        try {
          computed = win.getComputedStyle(el);
        } catch {
          continue;
        }

        const animNames = splitCssCommaList(computed.animationName || '');
        const animDurations = splitCssCommaList(computed.animationDuration || '');
        const animDelays = splitCssCommaList(computed.animationDelay || '');
        const animEasings = splitCssCommaList(computed.animationTimingFunction || '');
        const animIterations = splitCssCommaList(computed.animationIterationCount || '');
        const animDirections = splitCssCommaList(computed.animationDirection || '');
        const animFills = splitCssCommaList(computed.animationFillMode || '');
        const animPlayStates = splitCssCommaList(computed.animationPlayState || '');

        const seenRuntimeForEl = runtimeCssAnimCounts.get(el) ?? new Map<string, number>();
        const remainingRuntimeForEl = new Map(seenRuntimeForEl);

        const activeNames = animNames.filter((n) => n.toLowerCase() !== 'none');
        for (let idx = 0; idx < animNames.length; idx += 1) {
          const animName = animNames[idx]!;
          if (animName.toLowerCase() === 'none') continue;

          const runtimeCount = remainingRuntimeForEl.get(animName) ?? 0;
          if (runtimeCount > 0) {
            remainingRuntimeForEl.set(animName, runtimeCount - 1);
            continue;
          }

          const durationMs = parseCssTimeToMs(pickCssLayerValue(animDurations, idx, '0s'));
          const delayMs = parseCssTimeToMs(pickCssLayerValue(animDelays, idx, '0s'));
          const easing = pickCssLayerValue(animEasings, idx, 'ease');
          const iterationCount = parseCssIterationCount(
            pickCssLayerValue(animIterations, idx, '1'),
          );
          const direction = pickCssLayerValue(animDirections, idx, 'normal');
          const fillMode = pickCssLayerValue(animFills, idx, 'none');
          const rawPlayState = pickCssLayerValue(animPlayStates, idx, 'running').toLowerCase();
          const playState = normalizePlayState(rawPlayState);
          const isInfinite = iterationCount === 'infinite';
          const isPaused = playState === 'paused';
          const hasDelay = delayMs > 0;
          const selector = buildCssSelector(el);
          const nodeId = registry.getOrAssignId(el);
          const id = nextId('css-decl');
          elementByEntryId.set(id, el);
          bumpElementCount(el);

          const kfMatch = resolveKeyframeMatch(
            animName,
            metadata.keyframesByName,
            metadata.inaccessibleStylesheets,
          );
          const matchingRuntime = runtime.animations.find(
            (a) => getEffectTarget(a) === el && getCssAnimationName(a) === animName,
          );
          const caps: AnimationCapabilities = matchingRuntime
            ? buildRuntimeCapabilities('css-animation', activeNames.length > 1)
            : {
                canPlayPause: false,
                canReverse: false,
                canCancel: false,
                canRestart: false,
                canSetPlaybackRate: false,
                canScrubTime: false,
                scope: 'read-only-configured',
                scopeNote:
                  'Computed CSS animation declaration without an active browser runtime Animation handle.',
              };

          if (matchingRuntime) {
            runtimeHandles.set(id, {
              id,
              animRef: new WeakRef(matchingRuntime),
              elRef: new WeakRef(el),
              kind: 'css-animation',
              selector,
              scopeNote: caps.scopeNote,
            });
          }

          entries.push({
            id,
            name: animName,
            kind: 'css-animation',
            sourceType: 'css-animation-computed',
            selector,
            nodeId,
            elementTag: el.tagName.toLowerCase(),
            durationMs,
            delayMs,
            iterations: iterationCount,
            easing,
            playState,
            currentTimeMs: null,
            playbackRate: 1,
            isInfinite,
            isPaused,
            hasDelay,
            isActive: playState === 'running' || playState === 'paused',
            keyframes: kfMatch.steps,
            keyframeSource: kfMatch.source,
            ...(kfMatch.limitation ? { keyframeLimitation: kfMatch.limitation } : {}),
            cssDetails: {
              animationName: animName,
              durationMs,
              delayMs,
              timingFunction: easing,
              iterationCount,
              direction,
              fillMode,
              playState,
              hasDelay,
              isInfinite,
              layerIndex: idx,
              layerCount: activeNames.length,
            },
            capabilities: caps,
            rawCssDeclaration: `animation: ${animName} ${formatDurationMs(durationMs)} ${easing} ${formatDurationMs(delayMs)} ${iterationCount} ${direction} ${fillMode} ${playState};`,
            ...(kfMatch.rawCssText ? { rawKeyframesCss: kfMatch.rawCssText } : {}),
          });
        }

        // Configured CSS transitions (distinguished clearly from active runtime transitions)
        if (includeConfiguredTransitions) {
          const transProps = splitCssCommaList(computed.transitionProperty || '');
          const transDurations = splitCssCommaList(computed.transitionDuration || '');
          const transDelays = splitCssCommaList(computed.transitionDelay || '');
          const transEasings = splitCssCommaList(computed.transitionTimingFunction || '');

          const nonTrivial = transProps.some((prop, idx) => {
            if (!prop || prop.toLowerCase() === 'none') return false;
            const d = parseCssTimeToMs(pickCssLayerValue(transDurations, idx, '0s'));
            const dl = parseCssTimeToMs(pickCssLayerValue(transDelays, idx, '0s'));
            return d > 0 || dl > 0;
          });

          if (nonTrivial) {
            const selector = buildCssSelector(el);
            const nodeId = registry.getOrAssignId(el);
            const primaryDuration = parseCssTimeToMs(transDurations[0] ?? '0s');
            const primaryDelay = parseCssTimeToMs(transDelays[0] ?? '0s');
            const primaryEasing = transEasings[0] ?? 'ease';
            const propertyJoined = transProps.join(', ');
            const activeCount = activeTransitionCounts.get(el) ?? 0;

            entries.push({
              id: nextId('tr-cfg'),
              name: `transition: ${propertyJoined}`,
              kind: 'css-transition',
              sourceType: 'css-transition-configured',
              selector,
              nodeId,
              elementTag: el.tagName.toLowerCase(),
              durationMs: primaryDuration,
              delayMs: primaryDelay,
              iterations: 1,
              easing: primaryEasing,
              playState: 'configured',
              currentTimeMs: null,
              playbackRate: 1,
              isInfinite: false,
              isPaused: false,
              hasDelay: primaryDelay > 0,
              isActive: false,
              keyframes: [],
              keyframeSource: 'not-applicable',
              transitionDetails: {
                properties: transProps,
                property: propertyJoined,
                durationMs: primaryDuration,
                delayMs: primaryDelay,
                timingFunction: primaryEasing,
                isActiveTransition: false,
                activeAnimationCount: activeCount,
              },
              capabilities: {
                canPlayPause: false,
                canReverse: false,
                canCancel: false,
                canRestart: false,
                canSetPlaybackRate: false,
                canScrubTime: false,
                scope: 'read-only-configured',
                scopeNote:
                  'Configured CSS transition declaration (idle until triggered by hover/focus/state change).',
              },
              rawCssDeclaration: `transition: ${transProps
                .map(
                  (p, idx) =>
                    `${p} ${pickCssLayerValue(transDurations, idx, '0s')} ${pickCssLayerValue(transEasings, idx, 'ease')} ${pickCssLayerValue(transDelays, idx, '0s')}`,
                )
                .join(', ')};`,
            });
          }
        }
      }

      // 3. Framework-generated motion cues (explicitly confirmed: false)
      const frameworkCues = detectFrameworkMotionCues(scannedElements, waapiIds);

      // 4. Reduced-motion analysis
      const queries = metadata.reducedMotionRules;
      const animOverrides = queries.filter((q) => q.overridesAnimation).length;
      const transOverrides = queries.filter((q) => q.overridesTransition).length;
      const problematicMotion: ReducedMotionIssue[] = [];

      for (const entry of entries) {
        if (entry.sourceType === 'css-transition-configured') continue;
        const longOrInfinite =
          entry.isInfinite ||
          entry.playState === 'running' ||
          (entry.durationMs !== null && entry.durationMs > 200);
        if (!longOrInfinite) continue;

        const targetEl = elementByEntryId.get(entry.id) ?? null;
        const matchedReduced = matchesAnyReducedMotionSelector(targetEl, queries);
        if (!matchedReduced) {
          const confirmedMissing =
            queries.length === 0 && metadata.inaccessibleStylesheets.length === 0;
          problematicMotion.push({
            animationId: entry.id,
            name: entry.name,
            selector: entry.selector,
            nodeId: entry.nodeId,
            reason:
              queries.length === 0
                ? 'No @media (prefers-reduced-motion) rule found in accessible stylesheets for this active/infinite motion.'
                : 'Existing @media (prefers-reduced-motion) rules do not clearly match or disable this selector.',
            severity: confirmedMissing ? 'confirmed-missing' : 'manual-review',
            recommendation:
              'Wrap or override this animation/transition inside `@media (prefers-reduced-motion: reduce) { animation: none; transition-duration: 0.01ms; }`.',
          });
        }
      }

      const reducedMotion: ReducedMotionAnalysis = {
        hasReducedMotionQueries: queries.length > 0,
        queries,
        animationOverrideCount: animOverrides,
        transitionOverrideCount: transOverrides,
        problematicMotion,
        inaccessibleStylesheets: metadata.inaccessibleStylesheets,
        reviewNotice:
          metadata.inaccessibleStylesheets.length > 0
            ? `Reduced-motion analysis checked accessible stylesheets only; ${metadata.inaccessibleStylesheets.length} cross-origin stylesheet(s) could not be read and require manual review.`
            : queries.length > 0
              ? 'Detected prefers-reduced-motion rules; verify dynamic/JS animations and non-trivial transitions manually.'
              : 'No @media (prefers-reduced-motion) rules found in accessible stylesheets; automated analysis cannot see external cross-origin or JS runtime checks.',
      };

      // 5. Summary counts
      let cssAnimations = 0;
      let activeCssTransitions = 0;
      let configuredCssTransitions = 0;
      let webAnimations = 0;
      let activeCount = 0;
      let infiniteCount = 0;
      let pausedCount = 0;
      let runningCount = 0;
      let delayedCount = 0;
      let unsupportedOrInaccessibleCount = metadata.inaccessibleStylesheets.length;

      for (const entry of entries) {
        if (entry.kind === 'css-animation') cssAnimations += 1;
        else if (entry.kind === 'css-transition') {
          if (entry.sourceType === 'css-transition-runtime') activeCssTransitions += 1;
          else configuredCssTransitions += 1;
        } else if (entry.kind === 'web-animation') webAnimations += 1;

        if (entry.isActive) activeCount += 1;
        if (entry.isInfinite) infiniteCount += 1;
        if (entry.playState === 'paused') pausedCount += 1;
        if (entry.playState === 'running') runningCount += 1;
        if (entry.hasDelay) delayedCount += 1;
        if (entry.keyframeSource === 'inaccessible') unsupportedOrInaccessibleCount += 1;
      }

      let multiAnimationElements = 0;
      for (const count of elementAnimCounts.values()) {
        if (count > 1) multiAnimationElements += 1;
      }

      return {
        url: topWindow.location.href,
        title: topDocument.title || 'Untitled page',
        scannedAt: new Date().toISOString(),
        durationMs: Math.max(0, Date.now() - startMs),
        nodesScanned: scannedElements.length,
        maxNodesCap,
        capReached,
        liveSupported: runtime.liveSupported,
        summary: {
          totalDetected: entries.length,
          activeCount,
          cssAnimations,
          cssTransitions: activeCssTransitions + configuredCssTransitions,
          activeCssTransitions,
          configuredCssTransitions,
          webAnimations,
          infiniteCount,
          pausedCount,
          runningCount,
          delayedCount,
          multiAnimationElements,
          unsupportedOrInaccessibleCount,
          keyframeRuleCount: metadata.keyframeRules.length,
        },
        entries,
        keyframeRules: metadata.keyframeRules,
        reducedMotion,
        frameworkCues,
        inaccessibleStylesheets: metadata.inaccessibleStylesheets,
        limitations,
      };
    },

    sampleTimelines(ids) {
      const samples: AnimationLiveTimelineSample[] = [];
      for (const id of ids) {
        const handle = runtimeHandles.get(id);
        if (!handle) continue;
        const anim = handle.animRef.deref();
        if (!anim) {
          runtimeHandles.delete(id);
          continue;
        }
        if (handle.elRef) {
          const el = handle.elRef.deref();
          if (!el || !el.isConnected) continue;
        }
        let durationMs: number | null;
        try {
          const timing = anim.effect?.getComputedTiming?.() ?? anim.effect?.getTiming?.();
          durationMs =
            timing && timing.duration !== 'auto' ? toFiniteNumber(timing.duration) : null;
        } catch {
          durationMs = null;
        }
        samples.push({
          id,
          currentTimeMs: toFiniteNumber(anim.currentTime),
          playState: normalizePlayState(anim.playState),
          playbackRate: typeof anim.playbackRate === 'number' ? anim.playbackRate : 1,
          durationMs,
        });
      }
      return samples;
    },

    controlAnimation(id, command, value) {
      const handle = runtimeHandles.get(id);
      if (!handle) {
        return {
          ok: false,
          id,
          command,
          scopeNote: 'No live browser Animation handle registered for this entry.',
          error: 'Animation handle unavailable or read-only.',
        };
      }
      const anim = handle.animRef.deref();
      if (!anim) {
        runtimeHandles.delete(id);
        return {
          ok: false,
          id,
          command,
          scopeNote: handle.scopeNote,
          error:
            'Animation object is no longer live (finished or garbage collected). Rescan to inspect.',
        };
      }
      if (handle.elRef) {
        const el = handle.elRef.deref();
        if (!el || !el.isConnected) {
          return {
            ok: false,
            id,
            command,
            scopeNote: handle.scopeNote,
            error: `Target element (${handle.selector}) is detached from the DOM.`,
          };
        }
      }

      try {
        switch (command) {
          case 'play':
          case 'resume':
            anim.play();
            break;
          case 'pause':
            anim.pause();
            break;
          case 'reverse':
            if (typeof anim.reverse === 'function') {
              anim.reverse();
            } else {
              return {
                ok: false,
                id,
                command,
                scopeNote: handle.scopeNote,
                error: 'Animation.reverse() is not supported on this runtime handle.',
              };
            }
            break;
          case 'cancel':
            anim.cancel();
            break;
          case 'restart':
            anim.currentTime = 0;
            anim.play();
            break;
          case 'set-rate':
            if (
              typeof value === 'number' &&
              Number.isFinite(value) &&
              value >= 0.1 &&
              value <= 10
            ) {
              anim.playbackRate = value;
            }
            break;
          case 'seek':
            if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
              anim.currentTime = value;
            }
            break;
        }
        return {
          ok: true,
          id,
          command,
          playState: normalizePlayState(anim.playState),
          currentTimeMs: toFiniteNumber(anim.currentTime),
          playbackRate: typeof anim.playbackRate === 'number' ? anim.playbackRate : 1,
          scopeNote: handle.scopeNote,
        };
      } catch (err) {
        return {
          ok: false,
          id,
          command,
          scopeNote: handle.scopeNote,
          error: err instanceof Error ? err.message : 'Animation control operation failed.',
        };
      }
    },

    controlAllAnimations(command, rate) {
      let affectedCount = 0;
      for (const [id, handle] of runtimeHandles.entries()) {
        const anim = handle.animRef.deref();
        if (!anim) {
          runtimeHandles.delete(id);
          continue;
        }
        if (handle.elRef && !handle.elRef.deref()?.isConnected) {
          continue;
        }
        try {
          if (command === 'pause') {
            anim.pause();
            affectedCount += 1;
          } else if (command === 'resume') {
            anim.play();
            affectedCount += 1;
          } else if (command === 'set-rate' && typeof rate === 'number' && Number.isFinite(rate)) {
            anim.playbackRate = rate;
            affectedCount += 1;
          }
        } catch {
          // Skip individual animation failures cleanly
        }
      }
      return {
        ok: affectedCount > 0,
        affectedCount,
        message:
          affectedCount > 0
            ? `Document-wide ${command} applied to ${affectedCount} live animation handle(s).`
            : 'No live browser animation handles available for global control.',
      };
    },

    clear() {
      runtimeHandles.clear();
    },
  };
}
