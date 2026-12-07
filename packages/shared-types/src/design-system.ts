import type { CssCustomPropertyEntry } from './inspection.js';

export type TokenProvenanceKind =
  'custom-property' | 'declared-stylesheet' | 'computed-style' | 'inferred';

export interface TokenProvenance {
  readonly kind: TokenProvenanceKind;
  readonly confirmed: boolean;
  readonly detail: string;
  readonly sourceLabel?: string;
}

export type SemanticColorRole =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'surface-background'
  | 'text-muted'
  | 'border-stroke'
  | 'other';

export interface DesignSystemColorToken {
  readonly id: string;
  readonly hex: string;
  readonly rgb: string;
  readonly hsl: string;
  readonly alpha: number;
  readonly count: number;
  readonly roles: readonly ('text' | 'background' | 'border' | 'svg')[];
  readonly semanticRole: SemanticColorRole;
  readonly semanticProvenance: TokenProvenance;
  readonly extractionProvenance: TokenProvenance;
  readonly cssVarNames: readonly string[];
  readonly similarGroupKey: string;
  readonly sampleSelectors: readonly string[];
}

export interface DesignSystemColorCluster {
  readonly groupKey: string;
  readonly label: string;
  readonly colors: readonly DesignSystemColorToken[];
  readonly totalCount: number;
}

export interface DesignSystemGradientToken {
  readonly id: string;
  readonly value: string;
  readonly property: string;
  readonly count: number;
  readonly sampleSelectors: readonly string[];
  readonly provenance: TokenProvenance;
}

export interface DesignSystemColorSystem {
  readonly tokens: readonly DesignSystemColorToken[];
  readonly clusters: readonly DesignSystemColorCluster[];
  readonly gradients: readonly DesignSystemGradientToken[];
  readonly bySemanticRole: {
    readonly primary: readonly DesignSystemColorToken[];
    readonly secondary: readonly DesignSystemColorToken[];
    readonly accent: readonly DesignSystemColorToken[];
    readonly surfaceBackground: readonly DesignSystemColorToken[];
    readonly textMuted: readonly DesignSystemColorToken[];
    readonly borderStroke: readonly DesignSystemColorToken[];
  };
}

export interface DesignSystemFontFamilyInfo {
  readonly family: string;
  readonly declaredInStylesheet: boolean;
  readonly observedInComputed: boolean;
  readonly documentFontStatus: 'loaded' | 'unloaded' | 'loading' | 'unconfirmed';
  readonly weights: readonly string[];
  readonly styles: readonly string[];
  readonly sourceUrls: readonly string[];
  readonly usageCount: number;
  readonly provenance: TokenProvenance;
}

export type TypographyHierarchyRole =
  'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'body' | 'caption' | 'code' | 'control';

export interface DesignSystemTypeStyle {
  readonly id: string;
  readonly role: TypographyHierarchyRole;
  readonly fontFamily: string;
  readonly fontSize: string;
  readonly fontSizePx: number;
  readonly fontWeight: string;
  readonly lineHeight: string;
  readonly letterSpacing: string;
  readonly textTransform: string;
  readonly colorHex: string;
  readonly sampleText: string;
  readonly count: number;
  readonly sampleTags: readonly string[];
  readonly sampleSelectors: readonly string[];
  readonly provenance: TokenProvenance;
  readonly roleProvenance: TokenProvenance;
}

export interface DesignSystemTypographySystem {
  readonly families: readonly DesignSystemFontFamilyInfo[];
  readonly hierarchy: readonly DesignSystemTypeStyle[];
}

export interface DesignSystemScaleToken {
  readonly id: string;
  readonly value: string;
  readonly normalizedPx: number | null;
  readonly count: number;
  readonly cssVarNames: readonly string[];
  readonly sampleSelectors: readonly string[];
  readonly provenance: TokenProvenance;
}

export interface DesignSystemLayoutPattern {
  readonly id: string;
  readonly kind: 'flex' | 'grid';
  readonly signature: string;
  readonly summary: string;
  readonly count: number;
  readonly sampleSelectors: readonly string[];
  readonly provenance: TokenProvenance;
}

export interface DesignSystemSpacingLayoutSystem {
  readonly padding: readonly DesignSystemScaleToken[];
  readonly margin: readonly DesignSystemScaleToken[];
  readonly gaps: readonly DesignSystemScaleToken[];
  readonly containerWidths: readonly DesignSystemScaleToken[];
  readonly borderRadii: readonly DesignSystemScaleToken[];
  readonly borders: readonly DesignSystemScaleToken[];
  readonly shadows: readonly DesignSystemScaleToken[];
  readonly flexPatterns: readonly DesignSystemLayoutPattern[];
  readonly gridPatterns: readonly DesignSystemLayoutPattern[];
  readonly hasFormalSpacingScale: boolean;
  readonly spacingBaseUnitPx: number | null;
  readonly scaleAssessmentNote: string;
}

export type ComponentPatternKind =
  'button' | 'card' | 'navigation' | 'form-control' | 'badge' | 'container' | 'header' | 'footer';

export interface ComponentPatternExample {
  readonly nodeId: string;
  readonly selector: string;
  readonly tagName: string;
  readonly textPreview: string;
  readonly summaryStyles: Readonly<Record<string, string>>;
}

export interface DesignSystemComponentPattern {
  readonly id: string;
  readonly kind: ComponentPatternKind;
  readonly label: string;
  readonly signature: string;
  readonly count: number;
  readonly styleSummary: Readonly<Record<string, string>>;
  readonly examples: readonly ComponentPatternExample[];
  readonly provenance: TokenProvenance;
  readonly implementationDisclaimer: string;
}

export interface ResponsiveBreakpointEntry {
  readonly id: string;
  readonly condition: string;
  readonly minWidthPx: number | null;
  readonly maxWidthPx: number | null;
  readonly ruleCount: number;
  readonly sourceLabel: string;
  readonly provenance: TokenProvenance;
}

export interface DesignSystemCustomPropertyToken extends CssCustomPropertyEntry {
  readonly category: 'color' | 'length' | 'shadow' | 'font' | 'other';
  readonly provenance: TokenProvenance;
}

export interface DesignSystemScanProgress {
  readonly scannedNodes: number;
  readonly totalNodes: number;
}

export interface DesignSystemSnapshot {
  readonly pageTitle: string;
  readonly pageUrl: string;
  readonly pageDomain: string;
  readonly extractedAt: number;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly status: 'completed' | 'cancelled';
  readonly scannedNodes: number;
  readonly totalStylesheets: number;
  readonly inaccessibleStylesheets: readonly string[];
  readonly isIncomplete: boolean;
  readonly limitations: readonly string[];
  readonly assessmentNote: string;
  readonly colors: DesignSystemColorSystem;
  readonly typography: DesignSystemTypographySystem;
  readonly spacingLayout: DesignSystemSpacingLayoutSystem;
  readonly components: readonly DesignSystemComponentPattern[];
  readonly customProperties: readonly DesignSystemCustomPropertyToken[];
  readonly breakpoints: readonly ResponsiveBreakpointEntry[];
}
