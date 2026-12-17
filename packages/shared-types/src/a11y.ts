export type A11ySeverity = 'critical' | 'serious' | 'moderate' | 'minor';

export type A11yDetectionStatus = 'violation' | 'incomplete' | 'pass' | 'needs-review';

export type A11yDetectionSource = 'axe-core' | 'wcag-supplemental' | 'contrast-analyzer';

export type A11yConfidence = 'confirmed' | 'partial' | 'manual-review';

export type A11ySectionCategory =
  | 'overview'
  | 'contrast'
  | 'keyboard'
  | 'images'
  | 'forms'
  | 'headings-landmarks'
  | 'aria'
  | 'document';

export interface A11yAuditOptions {
  readonly includeBestPractices?: boolean;
  readonly includePassed?: boolean;
  readonly includeAaaContrast?: boolean;
}

export interface A11yContrastDetail {
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number | null;
  readonly requiredRatio: number;
  readonly aaaRatio?: number;
  readonly isLargeText: boolean;
  readonly passesAA: boolean | null;
  readonly passesAAA: boolean | null;
  readonly backgroundSource: 'solid' | 'composited' | 'gradient' | 'image' | 'unknown';
  readonly disabledExempt?: boolean;
  readonly note?: string;
}

export interface A11yAffectedNode {
  readonly nodeId: string;
  readonly selector: string;
  readonly tagName: string;
  readonly label: string;
  readonly htmlSnippet: string;
  readonly failureSummary: string;
  readonly inShadowDom?: boolean;
  readonly inIframe?: boolean;
  readonly contrast?: A11yContrastDetail;
}

export interface A11yFinding {
  readonly id: string;
  readonly ruleId: string;
  readonly title: string;
  readonly status: A11yDetectionStatus;
  readonly severity: A11ySeverity;
  readonly wcagCriteria: readonly string[];
  readonly category: A11ySectionCategory;
  readonly source: A11yDetectionSource;
  readonly confidence: A11yConfidence;
  readonly description: string;
  readonly impactExplanation: string;
  readonly remediationSummary: string;
  readonly codeExample?: string;
  readonly helpUrl?: string;
  readonly nodes: readonly A11yAffectedNode[];
}

export interface A11yAuditSummary {
  readonly totalViolations: number;
  readonly criticalCount: number;
  readonly seriousCount: number;
  readonly moderateCount: number;
  readonly minorCount: number;
  readonly passedCount: number;
  readonly incompleteCount: number;
  readonly needsReviewCount: number;
  readonly automatedScore: number | null;
  readonly scoreFormulaNote: string;
}

export interface A11yManualChecklistItem {
  readonly id: string;
  readonly wcagCriterion: string;
  readonly title: string;
  readonly whyManual: string;
  readonly howToVerify: string;
}

export interface A11yAuditProgress {
  readonly stage:
    'loading-engine' | 'running-axe' | 'analyzing-contrast' | 'analyzing-structure' | 'finalizing';
  readonly message: string;
  readonly percent: number;
}

export interface A11yAuditReport {
  readonly auditedAt: string;
  readonly url: string;
  readonly pageTitle: string;
  readonly toolVersion: string;
  readonly engineName: string;
  readonly engineVersion: string;
  readonly engineLoaded: boolean;
  readonly aborted: boolean;
  readonly durationMs: number;
  readonly nodesScanned: number;
  readonly scanCapReached: boolean;
  readonly summary: A11yAuditSummary;
  readonly findings: readonly A11yFinding[];
  readonly manualChecklist: readonly A11yManualChecklistItem[];
  readonly inaccessibleAreas: readonly string[];
  readonly limitations: readonly string[];
  readonly complianceDisclaimer: string;
}
