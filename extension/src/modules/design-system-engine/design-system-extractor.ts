import type { DesignSystemScanProgress, DesignSystemSnapshot } from '@wis/shared-types';
import { buildCssSelector, scanAccessibleDom, type DomNodeRegistry } from '../dom-engine/index.js';
import { ColorSystemCollector } from './color-system.js';
import { ComponentPatternDetector } from './component-detector.js';
import { collectStylesheetDesignSignals } from './provenance.js';
import { SpacingLayoutCollector } from './spacing-layout-system.js';
import { TypographySystemCollector } from './typography-system.js';

export interface DesignSystemScanOptions {
  readonly signal?: AbortSignal;
  readonly batchSize?: number;
  readonly maxNodes?: number;
  readonly onProgress?: (progress: DesignSystemScanProgress) => void;
}

function yieldToNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Design system scan aborted', 'AbortError');
  }
}

export async function scanDesignSystem(
  topDocument: Document,
  registry: DomNodeRegistry,
  options: DesignSystemScanOptions = {},
): Promise<DesignSystemSnapshot> {
  throwIfAborted(options.signal);

  const maxNodes = options.maxNodes ?? 2500;
  const batchSize = Math.max(40, options.batchSize ?? 160);
  const traversal = scanAccessibleDom(topDocument, maxNodes);

  const pageUrl = topDocument.location?.href || topDocument.URL || 'http://localhost/';
  let pageOrigin = 'http://localhost';
  let pageDomain = 'localhost';
  try {
    const parsedUrl = new URL(pageUrl);
    if (parsedUrl.origin !== 'null') {
      pageOrigin = parsedUrl.origin;
    }
    pageDomain = parsedUrl.hostname || parsedUrl.host || 'local';
  } catch {
    // Fallback for opaque URLs
  }

  const signals = collectStylesheetDesignSignals(
    topDocument,
    traversal.sameOriginDocuments,
    pageOrigin,
  );

  const colorCollector = new ColorSystemCollector();
  const typographyCollector = new TypographySystemCollector();
  const spacingCollector = new SpacingLayoutCollector();
  const componentDetector = new ComponentPatternDetector();

  const totalNodes = traversal.nodes.length;
  let scannedNodes = 0;

  for (let i = 0; i < totalNodes; i += 1) {
    throwIfAborted(options.signal);
    const { element } = traversal.nodes[i]!;
    scannedNodes += 1;

    const computed = getComputedStyle(element);
    if (computed.display !== 'none') {
      let cachedSelector: string | null = null;
      const getSelector = () => {
        if (cachedSelector === null) {
          cachedSelector = buildCssSelector(element, false);
        }
        return cachedSelector;
      };

      colorCollector.recordElement(element, computed, getSelector);
      typographyCollector.recordElement(element, computed, getSelector);
      spacingCollector.recordElement(element, computed, getSelector);
      componentDetector.recordElement(element, computed, getSelector, registry);
    }

    if (scannedNodes % batchSize === 0 && scannedNodes < totalNodes) {
      options.onProgress?.({ scannedNodes, totalNodes });
      await yieldToNextFrame();
    }
  }

  options.onProgress?.({ scannedNodes: totalNodes, totalNodes });

  const limitations = [...traversal.limitations];
  if (signals.inaccessibleStylesheets.length > 0) {
    limitations.push(
      `${signals.inaccessibleStylesheets.length} cross-origin or restricted stylesheet(s) could not be read due to browser Same-Origin Policy.`,
    );
  }

  const colors = colorCollector.build(signals);
  const typography = typographyCollector.build(signals);
  const spacingLayout = spacingCollector.build(signals);
  const components = componentDetector.build();

  const hasExplicitTokens = signals.customProperties.length > 0;
  const isIncomplete = limitations.length > 0;
  const assessmentNote = hasExplicitTokens
    ? `Detected ${signals.customProperties.length} declared CSS custom property definition(s) alongside computed DOM/CSS observations. Semantic roles, scales, and component groupings remain inferred heuristics.`
    : 'No declared CSS custom properties (--tokens) were found in accessible stylesheets; extracted values represent observed computed/stylesheet values rather than proof of a formal design token system.';

  const win = topDocument.defaultView;
  const viewport = {
    width: win?.innerWidth ?? 0,
    height: win?.innerHeight ?? 0,
  };

  return {
    pageTitle: topDocument.title?.trim() || pageDomain,
    pageUrl,
    pageDomain,
    extractedAt: Date.now(),
    viewport,
    status: 'completed',
    scannedNodes,
    totalStylesheets: signals.totalStylesheets,
    inaccessibleStylesheets: signals.inaccessibleStylesheets,
    isIncomplete,
    limitations,
    assessmentNote,
    colors,
    typography,
    spacingLayout,
    components,
    customProperties: signals.customProperties,
    breakpoints: signals.breakpoints,
  };
}
