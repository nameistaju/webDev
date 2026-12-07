import type {
  DesignSystemLayoutPattern,
  DesignSystemScaleToken,
  DesignSystemSpacingLayoutSystem,
} from '@wis/shared-types';
import {
  fnvHash,
  fromComputedStyle,
  fromCustomProperty,
  fromDeclaredStylesheet,
  normalizeLengthToPx,
  type StylesheetDesignSignals,
} from './provenance.js';

interface MutableTokenBucket {
  readonly value: string;
  readonly normalizedPx: number | null;
  readonly propHint: string;
  count: number;
  readonly sampleSelectors: Set<string>;
}

interface MutableLayoutBucket {
  readonly kind: 'flex' | 'grid';
  readonly signature: string;
  readonly summary: string;
  count: number;
  readonly sampleSelectors: Set<string>;
}

function recordBucket(
  map: Map<string, MutableTokenBucket>,
  rawValue: string,
  propHint: string,
  getSelector: () => string,
  requirePositivePx: boolean,
): void {
  const trimmed = rawValue.trim().replace(/\s+/g, ' ');
  if (
    !trimmed ||
    trimmed === '0px' ||
    trimmed === '0' ||
    trimmed === 'none' ||
    trimmed === 'normal' ||
    trimmed === 'auto'
  ) {
    return;
  }
  const px = normalizeLengthToPx(trimmed);
  if (requirePositivePx && px !== null && px <= 0) return;

  const key = trimmed;
  const existing = map.get(key);
  if (existing) {
    existing.count += 1;
    if (existing.sampleSelectors.size < 4) existing.sampleSelectors.add(getSelector());
    return;
  }
  map.set(key, {
    value: trimmed,
    normalizedPx: px,
    propHint,
    count: 1,
    sampleSelectors: new Set([getSelector()]),
  });
}

function isZeroBoxShorthand(val: string): boolean {
  const parts = val.trim().split(/\s+/);
  return parts.length > 0 && parts.every((p) => p === '0px' || p === '0');
}

export class SpacingLayoutCollector {
  private readonly padding = new Map<string, MutableTokenBucket>();
  private readonly margin = new Map<string, MutableTokenBucket>();
  private readonly gaps = new Map<string, MutableTokenBucket>();
  private readonly containerWidths = new Map<string, MutableTokenBucket>();
  private readonly borderRadii = new Map<string, MutableTokenBucket>();
  private readonly borders = new Map<string, MutableTokenBucket>();
  private readonly shadows = new Map<string, MutableTokenBucket>();
  private readonly flexPatterns = new Map<string, MutableLayoutBucket>();
  private readonly gridPatterns = new Map<string, MutableLayoutBucket>();

  recordElement(element: Element, computed: CSSStyleDeclaration, getSelector: () => string): void {
    // 1. Padding & Margin sides + shorthand
    for (const [prop, val] of [
      ['padding', computed.paddingTop],
      ['padding', computed.paddingRight],
      ['padding', computed.paddingBottom],
      ['padding', computed.paddingLeft],
    ] as const) {
      recordBucket(this.padding, val, prop, getSelector, true);
    }

    for (const [prop, val] of [
      ['margin', computed.marginTop],
      ['margin', computed.marginRight],
      ['margin', computed.marginBottom],
      ['margin', computed.marginLeft],
    ] as const) {
      if (val !== 'auto') {
        recordBucket(this.margin, val, prop, getSelector, true);
      }
    }

    // 2. Gaps (on flex/grid containers or explicit non-normal gaps)
    const display = computed.display;
    const isFlex = display === 'flex' || display === 'inline-flex';
    const isGrid = display === 'grid' || display === 'inline-grid';
    if (isFlex || isGrid) {
      const hasRealGap = (v: string | undefined) =>
        Boolean(v && v !== 'normal' && v !== '0px' && v !== '0');
      const rowGapVal = hasRealGap(computed.rowGap) ? computed.rowGap : computed.gap;
      const colGapVal = hasRealGap(computed.columnGap) ? computed.columnGap : computed.gap;
      recordBucket(this.gaps, rowGapVal, 'gap', getSelector, true);
      if (colGapVal && colGapVal !== rowGapVal) {
        recordBucket(this.gaps, colGapVal, 'gap', getSelector, true);
      }

      if (isFlex) {
        const dir = computed.flexDirection || 'row';
        const wrap = computed.flexWrap || 'nowrap';
        const justify = computed.justifyContent || 'normal';
        const align = computed.alignItems || 'normal';
        const gapVal = computed.gap && computed.gap !== 'normal' ? computed.gap : '0px';
        const sig = `flex|${dir}|${wrap}|${justify}|${align}|${gapVal}`;
        const existing = this.flexPatterns.get(sig);
        if (existing) {
          existing.count += 1;
          if (existing.sampleSelectors.size < 4) existing.sampleSelectors.add(getSelector());
        } else {
          this.flexPatterns.set(sig, {
            kind: 'flex',
            signature: sig,
            summary: `flex ${dir}${wrap !== 'nowrap' ? ` (${wrap})` : ''} · justify ${justify} · align ${align}${gapVal !== '0px' ? ` · gap ${gapVal}` : ''}`,
            count: 1,
            sampleSelectors: new Set([getSelector()]),
          });
        }
      }

      if (isGrid) {
        const cols = computed.gridTemplateColumns || 'none';
        const colTrackCount = cols !== 'none' ? cols.trim().split(/\s+(?![^()]*\))/).length : 0;
        const gapVal = computed.gap && computed.gap !== 'normal' ? computed.gap : '0px';
        const sig = `grid|${colTrackCount}|${gapVal}`;
        const existing = this.gridPatterns.get(sig);
        if (existing) {
          existing.count += 1;
          if (existing.sampleSelectors.size < 4) existing.sampleSelectors.add(getSelector());
        } else {
          this.gridPatterns.set(sig, {
            kind: 'grid',
            signature: sig,
            summary: `grid ${colTrackCount > 0 ? `${colTrackCount} col(s)` : 'auto tracks'}${gapVal !== '0px' ? ` · gap ${gapVal}` : ''}`,
            count: 1,
            sampleSelectors: new Set([getSelector()]),
          });
        }
      }
    }

    // 3. Container max-widths
    const maxW = computed.maxWidth;
    if (maxW && maxW !== 'none' && maxW !== '100%') {
      const px = normalizeLengthToPx(maxW);
      if (px !== null && px >= 320) {
        recordBucket(this.containerWidths, maxW, 'max-width', getSelector, true);
      }
    } else if (
      element.tagName.toLowerCase() === 'main' ||
      /\bcontainer\b/i.test(element.className?.toString?.() ?? '')
    ) {
      const wPx = normalizeLengthToPx(computed.width);
      if (wPx !== null && wPx >= 320 && wPx <= 1920) {
        recordBucket(this.containerWidths, `${Math.round(wPx)}px`, 'width', getSelector, true);
      }
    }

    // 4. Border radii
    const radius = computed.borderRadius;
    if (radius && !isZeroBoxShorthand(radius)) {
      recordBucket(this.borderRadii, radius, 'border-radius', getSelector, true);
    }

    // 5. Borders
    for (const [w, s, c] of [
      [computed.borderTopWidth, computed.borderTopStyle, computed.borderTopColor],
      [computed.borderLeftWidth, computed.borderLeftStyle, computed.borderLeftColor],
    ] as const) {
      const wPx = normalizeLengthToPx(w);
      if (s && s !== 'none' && wPx !== null && wPx > 0) {
        recordBucket(this.borders, `${w} ${s} ${c}`, 'border', getSelector, false);
      }
    }

    // 6. Box Shadows
    const shadow = computed.boxShadow;
    if (shadow && shadow !== 'none') {
      recordBucket(this.shadows, shadow, 'box-shadow', getSelector, false);
    }
  }

  build(signals: StylesheetDesignSignals): DesignSystemSpacingLayoutSystem {
    const finalize = (
      map: Map<string, MutableTokenBucket>,
      prefix: string,
    ): DesignSystemScaleToken[] =>
      Array.from(map.values())
        .map((entry) => {
          const sampleSelectors = Array.from(entry.sampleSelectors);
          const lookupKey =
            entry.normalizedPx !== null ? `${entry.normalizedPx}px` : entry.value.toLowerCase();
          const cssVarNames = signals.valueToVarNames.get(lookupKey) ?? [];
          const declared = signals.declaredPropValues.get(`${entry.propHint}::${entry.value}`);

          const provenance =
            cssVarNames.length > 0
              ? fromCustomProperty(
                  cssVarNames[0]!,
                  signals.customProperties.find((p) => p.name === cssVarNames[0])?.scope ?? ':root',
                )
              : declared
                ? fromDeclaredStylesheet(entry.propHint, declared.selector, declared.sourceLabel)
                : fromComputedStyle(entry.propHint, sampleSelectors[0] ?? 'rendered element');

          return {
            id: `${prefix}-${fnvHash(entry.value)}`,
            value: entry.value,
            normalizedPx: entry.normalizedPx,
            count: entry.count,
            cssVarNames,
            sampleSelectors,
            provenance,
          };
        })
        .sort((a, b) => b.count - a.count);

    const finalizeLayout = (map: Map<string, MutableLayoutBucket>): DesignSystemLayoutPattern[] =>
      Array.from(map.values())
        .map((entry) => {
          const sampleSelectors = Array.from(entry.sampleSelectors);
          return {
            id: `${entry.kind}-${fnvHash(entry.signature)}`,
            kind: entry.kind,
            signature: entry.signature,
            summary: entry.summary,
            count: entry.count,
            sampleSelectors,
            provenance: fromComputedStyle(
              entry.kind === 'grid' ? 'display: grid' : 'display: flex',
              sampleSelectors[0] ?? 'container',
            ),
          };
        })
        .sort((a, b) => b.count - a.count);

    const padding = finalize(this.padding, 'pad');
    const margin = finalize(this.margin, 'mar');
    const gaps = finalize(this.gaps, 'gap');

    // Avoid inventing a spacing scale when observed values do not form a consistent base-unit rhythm
    const allSpacingPx = Array.from(
      new Set(
        [...padding, ...margin, ...gaps]
          .filter((t) => t.normalizedPx !== null && t.normalizedPx > 0 && t.normalizedPx <= 160)
          .map((t) => Math.round(t.normalizedPx! * 100) / 100),
      ),
    );
    let hasFormalSpacingScale = false;
    let spacingBaseUnitPx: number | null = null;
    let scaleAssessmentNote =
      'Insufficient distinct spacing steps observed to infer an underlying spacing scale.';

    if (allSpacingPx.length >= 4) {
      const divBy8 = allSpacingPx.filter((v) => Math.abs(v % 8) < 0.01).length;
      const divBy4 = allSpacingPx.filter((v) => Math.abs(v % 4) < 0.01).length;
      if (divBy8 / allSpacingPx.length >= 0.8) {
        hasFormalSpacingScale = true;
        spacingBaseUnitPx = 8;
        scaleAssessmentNote = `Inferred: ${divBy8}/${allSpacingPx.length} distinct spacing values (<=160px) align to an 8px grid (heuristic observation, not proof of formal design tokens).`;
      } else if (divBy4 / allSpacingPx.length >= 0.8) {
        hasFormalSpacingScale = true;
        spacingBaseUnitPx = 4;
        scaleAssessmentNote = `Inferred: ${divBy4}/${allSpacingPx.length} distinct spacing values (<=160px) align to a 4px grid (heuristic observation, not proof of formal design tokens).`;
      } else {
        scaleAssessmentNote = `Observed spacing values (${allSpacingPx.length} unique <=160px) do not align consistently to a uniform 4px or 8px scale; raw extracted values are preserved without inventing a scale.`;
      }
    }

    return {
      padding,
      margin,
      gaps,
      containerWidths: finalize(this.containerWidths, 'width'),
      borderRadii: finalize(this.borderRadii, 'radius'),
      borders: finalize(this.borders, 'border'),
      shadows: finalize(this.shadows, 'shadow'),
      flexPatterns: finalizeLayout(this.flexPatterns),
      gridPatterns: finalizeLayout(this.gridPatterns),
      hasFormalSpacingScale,
      spacingBaseUnitPx,
      scaleAssessmentNote,
    };
  }
}
