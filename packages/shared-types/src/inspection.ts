export interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SideBox {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface BoxModelSnapshot {
  readonly content: RectBox;
  readonly padding: SideBox;
  readonly border: SideBox;
  readonly margin: SideBox;
  readonly boxSizing: string;
}

export interface BreadcrumbItem {
  readonly nodeId: string;
  readonly label: string;
  readonly selector: string;
  readonly depth: number;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
}

export interface DeclaredRuleMatch {
  readonly selector: string;
  readonly source: string;
  readonly origin: 'inline' | 'stylesheet';
  readonly declarations: Readonly<Record<string, string>>;
}

export interface CategorizedCss {
  readonly layout: Readonly<Record<string, string>>;
  readonly box: Readonly<Record<string, string>>;
  readonly visual: Readonly<Record<string, string>>;
  readonly flexGrid: Readonly<Record<string, string>>;
  readonly motion: Readonly<Record<string, string>>;
  readonly allComputed: Readonly<Record<string, string>>;
  readonly declaredRules: readonly DeclaredRuleMatch[];
  readonly inaccessibleStylesheets: readonly string[];
}

export interface ElementInspection {
  readonly nodeId: string;
  readonly tagName: string;
  readonly elementId: string | null;
  readonly classes: readonly string[];
  readonly selector: string;
  readonly xpath: string;
  readonly outerHTML: string;
  readonly outerHTMLPreview: string;
  readonly rect: RectBox;
  readonly boxModel: BoxModelSnapshot;
  readonly isHidden: boolean;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
  readonly breadcrumbs: readonly BreadcrumbItem[];
  readonly parent: BreadcrumbItem | null;
  readonly children: readonly BreadcrumbItem[];
  readonly css: CategorizedCss;
  readonly limitations: readonly string[];
}

export type ColorRole = 'text' | 'background' | 'border' | 'svg';

export interface ColorEntry {
  readonly hex: string;
  readonly rgb: string;
  readonly hsl: string;
  readonly alpha: number;
  readonly roles: readonly ColorRole[];
  readonly count: number;
  readonly sampleSelectors: readonly string[];
}

export interface GradientEntry {
  readonly value: string;
  readonly property: string;
  readonly count: number;
}

export interface CssCustomPropertyEntry {
  readonly name: string;
  readonly value: string;
  readonly resolvedHex: string | null;
  readonly scope: string;
}

export interface ColorExtractionResult {
  readonly colors: readonly ColorEntry[];
  readonly gradients: readonly GradientEntry[];
  readonly customProperties: readonly CssCustomPropertyEntry[];
  readonly scannedElements: number;
  readonly limitations: readonly string[];
}

export interface TypographyCombination {
  readonly key: string;
  readonly fontFamily: string;
  readonly fontSize: string;
  readonly fontWeight: string;
  readonly lineHeight: string;
  readonly letterSpacing: string;
  readonly textTransform: string;
  readonly textDecoration: string;
  readonly textAlign: string;
  readonly colorHex: string;
  readonly colorCss: string;
  readonly count: number;
  readonly sampleTags: readonly string[];
}

export interface FontFamilyUsage {
  readonly family: string;
  readonly count: number;
}

export interface TypographyExtractionResult {
  readonly combinations: readonly TypographyCombination[];
  readonly families: readonly FontFamilyUsage[];
  readonly scannedElements: number;
  readonly limitations: readonly string[];
}

export interface ElementPositionInfo {
  readonly position: string;
  readonly top: string;
  readonly right: string;
  readonly bottom: string;
  readonly left: string;
  readonly zIndex: string;
  readonly display: string;
  readonly rowGap: string;
  readonly columnGap: string;
}

export interface DistanceMeasurement {
  readonly horizontalGap: number;
  readonly verticalGap: number;
  readonly centerDx: number;
  readonly centerDy: number;
  readonly leftDelta: number;
  readonly topDelta: number;
  readonly rightDelta: number;
  readonly bottomDelta: number;
}

export interface MeasurementSnapshot {
  readonly primary: {
    readonly nodeId: string;
    readonly label: string;
    readonly rect: RectBox;
    readonly boxModel: BoxModelSnapshot;
    readonly positioning: ElementPositionInfo;
  } | null;
  readonly target: {
    readonly nodeId: string;
    readonly label: string;
    readonly rect: RectBox;
  } | null;
  readonly distance: DistanceMeasurement | null;
}

export interface DomLayerNode {
  readonly nodeId: string;
  readonly parentNodeId: string | null;
  readonly tagName: string;
  readonly elementId: string | null;
  readonly classes: readonly string[];
  readonly selector: string;
  readonly textPreview: string;
  readonly depth: number;
  readonly childIds: readonly string[];
  readonly isHidden: boolean;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
  readonly isCanvas: boolean;
  readonly isSvg: boolean;
}

export interface DomTreeSnapshot {
  readonly rootIds: readonly string[];
  readonly nodes: Readonly<Record<string, DomLayerNode>>;
  readonly totalNodes: number;
  readonly limitations: readonly string[];
}

export interface LayoutContainerInfo {
  readonly nodeId: string;
  readonly label: string;
  readonly selector: string;
  readonly kind: 'flex' | 'grid';
  readonly rect: RectBox;
  readonly direction: string;
  readonly alignItems: string;
  readonly justifyContent: string;
  readonly wrap: string;
  readonly rowGap: string;
  readonly columnGap: string;
  readonly gridTemplateColumns: string;
  readonly gridTemplateRows: string;
  readonly gridTemplateAreas: readonly string[];
  readonly childRects: readonly RectBox[];
}

export interface LayoutScanResult {
  readonly containers: readonly LayoutContainerInfo[];
  readonly limitations: readonly string[];
}

export interface HoverHighlightState {
  readonly nodeId: string | null;
  readonly label: string;
  readonly rect: RectBox | null;
  readonly boxModel: BoxModelSnapshot | null;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
}
