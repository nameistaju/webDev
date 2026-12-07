import type { AssetOriginRelation, ExtractedAsset } from '@wis/shared-types';
import { extractCssUrlTokens, fnv1aHash, resolveAssetUrl } from './asset-normalizer.js';

export interface SanitizedSvgDetails {
  readonly markup: string;
  readonly byteSize: number;
  readonly viewBox: string | null;
  readonly svgTitle: string | null;
  readonly svgDescription: string | null;
  readonly svgColors: readonly string[];
  readonly accessibleLabel: string | null;
  readonly width: number | null;
  readonly height: number | null;
}

const DISALLOWED_SVG_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
]);

function stripControlCharsAndWhitespace(value: string): string {
  return Array.from(value)
    .filter((ch) => ch.charCodeAt(0) > 32 && ch.charCodeAt(0) !== 127)
    .join('')
    .toLowerCase();
}

function isDisallowedSvgElement(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (DISALLOWED_SVG_TAGS.has(tag)) return true;
  if (tag === 'set' || tag === 'animate' || tag === 'animatetransform' || tag === 'animatemotion') {
    const targetAttr = (el.getAttribute('attributeName') ?? '').trim().toLowerCase();
    if (targetAttr.startsWith('on') || targetAttr === 'href' || targetAttr === 'xlink:href') {
      return true;
    }
  }
  return false;
}

function parseSvgPixelLength(raw: string | null): number | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:px)?$/i);
  if (!match?.[1]) return null;
  const num = Number.parseFloat(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : null;
}

function stripUnsafeSvgAttributes(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    const compactVal = stripControlCharsAndWhitespace(attr.value);
    if (name.startsWith('on')) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (
      (name === 'href' || name === 'xlink:href') &&
      (compactVal.startsWith('javascript:') ||
        compactVal.startsWith('vbscript:') ||
        compactVal.includes('data:text/html') ||
        compactVal.includes('data:application/xhtml'))
    ) {
      el.removeAttribute(attr.name);
    }
  }
}

export function sanitizeInlineSvg(svg: SVGElement): SanitizedSvgDetails {
  const clone = svg.cloneNode(true) as SVGElement;
  if (!clone.getAttribute('xmlns')) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }

  const walk = (node: Element): void => {
    stripUnsafeSvgAttributes(node);
    for (const child of Array.from(node.children)) {
      if (isDisallowedSvgElement(child)) {
        child.remove();
      } else {
        walk(child);
      }
    }
  };
  walk(clone);

  let markup: string;
  try {
    markup = new XMLSerializer().serializeToString(clone);
  } catch {
    markup = '';
  }

  const viewBox = svg.getAttribute('viewBox')?.trim() || null;
  const titleEl = Array.from(svg.children).find((c) => c.tagName.toLowerCase() === 'title');
  const descEl = Array.from(svg.children).find((c) => c.tagName.toLowerCase() === 'desc');
  const svgTitle = titleEl?.textContent?.trim() || null;
  const svgDescription = descEl?.textContent?.trim() || null;
  const accessibleLabel =
    svg.getAttribute('aria-label')?.trim() || svg.getAttribute('title')?.trim() || svgTitle;

  const colorSet = new Set<string>();
  const collectColor = (rawColor: string | null | undefined) => {
    if (!rawColor) return;
    const trimmed = rawColor.trim();
    const lower = trimmed.toLowerCase();
    if (
      !trimmed ||
      lower === 'none' ||
      lower === 'transparent' ||
      lower === 'currentcolor' ||
      lower === 'inherit' ||
      lower.startsWith('url(')
    ) {
      return;
    }
    if (colorSet.size < 16) {
      colorSet.add(trimmed);
    }
  };
  collectColor(clone.getAttribute('fill'));
  collectColor(clone.getAttribute('stroke'));
  for (const child of Array.from(clone.querySelectorAll('*'))) {
    collectColor(child.getAttribute('fill'));
    collectColor(child.getAttribute('stroke'));
  }

  const attrW = parseSvgPixelLength(svg.getAttribute('width'));
  const attrH = parseSvgPixelLength(svg.getAttribute('height'));
  let vbW: number | null = null;
  let vbH: number | null = null;
  if (viewBox) {
    const parts = viewBox.split(/[\s,]+/).map((n) => Number.parseFloat(n));
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3])) {
      vbW = parts[2]!;
      vbH = parts[3]!;
    }
  }

  const width = attrW ?? (vbW && vbW > 0 ? Math.round(vbW) : null);
  const height = attrH ?? (vbH && vbH > 0 ? Math.round(vbH) : null);
  const byteSize = markup ? new TextEncoder().encode(markup).byteLength : 0;

  return {
    markup,
    byteSize,
    viewBox,
    svgTitle,
    svgDescription,
    svgColors: Array.from(colorSet),
    accessibleLabel: accessibleLabel || null,
    width,
    height,
  };
}

export function buildResourceTimingSizeMap(win: Window | null): ReadonlyMap<string, number> {
  const sizes = new Map<string, number>();
  if (!win || !win.performance || typeof win.performance.getEntriesByType !== 'function') {
    return sizes;
  }
  try {
    const entries = win.performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const entry of entries) {
      const size =
        entry.decodedBodySize > 0
          ? entry.decodedBodySize
          : entry.encodedBodySize > 0
            ? entry.encodedBodySize
            : 0;
      if (size > 0 && entry.name) {
        sizes.set(entry.name, size);
      }
    }
  } catch {
    // Performance entries unavailable
  }
  return sizes;
}

function inferFontFormat(srcSegment: string, ext: string | null): string | undefined {
  const match = srcSegment.match(/format\(["']?([^"')]+)["']?\)/i);
  if (match?.[1]) return match[1].trim().toLowerCase();
  return ext ?? undefined;
}

function splitTopLevelCommas(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inQuote: string | null = null;
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (inQuote) {
      if (ch === inQuote && input[i - 1] !== '\\') inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ',' && depth === 0) {
      out.push(input.slice(start, i));
      start = i + 1;
    }
  }
  out.push(input.slice(start));
  return out;
}

function asFontFaceRule(rule: CSSRule): CSSFontFaceRule | null {
  if (typeof CSSFontFaceRule !== 'undefined' && rule instanceof CSSFontFaceRule) {
    return rule;
  }
  if (
    (rule.constructor?.name === 'CSSFontFaceRule' ||
      (rule as { readonly type?: number }).type === 5) &&
    'style' in rule
  ) {
    return rule as CSSFontFaceRule;
  }
  return null;
}

function findFontFaceSrcFromOwnerText(ownerText: string, family: string): string {
  const noComments = ownerText.replace(/\/\*[\s\S]*?\*\//g, '');
  const blockRegex = /@font-face\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(noComments)) !== null) {
    const body = match[1] ?? '';
    const famMatch = body
      .match(/font-family\s*:\s*([^;]+)/i)?.[1]
      ?.replace(/^["']|["']$/g, '')
      .trim();
    if (famMatch && famMatch.toLowerCase() === family.toLowerCase()) {
      const srcMatch = body.match(/src\s*:\s*([^;]+)/i)?.[1]?.trim();
      if (srcMatch) return srcMatch;
    }
  }
  return '';
}

function collectFontFaceRulesFromList(
  rules: CSSRuleList,
  sheetHref: string | null,
  ownerText: string | null,
  baseUrl: string,
  pageOrigin: string,
  extractedAt: number,
  resourceSizes: ReadonlyMap<string, number>,
  loadedFamilies: ReadonlyMap<string, string>,
  out: ExtractedAsset[],
): void {
  for (const rule of Array.from(rules)) {
    const ffRule = asFontFaceRule(rule);
    if (ffRule) {
      const cssDecl = ffRule.style;
      let familyRaw = cssDecl.getPropertyValue('font-family').trim();
      if (!familyRaw && ffRule.cssText) {
        familyRaw = ffRule.cssText.match(/font-family\s*:\s*([^;]+)/i)?.[1]?.trim() ?? '';
      }
      const family = familyRaw.replace(/^["']|["']$/g, '') || 'custom-font';
      const weight =
        cssDecl.getPropertyValue('font-weight').trim() ||
        ffRule.cssText?.match(/font-weight\s*:\s*([^;]+)/i)?.[1]?.trim() ||
        'normal';
      const style =
        cssDecl.getPropertyValue('font-style').trim() ||
        ffRule.cssText?.match(/font-style\s*:\s*([^;]+)/i)?.[1]?.trim() ||
        'normal';
      const srcVal =
        cssDecl.getPropertyValue('src') ||
        ffRule.cssText?.match(/src\s*:\s*([^;]+)/i)?.[1]?.trim() ||
        (ownerText ? findFontFaceSrcFromOwnerText(ownerText, family) : '') ||
        '';
      const loadStatus = loadedFamilies.get(family.toLowerCase());

      const segments = splitTopLevelCommas(srcVal);
      for (const seg of segments) {
        for (const rawUrl of extractCssUrlTokens(seg)) {
          const normalized = resolveAssetUrl(rawUrl, sheetHref ?? baseUrl, pageOrigin);
          if (!normalized) continue;
          const format = inferFontFormat(seg, normalized.extension);
          const timingSize = resourceSizes.get(normalized.resolvedUrl) ?? null;
          out.push({
            id: `font-${fnv1aHash(`${family}|${weight}|${style}|${normalized.dedupKey}`)}`,
            category: 'font',
            subtype: 'font-face',
            originalUrl: normalized.originalUrl,
            resolvedUrl: normalized.resolvedUrl,
            filename: normalized.filename,
            extension: normalized.extension,
            mimeType: normalized.mimeType,
            naturalDimensions: null,
            renderedDimensions: null,
            byteSize: normalized.byteSize ?? timingSize,
            altOrLabel: `${family} (${weight} ${style})`,
            sourceElement: {
              tagName: '@font-face',
              selector: sheetHref ?? 'inline <style>',
              inShadowDom: false,
              inIframe: false,
            },
            occurrences: 1,
            extractedAt,
            status: loadStatus === 'loaded' ? 'loaded' : 'metadata-only',
            originRelation: normalized.originRelation,
            metadata: {
              fontFamily: family,
              fontWeight: weight,
              fontStyle: style,
              ...(format ? { fontFormat: format } : {}),
              ...(loadStatus ? { fontLoadStatus: loadStatus } : {}),
            },
          });
        }
      }
    } else if ('cssRules' in rule) {
      try {
        collectFontFaceRulesFromList(
          (rule as CSSGroupingRule).cssRules,
          sheetHref,
          ownerText,
          baseUrl,
          pageOrigin,
          extractedAt,
          resourceSizes,
          loadedFamilies,
          out,
        );
      } catch {
        // Nested rule inaccessible
      }
    }
  }
}

export function extractFontsFromDocuments(
  documents: readonly Document[],
  pageOrigin: string,
  extractedAt: number,
  resourceSizes: ReadonlyMap<string, number>,
): {
  readonly assets: readonly ExtractedAsset[];
  readonly inaccessibleStylesheets: readonly string[];
} {
  const assets: ExtractedAsset[] = [];
  const inaccessibleStylesheets = new Set<string>();

  for (const doc of documents) {
    const baseUrl = doc.baseURI || 'http://localhost/';
    const loadedFamilies = new Map<string, string>();
    const fontSet = (doc as Document & { fonts?: Iterable<FontFace> }).fonts;
    if (fontSet) {
      try {
        for (const face of fontSet) {
          const cleanFamily = face.family.replace(/^["']|["']$/g, '').toLowerCase();
          if (cleanFamily) {
            const existing = loadedFamilies.get(cleanFamily);
            if (face.status === 'loaded' || !existing) {
              loadedFamilies.set(cleanFamily, face.status);
            }
          }
        }
      } catch {
        // Ignore FontFaceSet read failures
      }
    }

    for (const sheet of Array.from(doc.styleSheets)) {
      const sheetHref = sheet.href ?? null;
      const ownerText =
        !sheetHref && sheet.ownerNode && sheet.ownerNode.textContent
          ? sheet.ownerNode.textContent
          : null;
      try {
        const rules = sheet.cssRules;
        collectFontFaceRulesFromList(
          rules,
          sheetHref,
          ownerText,
          baseUrl,
          pageOrigin,
          extractedAt,
          resourceSizes,
          loadedFamilies,
          assets,
        );
      } catch {
        inaccessibleStylesheets.add(sheetHref ?? 'stylesheet (CORS restricted)');
      }
    }
  }

  return {
    assets,
    inaccessibleStylesheets: Array.from(inaccessibleStylesheets),
  };
}

export function safeOriginRelationLabel(relation: AssetOriginRelation): string {
  switch (relation) {
    case 'same-origin':
      return 'Same Origin';
    case 'cross-origin':
      return 'Cross Origin';
    case 'data':
      return 'Data URI';
    case 'blob':
      return 'Blob URL';
    case 'inline':
      return 'Inline SVG';
  }
}
