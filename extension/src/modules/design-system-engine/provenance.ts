import type {
  CssCustomPropertyEntry,
  DesignSystemCustomPropertyToken,
  ResponsiveBreakpointEntry,
  TokenProvenance,
} from '@wis/shared-types';
import { parseCssColor, rgbToHex } from '../css-engine/index.js';
import { extractFontsFromDocuments } from '../inspection-engine/index.js';

export function fromCustomProperty(varName: string, scope: string): TokenProvenance {
  return {
    kind: 'custom-property',
    confirmed: true,
    detail: `Explicit CSS custom property ${varName} (${scope})`,
    sourceLabel: scope,
  };
}

export function fromDeclaredStylesheet(
  property: string,
  selector: string,
  sourceLabel: string,
): TokenProvenance {
  return {
    kind: 'declared-stylesheet',
    confirmed: true,
    detail: `Declared ${property} in ${selector} (${sourceLabel})`,
    sourceLabel,
  };
}

export function fromComputedStyle(property: string, selector: string): TokenProvenance {
  return {
    kind: 'computed-style',
    confirmed: true,
    detail: `Computed ${property} observed on ${selector}`,
    sourceLabel: selector,
  };
}

export function inferredProvenance(detail: string): TokenProvenance {
  return {
    kind: 'inferred',
    confirmed: false,
    detail,
  };
}

export function normalizeLengthToPx(rawValue: string): number | null {
  const trimmed = rawValue.trim().toLowerCase();
  if (!trimmed || trimmed === 'auto' || trimmed === 'normal' || trimmed === 'none') {
    return null;
  }
  const match = trimmed.match(/^(-?\d+(?:\.\d+)?)(px|rem|em)$/);
  if (!match?.[1] || !match[2]) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return null;
  const px = match[2] === 'px' ? num : num * 16;
  return Math.round(px * 100) / 100;
}

export function fnvHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface DeclaredPropertyEvidence {
  readonly selector: string;
  readonly sourceLabel: string;
}

export interface DeclaredFontFaceMeta {
  readonly family: string;
  readonly weights: Set<string>;
  readonly styles: Set<string>;
  readonly sourceUrls: Set<string>;
}

export interface StylesheetDesignSignals {
  readonly totalStylesheets: number;
  readonly inaccessibleStylesheets: readonly string[];
  readonly customProperties: readonly DesignSystemCustomPropertyToken[];
  readonly hexToVarNames: ReadonlyMap<string, readonly string[]>;
  readonly valueToVarNames: ReadonlyMap<string, readonly string[]>;
  readonly declaredPropValues: ReadonlyMap<string, DeclaredPropertyEvidence>;
  readonly declaredFonts: ReadonlyMap<string, DeclaredFontFaceMeta>;
  readonly documentFontStatuses: ReadonlyMap<string, 'loaded' | 'unloaded' | 'loading'>;
  readonly breakpoints: readonly ResponsiveBreakpointEntry[];
}

function categorizeCustomProperty(
  name: string,
  value: string,
  resolvedHex: string | null,
): DesignSystemCustomPropertyToken['category'] {
  if (resolvedHex || /color|bg|background|fg|accent|primary|secondary|border/i.test(name)) {
    if (resolvedHex || /^#|rgb|hsl|oklch/i.test(value)) return 'color';
  }
  if (/shadow|elevation/i.test(name) || /px\s+\d+px\s+rgba?\(/i.test(value)) {
    return 'shadow';
  }
  if (/font|type|leading|tracking/i.test(name) && !/size|width|space/i.test(name)) {
    return 'font';
  }
  if (
    normalizeLengthToPx(value) !== null ||
    /space|gap|pad|margin|radius|width|height|size/i.test(name)
  ) {
    return 'length';
  }
  return 'other';
}

function parseMediaWidthBound(condition: string, bound: 'min-width' | 'max-width'): number | null {
  const regex = new RegExp(`${bound}\\s*:\\s*(-?\\d+(?:\\.\\d+)?(?:px|rem|em))`, 'i');
  const m = condition.match(regex);
  return m?.[1] ? normalizeLengthToPx(m[1]) : null;
}

function normalizeDeclaredColorOrRaw(prop: string, value: string): string {
  const trimmed = value.trim();
  if (
    prop === 'color' ||
    prop === 'background-color' ||
    prop === 'border-color' ||
    prop === 'fill' ||
    prop === 'stroke'
  ) {
    const parsed = parseCssColor(trimmed);
    if (parsed) return parsed.hex;
  }
  return trimmed.replace(/\s+/g, ' ');
}

const TRACKED_DECLARED_PROPS = new Set([
  'color',
  'background-color',
  'border-color',
  'border-radius',
  'box-shadow',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'gap',
  'row-gap',
  'column-gap',
  'max-width',
  'font-size',
  'font-family',
  'fill',
  'stroke',
]);

function isFontFaceRuleLike(rule: CSSRule): rule is CSSFontFaceRule {
  return (
    (typeof CSSFontFaceRule !== 'undefined' && rule instanceof CSSFontFaceRule) ||
    ((rule.constructor?.name === 'CSSFontFaceRule' ||
      (rule as { readonly type?: number }).type === 5) &&
      'style' in rule)
  );
}

function isMediaRuleLike(rule: CSSRule): rule is CSSMediaRule {
  return (
    (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) ||
    ((rule.constructor?.name === 'CSSMediaRule' ||
      (rule as { readonly type?: number }).type === 4) &&
      'media' in rule &&
      'cssRules' in rule)
  );
}

function isStyleRuleLike(rule: CSSRule): rule is CSSStyleRule {
  return (
    (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) ||
    ((rule.constructor?.name === 'CSSStyleRule' ||
      (rule as { readonly type?: number }).type === 1) &&
      'selectorText' in rule &&
      'style' in rule)
  );
}

export function collectStylesheetDesignSignals(
  topDocument: Document,
  documents: readonly Document[],
  pageOrigin: string,
): StylesheetDesignSignals {
  let totalStylesheets = 0;
  const inaccessibleSet = new Set<string>();
  const seenCustomProps = new Map<string, DesignSystemCustomPropertyToken>();
  const hexToVarsMutable = new Map<string, Set<string>>();
  const valueToVarsMutable = new Map<string, Set<string>>();
  const declaredPropValues = new Map<string, DeclaredPropertyEvidence>();
  const declaredFonts = new Map<string, DeclaredFontFaceMeta>();
  const breakpointMap = new Map<
    string,
    { condition: string; min: number | null; max: number | null; rules: number; source: string }
  >();

  // Reuse Phase 4 font extraction helper for @font-face src URLs + document.fonts status
  const { assets: fontAssets } = extractFontsFromDocuments(documents, pageOrigin, 0, new Map());
  for (const asset of fontAssets) {
    const family = asset.metadata.fontFamily;
    if (!family) continue;
    const key = family.toLowerCase();
    let entry = declaredFonts.get(key);
    if (!entry) {
      entry = { family, weights: new Set(), styles: new Set(), sourceUrls: new Set() };
      declaredFonts.set(key, entry);
    }
    if (asset.metadata.fontWeight) entry.weights.add(asset.metadata.fontWeight);
    if (asset.metadata.fontStyle) entry.styles.add(asset.metadata.fontStyle);
    entry.sourceUrls.add(asset.resolvedUrl);
  }

  const documentFontStatuses = new Map<string, 'loaded' | 'unloaded' | 'loading'>();
  for (const doc of documents) {
    const fontSet = (doc as Document & { fonts?: Iterable<{ family: string; status: string }> })
      .fonts;
    if (!fontSet) continue;
    try {
      for (const face of fontSet) {
        const clean = face.family
          .replace(/^["']|["']$/g, '')
          .trim()
          .toLowerCase();
        if (!clean) continue;
        if (face.status === 'loaded') {
          documentFontStatuses.set(clean, 'loaded');
        } else if (face.status === 'loading' && !documentFontStatuses.has(clean)) {
          documentFontStatuses.set(clean, 'loading');
        } else if (!documentFontStatuses.has(clean)) {
          documentFontStatuses.set(clean, 'unloaded');
        }
      }
    } catch {
      // Ignore inaccessible FontFaceSet
    }
  }

  const recordCustomProp = (
    raw: CssCustomPropertyEntry,
    rootComputed: CSSStyleDeclaration | undefined,
  ) => {
    const key = `${raw.scope}::${raw.name}`;
    if (seenCustomProps.has(key)) return;
    let resolvedHex = raw.resolvedHex;
    let effectiveVal = raw.value;
    if (!resolvedHex && rootComputed) {
      const compVal = rootComputed.getPropertyValue(raw.name).trim();
      if (compVal) {
        const parsed = parseCssColor(compVal);
        if (parsed) {
          resolvedHex = parsed.hex;
        }
        if (/var\(/.test(raw.value)) {
          effectiveVal = compVal;
        }
      }
    }
    const category = categorizeCustomProperty(raw.name, effectiveVal, resolvedHex);
    seenCustomProps.set(key, {
      ...raw,
      resolvedHex,
      category,
      provenance: fromCustomProperty(raw.name, raw.scope),
    });

    if (resolvedHex) {
      let set = hexToVarsMutable.get(resolvedHex);
      if (!set) {
        set = new Set();
        hexToVarsMutable.set(resolvedHex, set);
      }
      set.add(raw.name);
    }

    const px = normalizeLengthToPx(effectiveVal);
    const valKey = px !== null ? `${px}px` : effectiveVal.toLowerCase();
    let vSet = valueToVarsMutable.get(valKey);
    if (!vSet) {
      vSet = new Set();
      valueToVarsMutable.set(valKey, vSet);
    }
    vSet.add(raw.name);
  };

  const walkRules = (
    rules: CSSRuleList,
    sourceLabel: string,
    rootComputed: CSSStyleDeclaration | undefined,
  ) => {
    for (const rule of Array.from(rules)) {
      if (isStyleRuleLike(rule)) {
        const selector = rule.selectorText || '*';
        for (let i = 0; i < rule.style.length; i += 1) {
          const prop = rule.style.item(i);
          if (!prop) continue;
          const val = rule.style.getPropertyValue(prop).trim();
          if (!val) continue;

          if (prop.startsWith('--')) {
            const parsed = parseCssColor(val);
            recordCustomProp(
              {
                name: prop,
                value: val,
                resolvedHex: parsed ? parsed.hex : null,
                scope: selector,
              },
              rootComputed,
            );
          } else if (TRACKED_DECLARED_PROPS.has(prop)) {
            const norm = normalizeDeclaredColorOrRaw(prop, val);
            const mapKey = `${prop}::${norm}`;
            if (!declaredPropValues.has(mapKey)) {
              declaredPropValues.set(mapKey, { selector, sourceLabel });
            }
          }
        }
      } else if (isFontFaceRuleLike(rule)) {
        const famRaw =
          rule.style.getPropertyValue('font-family').trim() ||
          rule.cssText?.match(/font-family\s*:\s*([^;]+)/i)?.[1]?.trim() ||
          '';
        const family = famRaw.replace(/^["']|["']$/g, '').trim();
        if (family) {
          const key = family.toLowerCase();
          let meta = declaredFonts.get(key);
          if (!meta) {
            meta = { family, weights: new Set(), styles: new Set(), sourceUrls: new Set() };
            declaredFonts.set(key, meta);
          }
          const weight =
            rule.style.getPropertyValue('font-weight').trim() ||
            rule.cssText?.match(/font-weight\s*:\s*([^;]+)/i)?.[1]?.trim();
          const style =
            rule.style.getPropertyValue('font-style').trim() ||
            rule.cssText?.match(/font-style\s*:\s*([^;]+)/i)?.[1]?.trim();
          if (weight) meta.weights.add(weight);
          if (style) meta.styles.add(style);
        }
      } else if (isMediaRuleLike(rule)) {
        const cond = (rule.conditionText || rule.media?.mediaText || '').trim();
        if (cond) {
          const nestedCount = rule.cssRules?.length ?? 0;
          const existing = breakpointMap.get(cond);
          if (existing) {
            existing.rules += nestedCount;
          } else {
            breakpointMap.set(cond, {
              condition: cond,
              min: parseMediaWidthBound(cond, 'min-width'),
              max: parseMediaWidthBound(cond, 'max-width'),
              rules: nestedCount,
              source: sourceLabel,
            });
          }
        }
        try {
          walkRules(rule.cssRules, sourceLabel, rootComputed);
        } catch {
          // Ignore nested inaccessible rule
        }
      } else if ('cssRules' in rule) {
        try {
          walkRules((rule as CSSGroupingRule).cssRules, sourceLabel, rootComputed);
        } catch {
          // Ignore nested inaccessible rule
        }
      }
    }
  };

  for (const doc of documents) {
    const rootComputed = doc.documentElement ? getComputedStyle(doc.documentElement) : undefined;
    for (const sheet of Array.from(doc.styleSheets)) {
      totalStylesheets += 1;
      const sourceLabel = sheet.href ?? 'inline <style>';
      try {
        walkRules(sheet.cssRules, sourceLabel, rootComputed);
      } catch {
        inaccessibleSet.add(sheet.href ?? sourceLabel);
      }
    }

    // Detect missing/failed <link rel="stylesheet"> tags whose .sheet is null
    for (const link of Array.from(doc.querySelectorAll('link[rel~="stylesheet"]'))) {
      const htmlLink = link as HTMLLinkElement;
      if (!htmlLink.sheet) {
        const href = htmlLink.href || htmlLink.getAttribute('href') || 'missing-stylesheet';
        if (!inaccessibleSet.has(href)) {
          totalStylesheets += 1;
          inaccessibleSet.add(href);
        }
      }
    }

    if (doc.documentElement instanceof HTMLElement) {
      for (let i = 0; i < doc.documentElement.style.length; i += 1) {
        const prop = doc.documentElement.style.item(i);
        if (prop.startsWith('--')) {
          const val = doc.documentElement.style.getPropertyValue(prop).trim();
          const parsed = parseCssColor(val);
          recordCustomProp(
            {
              name: prop,
              value: val,
              resolvedHex: parsed ? parsed.hex : null,
              scope: ':root (inline)',
            },
            rootComputed,
          );
        }
      }
    }
  }

  // Fallback hex formatting safety check using imported rgbToHex if needed
  void rgbToHex;

  const hexToVarNames = new Map<string, readonly string[]>();
  for (const [hex, set] of hexToVarsMutable) {
    hexToVarNames.set(hex, Array.from(set));
  }
  const valueToVarNames = new Map<string, readonly string[]>();
  for (const [val, set] of valueToVarsMutable) {
    valueToVarNames.set(val, Array.from(set));
  }

  const breakpoints: ResponsiveBreakpointEntry[] = Array.from(breakpointMap.values())
    .sort((a, b) => (a.min ?? a.max ?? 99999) - (b.min ?? b.max ?? 99999))
    .map((bp) => ({
      id: `bp-${fnvHash(bp.condition)}`,
      condition: bp.condition,
      minWidthPx: bp.min,
      maxWidthPx: bp.max,
      ruleCount: bp.rules,
      sourceLabel: bp.source,
      provenance: fromDeclaredStylesheet('@media', bp.condition, bp.source),
    }));

  void topDocument;

  return {
    totalStylesheets,
    inaccessibleStylesheets: Array.from(inaccessibleSet),
    customProperties: Array.from(seenCustomProps.values()),
    hexToVarNames,
    valueToVarNames,
    declaredPropValues,
    declaredFonts,
    documentFontStatuses,
    breakpoints,
  };
}
