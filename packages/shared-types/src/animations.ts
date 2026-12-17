export type AnimationKind = 'css-animation' | 'css-transition' | 'web-animation';

export type AnimationSourceType =
  | 'css-animation-runtime'
  | 'css-animation-computed'
  | 'css-transition-runtime'
  | 'css-transition-configured'
  | 'web-animation-api';

export type AnimationPlayState =
  'running' | 'paused' | 'idle' | 'finished' | 'configured' | 'unknown';

export type AnimationPlaybackScope =
  'single-instance' | 'element-shared' | 'document-wide' | 'read-only-configured';

export type AnimationPlaybackCommand =
  'play' | 'pause' | 'resume' | 'reverse' | 'cancel' | 'restart' | 'set-rate' | 'seek';

export interface KeyframePropertyValue {
  readonly property: string;
  readonly value: string;
  readonly easing?: string;
}

export interface AnimationKeyframeStep {
  readonly offset: number | null;
  readonly offsetLabel: string;
  readonly properties: readonly KeyframePropertyValue[];
  readonly rawCssText?: string;
}

export interface AnimationKeyframeRuleInfo {
  readonly name: string;
  readonly source: string;
  readonly mediaQuery?: string;
  readonly steps: readonly AnimationKeyframeStep[];
  readonly linkedSelectors: readonly string[];
  readonly origin: 'stylesheet' | 'waapi' | 'inaccessible';
  readonly rawCssText?: string;
}

export interface CssAnimationDetails {
  readonly animationName: string;
  readonly durationMs: number;
  readonly delayMs: number;
  readonly timingFunction: string;
  readonly iterationCount: number | 'infinite';
  readonly direction: string;
  readonly fillMode: string;
  readonly playState: string;
  readonly hasDelay: boolean;
  readonly isInfinite: boolean;
  readonly layerIndex: number;
  readonly layerCount: number;
}

export interface CssTransitionDetails {
  readonly properties: readonly string[];
  readonly property: string;
  readonly durationMs: number;
  readonly delayMs: number;
  readonly timingFunction: string;
  readonly isActiveTransition: boolean;
  readonly activeAnimationCount: number;
}

export interface WaapiAnimationDetails {
  readonly id: string;
  readonly animationName: string;
  readonly durationMs: number | null;
  readonly delayMs: number;
  readonly endDelayMs: number;
  readonly easing: string;
  readonly iterations: number | 'infinite';
  readonly direction: string;
  readonly fill: string;
  readonly currentTimeMs: number | null;
  readonly startTimeMs: number | null;
  readonly playbackRate: number;
  readonly playState: string;
  readonly hasAssociatedElement: boolean;
  readonly replaceState: string;
  readonly keyframesAccessible: boolean;
}

export interface FrameworkMotionCue {
  readonly framework: 'framer-motion' | 'gsap' | 'lottie' | 'animejs' | 'motion-one' | 'unknown';
  readonly signalType: 'dom-attribute' | 'style-signature' | 'waapi-id' | 'canvas-svg';
  readonly evidence: string;
  readonly confirmed: false;
}

export interface ReducedMotionRuleInfo {
  readonly mediaQuery: string;
  readonly selector: string;
  readonly overridesAnimation: boolean;
  readonly overridesTransition: boolean;
  readonly declarationSummary: string;
  readonly source: string;
}

export interface ReducedMotionIssue {
  readonly animationId: string;
  readonly name: string;
  readonly selector: string;
  readonly nodeId: string | null;
  readonly reason: string;
  readonly severity: 'confirmed-missing' | 'manual-review';
  readonly recommendation: string;
}

export interface ReducedMotionAnalysis {
  readonly hasReducedMotionQueries: boolean;
  readonly queries: readonly ReducedMotionRuleInfo[];
  readonly animationOverrideCount: number;
  readonly transitionOverrideCount: number;
  readonly problematicMotion: readonly ReducedMotionIssue[];
  readonly inaccessibleStylesheets: readonly string[];
  readonly reviewNotice: string;
}

export interface AnimationCapabilities {
  readonly canPlayPause: boolean;
  readonly canReverse: boolean;
  readonly canCancel: boolean;
  readonly canRestart: boolean;
  readonly canSetPlaybackRate: boolean;
  readonly canScrubTime: boolean;
  readonly scope: AnimationPlaybackScope;
  readonly scopeNote: string;
}

export interface DetectedAnimationEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: AnimationKind;
  readonly sourceType: AnimationSourceType;
  readonly selector: string;
  readonly nodeId: string | null;
  readonly elementTag: string | null;
  readonly durationMs: number | null;
  readonly delayMs: number;
  readonly iterations: number | 'infinite';
  readonly easing: string;
  readonly playState: AnimationPlayState;
  readonly currentTimeMs: number | null;
  readonly playbackRate: number;
  readonly isInfinite: boolean;
  readonly isPaused: boolean;
  readonly hasDelay: boolean;
  readonly isActive: boolean;
  readonly keyframes: readonly AnimationKeyframeStep[];
  readonly keyframeSource: 'stylesheet' | 'waapi' | 'inaccessible' | 'not-applicable';
  readonly keyframeLimitation?: string;
  readonly cssDetails?: CssAnimationDetails;
  readonly transitionDetails?: CssTransitionDetails;
  readonly waapiDetails?: WaapiAnimationDetails;
  readonly frameworkCue?: FrameworkMotionCue;
  readonly capabilities: AnimationCapabilities;
  readonly rawCssDeclaration?: string;
  readonly rawKeyframesCss?: string;
}

export interface AnimationSummary {
  readonly totalDetected: number;
  readonly activeCount: number;
  readonly cssAnimations: number;
  readonly cssTransitions: number;
  readonly activeCssTransitions: number;
  readonly configuredCssTransitions: number;
  readonly webAnimations: number;
  readonly infiniteCount: number;
  readonly pausedCount: number;
  readonly runningCount: number;
  readonly delayedCount: number;
  readonly multiAnimationElements: number;
  readonly unsupportedOrInaccessibleCount: number;
  readonly keyframeRuleCount: number;
}

export interface AnimationScanOptions {
  readonly includeConfiguredTransitions?: boolean;
  readonly includeDocumentRootAnimations?: boolean;
  readonly maxNodes?: number;
}

export interface AnimationScanResult {
  readonly url: string;
  readonly title: string;
  readonly scannedAt: string;
  readonly durationMs: number;
  readonly nodesScanned: number;
  readonly maxNodesCap: number;
  readonly capReached: boolean;
  readonly liveSupported: boolean;
  readonly summary: AnimationSummary;
  readonly entries: readonly DetectedAnimationEntry[];
  readonly keyframeRules: readonly AnimationKeyframeRuleInfo[];
  readonly reducedMotion: ReducedMotionAnalysis;
  readonly frameworkCues: readonly FrameworkMotionCue[];
  readonly inaccessibleStylesheets: readonly string[];
  readonly limitations: readonly string[];
}

export interface AnimationLiveTimelineSample {
  readonly id: string;
  readonly currentTimeMs: number | null;
  readonly playState: AnimationPlayState;
  readonly playbackRate: number;
  readonly durationMs: number | null;
}

export interface AnimationControlResult {
  readonly ok: boolean;
  readonly id: string;
  readonly command: AnimationPlaybackCommand;
  readonly playState?: AnimationPlayState;
  readonly currentTimeMs?: number | null;
  readonly playbackRate?: number;
  readonly scopeNote: string;
  readonly error?: string;
}
