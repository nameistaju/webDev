export type CaptureMode = 'visible' | 'full-page' | 'region';

export type CaptureImageFormat = 'png' | 'jpeg';

export type FixedHeaderHandling = 'hide-after-first' | 'keep-all';

export type CaptureBackend = 'extension-tab' | 'companion-playwright';

export type CaptureOversizeHandling = 'strict' | 'downscale';

export interface CaptureRegionRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CaptureOptions {
  readonly mode: CaptureMode;
  readonly hideStudioUi: boolean;
  readonly fixedHeaderHandling: FixedHeaderHandling;
  readonly format?: CaptureImageFormat;
  readonly quality?: number;
  readonly oversizeHandling?: CaptureOversizeHandling;
  readonly tileOverlapPx?: number;
  readonly region?: CaptureRegionRect;
  readonly label?: string;
}

export interface CompanionCaptureRequest {
  readonly url: string;
  readonly mode: 'visible' | 'full-page';
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly deviceScaleFactor: number;
  readonly format: CaptureImageFormat;
  readonly quality?: number;
  readonly allowPrivateNetworks?: boolean;
}

export interface CompanionCaptureResult {
  readonly url: string;
  readonly title: string;
  readonly mode: 'visible' | 'full-page';
  readonly width: number;
  readonly height: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly deviceScaleFactor: number;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly byteSize: number;
  readonly isComplete: boolean;
  readonly downscaled: boolean;
  readonly captureDurationMs: number;
  readonly limitations: readonly string[];
  readonly dataUrl: string;
}

export interface CaptureProgress {
  readonly stage:
    | 'preparing'
    | 'capturing-slices'
    | 'stitching'
    | 'cropping'
    | 'saving'
    | 'restoring'
    | 'cancelled'
    | 'complete';
  readonly currentSlice: number;
  readonly totalSlices: number;
  readonly message: string;
}

export interface CaptureMetadata {
  readonly id: string;
  readonly label: string;
  readonly mode: CaptureMode;
  readonly url: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly devicePixelRatio: number;
  readonly byteSize: number;
  readonly createdAt: string;
  readonly sliceCount: number;
  readonly downscaled: boolean;
  readonly fixedElementsHidden: number;
  readonly scrollContainerSelector: string | null;
  readonly limitations: readonly string[];
  readonly mimeType?: 'image/png' | 'image/jpeg';
  readonly backend?: CaptureBackend;
  readonly isComplete?: boolean;
  readonly exceededSafeLimits?: boolean;
  readonly intendedWidth?: number;
  readonly intendedHeight?: number;
  readonly suggestedScale?: number;
  readonly captureDurationMs?: number;
  readonly memoryEstimateBytes?: number;
}

export interface CaptureArtifact extends CaptureMetadata {
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly dataUrl: string;
}

export interface StoredCaptureSummary {
  readonly metadata: CaptureMetadata;
  readonly thumbnailDataUrl: string;
}

export interface StoredCaptureRecord {
  readonly metadata: CaptureMetadata;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly dataUrl: string;
  readonly thumbnailDataUrl: string;
}

export interface CaptureStorageLimits {
  readonly maxCaptures: number;
  readonly maxComparisons: number;
  readonly maxTotalBytes: number;
}

export interface CaptureStorageQuotaInfo {
  readonly captureCount: number;
  readonly comparisonCount: number;
  readonly totalBytes: number;
  readonly limits: CaptureStorageLimits;
}

export interface ResponsivePreset {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly category: 'mobile' | 'tablet' | 'laptop' | 'desktop' | 'custom';
  readonly builtIn: boolean;
}

export type ResponsiveLayoutArrangement = 'side-by-side' | 'grid' | 'free';

export interface ResponsiveDeviceInstance {
  readonly instanceId: string;
  readonly presetId: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly category: 'mobile' | 'tablet' | 'laptop' | 'desktop' | 'custom';
  readonly rotated: boolean;
  readonly zoomPct: number;
  readonly x: number;
  readonly y: number;
}

export type ResponsiveIssueSeverity = 'error' | 'warning' | 'info';

export type ResponsiveIssueCertainty = 'confirmed' | 'heuristic';

export type ResponsiveIssueKind =
  | 'horizontal-overflow'
  | 'out-of-bounds'
  | 'oversized-image'
  | 'fixed-width-layout'
  | 'text-overflow'
  | 'clipped-text'
  | 'small-touch-target'
  | 'flex-wrap-issue'
  | 'grid-overflow'
  | 'fixed-sticky-overlap';

export interface ResponsiveLayoutIssue {
  readonly id: string;
  readonly kind: ResponsiveIssueKind;
  readonly severity: ResponsiveIssueSeverity;
  readonly certainty?: ResponsiveIssueCertainty;
  readonly suggestedFix?: string;
  readonly viewportWidth?: number;
  readonly viewportHeight?: number;
  readonly nodeId: string;
  readonly selector: string;
  readonly tagName: string;
  readonly label: string;
  readonly detail: string;
  readonly rect: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface ResponsiveBreakpointHit {
  readonly rawQuery: string;
  readonly normalizedPx: number | null;
  readonly minWidthPx: number | null;
  readonly maxWidthPx: number | null;
  readonly activeAtPreset: boolean;
  readonly ruleCount: number;
}

export interface ResponsiveAuditResult {
  readonly preset: ResponsivePreset;
  readonly environmentMode: 'real-tab' | 'simulated-frame';
  readonly measuredWidth: number;
  readonly measuredHeight: number;
  readonly documentScrollWidth: number;
  readonly documentScrollHeight: number;
  readonly horizontalOverflowPx: number;
  readonly hasHorizontalOverflow: boolean;
  readonly issues: readonly ResponsiveLayoutIssue[];
  readonly breakpoints: readonly ResponsiveBreakpointHit[];
  readonly unreadableCrossOriginCount?: number;
  readonly capturedAt: string;
  readonly limitations: readonly string[];
}

export interface DisplayWorkArea {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface WindowBoundsInfo {
  readonly windowId: number;
  readonly left?: number;
  readonly top?: number;
  readonly width: number;
  readonly height: number;
  readonly state: 'normal' | 'minimized' | 'maximized' | 'fullscreen' | 'locked-fullscreen';
  readonly adjustedByBrowser?: boolean;
  readonly note?: string;
}

export type VisualComparisonMode = 'side-by-side' | 'overlay' | 'diff' | 'split';

export type DimensionNormalizationStrategy = 'crop-common' | 'pad-max';

export interface VisualDiffImageRef {
  readonly id: string;
  readonly label: string;
  readonly source: 'studio-capture' | 'saved-capture' | 'uploaded-file';
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly createdAt: string;
  readonly url?: string;
  readonly devicePixelRatio?: number;
  readonly backend?: CaptureBackend;
  readonly dataUrl: string;
}

export interface VisualDiffBoundingBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly changedPixels: number;
}

export interface VisualDiffMetrics {
  readonly comparedWidth: number;
  readonly comparedHeight: number;
  readonly baselineWidth: number;
  readonly baselineHeight: number;
  readonly candidateWidth: number;
  readonly candidateHeight: number;
  readonly dimensionsMatched: boolean;
  readonly normalizationStrategy: DimensionNormalizationStrategy;
  readonly threshold: number;
  readonly totalPixels: number;
  readonly changedPixels: number;
  readonly changedPercentage: number;
  readonly meanColorDelta: number;
  readonly maxColorDelta: number;
  readonly diffRegions: readonly VisualDiffBoundingBox[];
}

export interface VisualComparisonResult {
  readonly id: string;
  readonly label: string;
  readonly baseline: VisualDiffImageRef;
  readonly candidate: VisualDiffImageRef;
  readonly metrics: VisualDiffMetrics;
  readonly diffDataUrl: string;
  readonly createdAt: string;
}

export interface StoredComparisonRecord {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly baselineId: string;
  readonly baselineLabel: string;
  readonly candidateId: string;
  readonly candidateLabel: string;
  readonly metrics: VisualDiffMetrics;
  readonly diffDataUrl: string;
  readonly byteSize: number;
}
