export type CloneScope = 'current-page' | 'selected-pages' | 'site-crawl';

export type CloneOutputTarget = 'react-vite-ts';

export type CloneWaitStrategy = 'networkidle' | 'load';

export type CloneJobStatus =
  | 'queued'
  | 'validating-url'
  | 'discovering'
  | 'extracting'
  | 'collecting-assets'
  | 'reconstructing'
  | 'verifying-visual'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface CompanionConfig {
  readonly port: number;
  readonly token: string;
  readonly outputDir: string;
  readonly allowPrivateNetworks: boolean;
}

export interface CompanionHealthInfo {
  readonly ok: boolean;
  readonly version: string;
  readonly playwrightReady: boolean;
  readonly approvedRootDir: string;
  readonly activeJobs: number;
}

export interface CloneViewportSpec {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

export interface CloneDiscoverRequest {
  readonly url: string;
  readonly maxPages: number;
  readonly maxDepth: number;
  readonly includeExternalAssets?: boolean;
  readonly waitStrategy?: CloneWaitStrategy;
  readonly sameOriginOnly?: boolean;
  readonly includePatterns?: readonly string[];
  readonly excludePatterns?: readonly string[];
  readonly allowPrivateNetworks?: boolean;
}

export interface DiscoveredPageSummary {
  readonly url: string;
  readonly normalizedUrl: string;
  readonly routePath: string;
  readonly title: string;
  readonly depth: number;
  readonly canonicalUrl?: string;
  readonly isNavLink: boolean;
  readonly status: 'pending' | 'included' | 'skipped' | 'completed' | 'failed';
  readonly reason?: string;
  readonly httpStatus?: number;
}

export interface CloneDiscoverResult {
  readonly inputUrl: string;
  readonly finalUrl: string;
  readonly pages: readonly DiscoveredPageSummary[];
  readonly warnings: readonly string[];
}

export interface CloneStartRequest {
  readonly url: string;
  readonly scope: CloneScope;
  readonly maxPages: number;
  readonly maxDepth: number;
  readonly selectedUrls?: readonly string[];
  readonly outputTarget: CloneOutputTarget;
  readonly outputDir?: string;
  readonly waitStrategy?: CloneWaitStrategy;
  readonly includeExternalAssets?: boolean;
  readonly sameOriginOnly?: boolean;
  readonly includePatterns?: readonly string[];
  readonly excludePatterns?: readonly string[];
  readonly collectAssets?: boolean;
  readonly captureScreenshots?: boolean;
  readonly allowPrivateNetworks?: boolean;
  readonly projectName?: string;
}

export interface ClonedAssetItem {
  readonly id: string;
  readonly sourceUrl: string;
  readonly localPath: string | null;
  readonly category: 'image' | 'svg' | 'font' | 'icon' | 'background' | 'media' | 'other';
  readonly mimeType: string | null;
  readonly byteSize: number;
  readonly width?: number;
  readonly height?: number;
  readonly status: 'downloaded' | 'inline' | 'blocked' | 'failed' | 'remote-reference';
  readonly reason?: string;
}

export interface ExtractedFormFieldIR {
  readonly tag: 'input' | 'textarea' | 'select' | 'button';
  readonly type: string;
  readonly name: string;
  readonly label: string;
  readonly placeholder: string;
}

export interface ExtractedButtonIR {
  readonly label: string;
  readonly href: string | null;
  readonly variant: 'primary' | 'secondary' | 'ghost';
  readonly backgroundColor: string;
  readonly textColor: string;
  readonly borderRadius: string;
  readonly border: string;
}

export interface ExtractedMediaIR {
  readonly kind: 'image' | 'svg' | 'video';
  readonly src: string | null;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly inlineSvg?: string;
  readonly objectFit?: string;
}

export interface ExtractedCardIR {
  readonly heading: string;
  readonly body: string;
  readonly media: ExtractedMediaIR | null;
  readonly ctaLabel: string | null;
  readonly ctaHref: string | null;
}

export type InteractiveKind = 'dropdown' | 'tabs' | 'accordion' | 'nav-toggle' | 'form';

export interface ExtractedInteractiveBlockIR {
  readonly kind: InteractiveKind;
  readonly label: string;
  readonly items: readonly { readonly title: string; readonly content: string }[];
  readonly reconstructed: boolean;
  readonly note?: string;
}

export interface ExtractedSectionIR {
  readonly id: string;
  readonly semanticTag: 'header' | 'nav' | 'main' | 'section' | 'article' | 'aside' | 'footer';
  readonly role: 'hero' | 'grid' | 'split' | 'content' | 'form' | 'nav' | 'footer';
  readonly heading: string;
  readonly subheading: string;
  readonly paragraphs: readonly string[];
  readonly listItems: readonly string[];
  readonly buttons: readonly ExtractedButtonIR[];
  readonly media: readonly ExtractedMediaIR[];
  readonly cards: readonly ExtractedCardIR[];
  readonly formFields: readonly ExtractedFormFieldIR[];
  readonly interactiveBlocks: readonly ExtractedInteractiveBlockIR[];
  readonly layout: {
    readonly display: 'flex' | 'grid' | 'block';
    readonly direction: 'row' | 'column';
    readonly columns: number;
    readonly gap: string;
    readonly padding: string;
    readonly maxWidth: string;
    readonly backgroundColor: string;
    readonly backgroundImage: string;
    readonly textColor: string;
    readonly borderRadius: string;
    readonly boxShadow: string;
    readonly border: string;
  };
  readonly typography: {
    readonly headingFont: string;
    readonly bodyFont: string;
    readonly headingSize: string;
    readonly bodySize: string;
    readonly lineHeight: string;
  };
}

export interface ExtractedNavLinkIR {
  readonly label: string;
  readonly href: string;
  readonly targetRoute: string | null;
  readonly isExternal: boolean;
}

export interface ExtractedPageIR {
  readonly url: string;
  readonly normalizedUrl: string;
  readonly routePath: string;
  readonly pageSlug: string;
  readonly componentName: string;
  readonly title: string;
  readonly description: string;
  readonly depth: number;
  readonly canonicalUrl?: string;
  readonly themeBackground: string;
  readonly themeText: string;
  readonly accentColor: string;
  readonly fontFamilies: readonly string[];
  readonly cssVariables: readonly { readonly name: string; readonly value: string }[];
  readonly mediaQueries: readonly string[];
  readonly navLinks: readonly ExtractedNavLinkIR[];
  readonly footerLinks: readonly ExtractedNavLinkIR[];
  readonly footerText: string;
  readonly sections: readonly ExtractedSectionIR[];
  readonly assets: readonly ClonedAssetItem[];
  readonly unsupportedBehaviors: readonly string[];
  readonly warnings: readonly string[];
  readonly desktopScreenshotDataUrl?: string;
  readonly mobileScreenshotDataUrl?: string;
}

export interface ViewportFidelityComparison {
  readonly viewportName: string;
  readonly width: number;
  readonly height: number;
  readonly originalWidth: number;
  readonly originalHeight: number;
  readonly reconstructedWidth: number;
  readonly reconstructedHeight: number;
  readonly pixelDiffPercentage: number | null;
  readonly changedPixels: number | null;
  readonly correctionPassApplied: boolean;
  readonly originalScreenshotDataUrl?: string;
  readonly reconstructedScreenshotDataUrl?: string;
  readonly diffScreenshotDataUrl?: string;
}

export interface VisualFidelityReport {
  readonly desktop?: ViewportFidelityComparison;
  readonly mobile?: ViewportFidelityComparison;
  readonly majorMismatches: readonly string[];
  readonly missingAssets: readonly string[];
  readonly missingSections: readonly string[];
  readonly responsiveDifferences: readonly string[];
  readonly unsupportedBehaviors: readonly string[];
  readonly honestyNote: string;
}

export interface GeneratedProjectFileEntry {
  readonly relativePath: string;
  readonly language: 'tsx' | 'ts' | 'css' | 'html' | 'json' | 'md';
  readonly byteSize: number;
  readonly content: string;
}

export interface CloneReport {
  readonly generatedAt: string;
  readonly inputUrl: string;
  readonly finalUrl: string;
  readonly mode: 'companion' | 'extension-fallback';
  readonly outputTarget: CloneOutputTarget;
  readonly scope: CloneScope;
  readonly legalNotice: string;
  readonly pagesAttempted: number;
  readonly pagesSucceeded: number;
  readonly pagesFailed: number;
  readonly assetsDownloaded: number;
  readonly assetsBlockedOrFailed: number;
  readonly reconstructedInteractions: readonly string[];
  readonly unsupportedBehaviors: readonly string[];
  readonly limitations: readonly string[];
  readonly fidelity: VisualFidelityReport;
}

export interface CloneJobSnapshot {
  readonly jobId: string;
  readonly mode: 'companion' | 'extension-fallback';
  readonly status: CloneJobStatus;
  readonly stageMessage: string;
  readonly inputUrl: string;
  readonly finalUrl: string;
  readonly currentUrl: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly pagesDiscovered: number;
  readonly pagesProcessed: number;
  readonly pagesSucceeded: number;
  readonly pagesFailed: number;
  readonly assetsCollected: number;
  readonly assetsFailed: number;
  readonly outputDirectory: string | null;
  readonly previewUrl: string | null;
  readonly standalonePreviewHtml?: string;
  readonly zipAvailable: boolean;
  readonly canRetryFailedPages: boolean;
  readonly pages: readonly DiscoveredPageSummary[];
  readonly assets: readonly ClonedAssetItem[];
  readonly files: readonly GeneratedProjectFileEntry[];
  readonly report: CloneReport | null;
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
}
