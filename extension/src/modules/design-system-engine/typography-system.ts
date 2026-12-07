import type {
  DesignSystemFontFamilyInfo,
  DesignSystemTypeStyle,
  DesignSystemTypographySystem,
  TypographyHierarchyRole,
} from '@wis/shared-types';
import { parseCssColor } from '../css-engine/index.js';
import {
  fnvHash,
  fromComputedStyle,
  fromDeclaredStylesheet,
  inferredProvenance,
  normalizeLengthToPx,
  type StylesheetDesignSignals,
} from './provenance.js';

interface MutableTypeBucket {
  role: TypographyHierarchyRole;
  fontFamily: string;
  fontSize: string;
  fontSizePx: number;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
  textTransform: string;
  colorHex: string;
  sampleText: string;
  count: number;
  readonly sampleTags: Set<string>;
  readonly sampleSelectors: Set<string>;
}

const HIERARCHY_ORDER: Readonly<Record<TypographyHierarchyRole, number>> = {
  h1: 1,
  h2: 2,
  h3: 3,
  h4: 4,
  h5: 5,
  h6: 6,
  body: 7,
  control: 8,
  caption: 9,
  code: 10,
};

function readDirectSampleText(element: Element): string | null {
  let directText = '';
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent) {
      const cleaned = node.textContent.replace(/\s+/g, ' ').trim();
      if (cleaned) {
        directText = directText ? `${directText} ${cleaned}` : cleaned;
      }
    }
  }
  if (
    !directText &&
    (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
  ) {
    directText = (element.value || element.placeholder || '').replace(/\s+/g, ' ').trim();
  }
  if (!directText) return null;
  return directText.length > 64 ? `${directText.slice(0, 61)}...` : directText;
}

function classifyTypographyRole(
  tag: string,
  fontSizePx: number,
  fontWeightNum: number,
): TypographyHierarchyRole {
  if (tag === 'h1') return 'h1';
  if (tag === 'h2') return 'h2';
  if (tag === 'h3') return 'h3';
  if (tag === 'h4') return 'h4';
  if (tag === 'h5') return 'h5';
  if (tag === 'h6') return 'h6';
  if (tag === 'code' || tag === 'pre' || tag === 'kbd' || tag === 'samp') return 'code';
  if (
    tag === 'button' ||
    tag === 'input' ||
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'label'
  ) {
    return 'control';
  }
  if (fontSizePx > 0 && fontSizePx <= 12.5) return 'caption';
  if (tag === 'small' || tag === 'figcaption') return 'caption';
  if (fontSizePx >= 26 && fontWeightNum >= 600) return 'h2';
  return 'body';
}

export class TypographySystemCollector {
  private readonly observedFamilies = new Map<
    string,
    { family: string; weights: Set<string>; count: number }
  >();
  private readonly combos = new Map<string, MutableTypeBucket>();

  recordElement(element: Element, computed: CSSStyleDeclaration, getSelector: () => string): void {
    const tag = element.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript') return;
    const sampleText = readDirectSampleText(element);
    if (!sampleText) return;

    const fontFamily = computed.fontFamily || 'sans-serif';
    const fontSize = computed.fontSize || '16px';
    const fontSizePx = normalizeLengthToPx(fontSize) ?? 16;
    const fontWeight = computed.fontWeight || '400';
    const weightNum = Number.parseInt(fontWeight, 10) || 400;
    const lineHeight = computed.lineHeight || 'normal';
    const letterSpacing = computed.letterSpacing || 'normal';
    const textTransform = computed.textTransform || 'none';
    const colorHex = parseCssColor(computed.color || '#000000')?.hex ?? '#000000';

    const primaryFamily =
      fontFamily
        .split(',')[0]
        ?.trim()
        .replace(/^["']|["']$/g, '') || fontFamily;
    const famKey = primaryFamily.toLowerCase();
    const famEntry = this.observedFamilies.get(famKey);
    if (famEntry) {
      famEntry.weights.add(fontWeight);
      famEntry.count += 1;
    } else {
      this.observedFamilies.set(famKey, {
        family: primaryFamily,
        weights: new Set([fontWeight]),
        count: 1,
      });
    }

    const role = classifyTypographyRole(tag, fontSizePx, weightNum);
    const key = [
      role,
      fontFamily,
      fontSize,
      fontWeight,
      lineHeight,
      letterSpacing,
      textTransform,
      colorHex,
    ].join('|');

    const existing = this.combos.get(key);
    if (existing) {
      existing.count += 1;
      if (existing.sampleTags.size < 4) existing.sampleTags.add(tag);
      if (existing.sampleSelectors.size < 4) existing.sampleSelectors.add(getSelector());
      return;
    }

    this.combos.set(key, {
      role,
      fontFamily,
      fontSize,
      fontSizePx,
      fontWeight,
      lineHeight,
      letterSpacing,
      textTransform,
      colorHex,
      sampleText,
      count: 1,
      sampleTags: new Set([tag]),
      sampleSelectors: new Set([getSelector()]),
    });
  }

  build(signals: StylesheetDesignSignals): DesignSystemTypographySystem {
    const allFamilyKeys = new Set<string>([
      ...signals.declaredFonts.keys(),
      ...this.observedFamilies.keys(),
    ]);

    const families: DesignSystemFontFamilyInfo[] = [];
    for (const key of allFamilyKeys) {
      const declared = signals.declaredFonts.get(key);
      const observed = this.observedFamilies.get(key);
      const docStatus = signals.documentFontStatuses.get(key);

      const family = declared?.family ?? observed?.family ?? key;
      const weights = Array.from(
        new Set([...(declared?.weights ?? []), ...(observed?.weights ?? [])]),
      ).sort();
      const styles = declared ? Array.from(declared.styles) : ['normal'];
      const sourceUrls = declared ? Array.from(declared.sourceUrls) : [];
      const declaredInStylesheet = Boolean(declared);
      const observedInComputed = Boolean(observed);

      // Never claim a font loaded successfully based only on its @font-face declaration.
      const documentFontStatus: DesignSystemFontFamilyInfo['documentFontStatus'] =
        docStatus === 'loaded'
          ? 'loaded'
          : docStatus === 'loading'
            ? 'loading'
            : docStatus === 'unloaded'
              ? 'unloaded'
              : 'unconfirmed';

      const provenance = declaredInStylesheet
        ? fromDeclaredStylesheet(
            '@font-face',
            family,
            sourceUrls[0] ? sourceUrls[0] : 'stylesheet @font-face',
          )
        : fromComputedStyle('font-family', `${observed?.count ?? 0} element(s)`);

      families.push({
        family,
        declaredInStylesheet,
        observedInComputed,
        documentFontStatus,
        weights,
        styles,
        sourceUrls,
        usageCount: observed?.count ?? 0,
        provenance,
      });
    }

    families.sort((a, b) => b.usageCount - a.usageCount);

    const hierarchy: DesignSystemTypeStyle[] = Array.from(this.combos.values())
      .map((entry) => {
        const sampleSelectors = Array.from(entry.sampleSelectors);
        const sampleTags = Array.from(entry.sampleTags);
        const declaredEvidence = signals.declaredPropValues.get(`font-size::${entry.fontSize}`);
        const provenance = declaredEvidence
          ? fromDeclaredStylesheet(
              'font-size',
              declaredEvidence.selector,
              declaredEvidence.sourceLabel,
            )
          : fromComputedStyle('typography', sampleSelectors[0] ?? 'rendered text');

        const isSemanticHeadingTag =
          /^h[1-6]$/.test(sampleTags[0] ?? '') || sampleTags[0] === 'code';
        const roleProvenance = isSemanticHeadingTag
          ? fromComputedStyle('tag hierarchy', sampleTags[0]!)
          : inferredProvenance(
              `Role "${entry.role}" inferred from <${sampleTags.join('/')}>, font-size ${entry.fontSize}, and weight ${entry.fontWeight}.`,
            );

        return {
          id: `type-${fnvHash(`${entry.role}|${entry.fontFamily}|${entry.fontSize}|${entry.fontWeight}`)}`,
          role: entry.role,
          fontFamily: entry.fontFamily,
          fontSize: entry.fontSize,
          fontSizePx: entry.fontSizePx,
          fontWeight: entry.fontWeight,
          lineHeight: entry.lineHeight,
          letterSpacing: entry.letterSpacing,
          textTransform: entry.textTransform,
          colorHex: entry.colorHex,
          sampleText: entry.sampleText,
          count: entry.count,
          sampleTags,
          sampleSelectors,
          provenance,
          roleProvenance,
        };
      })
      .sort((a, b) => {
        const orderDiff = HIERARCHY_ORDER[a.role] - HIERARCHY_ORDER[b.role];
        return orderDiff !== 0 ? orderDiff : b.count - a.count;
      });

    return { families, hierarchy };
  }
}
