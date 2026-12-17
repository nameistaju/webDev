export interface ArrangeConflictWarning {
  readonly code:
    | 'non-flex-grid-container'
    | 'static-position-offset'
    | 'non-flex-grid-parent'
    | 'inline-element-layout';
  readonly message: string;
}

export interface ArrangeLayoutSnapshot {
  readonly nodeId: string;
  readonly selector: string;
  readonly tagName: string;
  readonly display: string;
  readonly position: string;
  readonly flexDirection: string;
  readonly flexWrap: string;
  readonly justifyContent: string;
  readonly alignItems: string;
  readonly justifyItems: string;
  readonly gap: string;
  readonly rowGap: string;
  readonly columnGap: string;
  readonly gridTemplateColumns: string;
  readonly alignSelf: string;
  readonly order: string;
  readonly top: string;
  readonly left: string;
  readonly parentDisplay: string;
  readonly childCount: number;
  readonly isFlexContainer: boolean;
  readonly isGridContainer: boolean;
  readonly parentIsFlexOrGrid: boolean;
  readonly conflicts: readonly ArrangeConflictWarning[];
}

export type SwapFontTargetScope = 'selected' | 'headings' | 'body';

export type SwapFontAvailabilityStatus =
  'loaded' | 'system-available' | 'declared-unconfirmed' | 'unavailable';

export interface SwapFontCandidate {
  readonly id: string;
  readonly family: string;
  readonly cssValue: string;
  readonly source: 'page-font' | 'system-font' | 'custom-input';
  readonly availability: SwapFontAvailabilityStatus;
  readonly availabilityNote: string;
  readonly sampleWeights: readonly string[];
}

export interface SwapFontDetectionResult {
  readonly selectedFontFamily: string | null;
  readonly headingFontFamily: string | null;
  readonly bodyFontFamily: string | null;
  readonly candidates: readonly SwapFontCandidate[];
  readonly limitations: readonly string[];
}

export type AiSlopFindingCategory = 'objective-usability' | 'subjective-aesthetic';
export type AiSlopSeverity = 'high' | 'medium' | 'low';
export type AiSlopConfidence = 'high' | 'medium' | 'low';

export interface AiSlopFinding {
  readonly id: string;
  readonly ruleId: string;
  readonly title: string;
  readonly category: AiSlopFindingCategory;
  readonly severity: AiSlopSeverity;
  readonly confidence: AiSlopConfidence;
  readonly explanation: string;
  readonly evidence: readonly string[];
  readonly affectedSelectors: readonly string[];
  readonly affectedNodeIds: readonly string[];
  readonly suggestion: string;
}

export interface AiSlopAuditReport {
  readonly url: string;
  readonly scannedAt: string;
  readonly scannedNodes: number;
  readonly findings: readonly AiSlopFinding[];
  readonly summary: {
    readonly total: number;
    readonly objectiveUsabilityCount: number;
    readonly subjectiveAestheticCount: number;
    readonly highCount: number;
    readonly mediumCount: number;
    readonly lowCount: number;
  };
  readonly limitations: readonly string[];
}

export type TechStackConfidence = 'confirmed' | 'probable' | 'unknown';
export type TechStackCategory =
  | 'framework'
  | 'styling'
  | 'animation'
  | 'icons'
  | 'cms'
  | 'analytics-hosting'
  | '3d-graphics'
  | 'other';

export interface TechStackDetection {
  readonly id: string;
  readonly name: string;
  readonly category: TechStackCategory;
  readonly confidence: TechStackConfidence;
  readonly evidence: readonly string[];
  readonly sourceType:
    'dom-signature' | 'script-url' | 'stylesheet-url' | 'meta-tag' | 'asset-pattern';
  readonly caveat?: string;
}

export interface TechStackAuditReport {
  readonly url: string;
  readonly scannedAt: string;
  readonly detections: readonly TechStackDetection[];
  readonly summary: {
    readonly total: number;
    readonly confirmed: number;
    readonly probable: number;
    readonly unknown: number;
  };
  readonly limitations: readonly string[];
}

export interface DesignMdAttributionMeta {
  readonly repository: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly attributionNotice: string;
  readonly retrievedAt: string;
  readonly sourceUrl: string;
  readonly sourceMode: 'cached-local' | 'github-raw' | 'bundled-offline-index';
  readonly versionRef: string;
}

export interface DesignMdIndexEntry {
  readonly id: string;
  readonly brand: string;
  readonly domain: string;
  readonly category: string;
  readonly styleTags: readonly string[];
  readonly primaryColors: readonly string[];
  readonly fontFamilies: readonly string[];
  readonly layoutTraits: readonly string[];
  readonly density: 'compact' | 'balanced' | 'spacious';
  readonly pathInRepo: string;
  readonly summary: string;
}

export interface DesignMdReferenceDoc {
  readonly entry: DesignMdIndexEntry;
  readonly markdown: string;
  readonly attribution: DesignMdAttributionMeta;
}

export interface DesignMdMatchResult {
  readonly reference: DesignMdIndexEntry;
  readonly score: number;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly explanation: string;
  readonly similarities: readonly string[];
  readonly differences: readonly string[];
  readonly attribution: DesignMdAttributionMeta;
}
