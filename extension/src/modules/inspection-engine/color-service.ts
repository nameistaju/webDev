import type {
  ColorEntry,
  ColorExtractionResult,
  ColorRole,
  GradientEntry,
} from '@wis/shared-types';
import {
  extractColorTokens,
  extractCssCustomProperties,
  extractGradients,
  parseCssColor,
  type ParsedColor,
} from '../css-engine/index.js';
import { buildCssSelector, scanAccessibleDom } from '../dom-engine/index.js';

interface MutableColorBucket {
  readonly color: ParsedColor;
  readonly roles: Set<ColorRole>;
  count: number;
  readonly sampleSelectors: Set<string>;
}

function recordColor(
  buckets: Map<string, MutableColorBucket>,
  color: ParsedColor | null,
  role: ColorRole,
  getSelector: () => string,
): void {
  if (!color || color.a === 0) return;
  const existing = buckets.get(color.hex);
  if (existing) {
    existing.roles.add(role);
    existing.count += 1;
    if (existing.sampleSelectors.size < 4) {
      existing.sampleSelectors.add(getSelector());
    }
    return;
  }
  buckets.set(color.hex, {
    color,
    roles: new Set([role]),
    count: 1,
    sampleSelectors: new Set([getSelector()]),
  });
}

export function extractPageColors(topDocument: Document): ColorExtractionResult {
  const traversal = scanAccessibleDom(topDocument);
  const buckets = new Map<string, MutableColorBucket>();
  const gradientMap = new Map<string, { property: string; count: number }>();

  for (const { element } of traversal.nodes) {
    const computed = getComputedStyle(element);
    if (computed.display === 'none') continue;
    let cachedSelector: string | null = null;
    const getSelector = () => {
      if (cachedSelector === null) {
        cachedSelector = buildCssSelector(element, false);
      }
      return cachedSelector;
    };

    recordColor(buckets, parseCssColor(computed.color), 'text', getSelector);
    recordColor(buckets, parseCssColor(computed.backgroundColor), 'background', getSelector);

    const borderSides: Array<[string, string, string]> = [
      [computed.borderTopWidth, computed.borderTopStyle, computed.borderTopColor],
      [computed.borderRightWidth, computed.borderRightStyle, computed.borderRightColor],
      [computed.borderBottomWidth, computed.borderBottomStyle, computed.borderBottomColor],
      [computed.borderLeftWidth, computed.borderLeftStyle, computed.borderLeftColor],
    ];
    for (const [width, style, borderColor] of borderSides) {
      if (style !== 'none' && Number.parseFloat(width) > 0) {
        recordColor(buckets, parseCssColor(borderColor), 'border', getSelector);
      }
    }

    if (element instanceof SVGElement) {
      recordColor(buckets, parseCssColor(computed.fill), 'svg', getSelector);
      recordColor(buckets, parseCssColor(computed.stroke), 'svg', getSelector);
    }

    const bgImage = computed.backgroundImage;
    if (bgImage && bgImage !== 'none') {
      for (const gradient of extractGradients(bgImage)) {
        const existingGrad = gradientMap.get(gradient);
        if (existingGrad) {
          existingGrad.count += 1;
        } else {
          gradientMap.set(gradient, { property: 'background-image', count: 1 });
        }
        for (const tokenColor of extractColorTokens(gradient)) {
          recordColor(buckets, tokenColor, 'background', getSelector);
        }
      }
    }
  }

  const { customProperties, inaccessibleStylesheets } = extractCssCustomProperties(
    traversal.sameOriginDocuments,
  );

  const limitations = [...traversal.limitations];
  if (inaccessibleStylesheets.length > 0) {
    limitations.push(
      `${inaccessibleStylesheets.length} cross-origin stylesheet(s) skipped when scanning CSS custom properties.`,
    );
  }

  const colors: ColorEntry[] = Array.from(buckets.values())
    .map((bucket) => ({
      hex: bucket.color.hex,
      rgb: bucket.color.rgb,
      hsl: bucket.color.hsl,
      alpha: bucket.color.a,
      roles: Array.from(bucket.roles),
      count: bucket.count,
      sampleSelectors: Array.from(bucket.sampleSelectors),
    }))
    .sort((a, b) => b.count - a.count);

  const gradients: GradientEntry[] = Array.from(gradientMap.entries())
    .map(([value, info]) => ({
      value,
      property: info.property,
      count: info.count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    colors,
    gradients,
    customProperties,
    scannedElements: traversal.nodes.length,
    limitations,
  };
}
