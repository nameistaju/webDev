import type {
  ColorRole,
  DesignSystemColorCluster,
  DesignSystemColorSystem,
  DesignSystemColorToken,
  DesignSystemGradientToken,
  SemanticColorRole,
  TokenProvenance,
} from '@wis/shared-types';
import {
  extractColorTokens,
  extractGradients,
  parseCssColor,
  rgbToHsl,
  type ParsedColor,
} from '../css-engine/index.js';
import {
  fnvHash,
  fromComputedStyle,
  fromDeclaredStylesheet,
  inferredProvenance,
  type StylesheetDesignSignals,
} from './provenance.js';

interface MutableColorEntry {
  readonly color: ParsedColor;
  readonly roles: Set<ColorRole>;
  readonly roleCounts: Record<ColorRole, number>;
  count: number;
  readonly sampleSelectors: Set<string>;
}

interface MutableGradientEntry {
  readonly value: string;
  readonly property: string;
  count: number;
  readonly sampleSelectors: Set<string>;
}

export class ColorSystemCollector {
  private readonly colors = new Map<string, MutableColorEntry>();
  private readonly gradients = new Map<string, MutableGradientEntry>();

  recordElement(element: Element, computed: CSSStyleDeclaration, getSelector: () => string): void {
    this.recordParsed(parseCssColor(computed.color), 'text', getSelector);
    this.recordParsed(parseCssColor(computed.backgroundColor), 'background', getSelector);

    const borderSides: readonly [string, string, string][] = [
      [computed.borderTopWidth, computed.borderTopStyle, computed.borderTopColor],
      [computed.borderRightWidth, computed.borderRightStyle, computed.borderRightColor],
      [computed.borderBottomWidth, computed.borderBottomStyle, computed.borderBottomColor],
      [computed.borderLeftWidth, computed.borderLeftStyle, computed.borderLeftColor],
    ];
    for (const [width, style, borderColor] of borderSides) {
      if (style !== 'none' && Number.parseFloat(width) > 0) {
        this.recordParsed(parseCssColor(borderColor), 'border', getSelector);
      }
    }

    if (element instanceof SVGElement) {
      this.recordParsed(parseCssColor(computed.fill), 'svg', getSelector);
      this.recordParsed(parseCssColor(computed.stroke), 'svg', getSelector);
    }

    const bgImage = computed.backgroundImage;
    if (bgImage && bgImage !== 'none') {
      for (const gradient of extractGradients(bgImage)) {
        const existingGrad = this.gradients.get(gradient);
        if (existingGrad) {
          existingGrad.count += 1;
          if (existingGrad.sampleSelectors.size < 4) {
            existingGrad.sampleSelectors.add(getSelector());
          }
        } else {
          this.gradients.set(gradient, {
            value: gradient,
            property: 'background-image',
            count: 1,
            sampleSelectors: new Set([getSelector()]),
          });
        }
        for (const stopColor of extractColorTokens(gradient)) {
          this.recordParsed(stopColor, 'background', getSelector);
        }
      }
    }
  }

  private recordParsed(
    parsed: ParsedColor | null,
    role: ColorRole,
    getSelector: () => string,
  ): void {
    if (!parsed || parsed.a === 0) return;
    const existing = this.colors.get(parsed.hex);
    if (existing) {
      existing.roles.add(role);
      existing.roleCounts[role] += 1;
      existing.count += 1;
      if (existing.sampleSelectors.size < 4) {
        existing.sampleSelectors.add(getSelector());
      }
      return;
    }
    this.colors.set(parsed.hex, {
      color: parsed,
      roles: new Set([role]),
      roleCounts: {
        text: role === 'text' ? 1 : 0,
        background: role === 'background' ? 1 : 0,
        border: role === 'border' ? 1 : 0,
        svg: role === 'svg' ? 1 : 0,
      },
      count: 1,
      sampleSelectors: new Set([getSelector()]),
    });
  }

  build(signals: StylesheetDesignSignals): DesignSystemColorSystem {
    const sortedEntries = Array.from(this.colors.values()).sort((a, b) => b.count - a.count);
    let assignedPrimary = false;
    let assignedSecondary = false;

    const tokens: DesignSystemColorToken[] = sortedEntries.map((entry) => {
      const cssVarNames = signals.hexToVarNames.get(entry.color.hex) ?? [];
      const { h, s, l } = rgbToHsl(entry.color.r, entry.color.g, entry.color.b, entry.color.a);
      const similar = classifySimilarCluster(h, s, l);
      const semanticRole = inferSemanticColorRole(
        entry,
        cssVarNames,
        s,
        l,
        assignedPrimary,
        assignedSecondary,
      );
      if (semanticRole === 'primary') assignedPrimary = true;
      if (semanticRole === 'secondary') assignedSecondary = true;

      const extractionProvenance = resolveColorProvenance(
        entry.color.hex,
        cssVarNames,
        entry.roles,
        Array.from(entry.sampleSelectors),
        signals,
      );

      const semanticProvenance = cssVarNames.some((v) =>
        /primary|secondary|accent|brand|bg|surface|text|muted|border/i.test(v),
      )
        ? inferredProvenance(
            `Role "${semanticRole}" inferred from CSS custom property naming (${cssVarNames[0]!}) and usage.`,
          )
        : inferredProvenance(
            `Role "${semanticRole}" inferred from computed ${Array.from(entry.roles).join('/')} usage and saturation/lightness.`,
          );

      return {
        id: `color-${fnvHash(entry.color.hex)}`,
        hex: entry.color.hex,
        rgb: entry.color.rgb,
        hsl: entry.color.hsl,
        alpha: entry.color.a,
        count: entry.count,
        roles: Array.from(entry.roles),
        semanticRole,
        semanticProvenance,
        extractionProvenance,
        cssVarNames,
        similarGroupKey: similar.key,
        sampleSelectors: Array.from(entry.sampleSelectors),
      };
    });

    // Group similar colors non-destructively without merging distinct HEX/alpha values
    const clusterMap = new Map<
      string,
      { label: string; colors: DesignSystemColorToken[]; totalCount: number }
    >();
    for (const token of tokens) {
      const { h, s, l } = parseHslOrFallback(token.hsl);
      const label = classifySimilarCluster(h, s, l).label;
      const existing = clusterMap.get(token.similarGroupKey);
      if (existing) {
        existing.colors.push(token);
        existing.totalCount += token.count;
      } else {
        clusterMap.set(token.similarGroupKey, {
          label,
          colors: [token],
          totalCount: token.count,
        });
      }
    }

    const clusters: DesignSystemColorCluster[] = Array.from(clusterMap.entries())
      .map(([groupKey, val]) => ({
        groupKey,
        label: val.label,
        colors: val.colors,
        totalCount: val.totalCount,
      }))
      .sort((a, b) => b.totalCount - a.totalCount);

    const gradients: DesignSystemGradientToken[] = Array.from(this.gradients.values())
      .map((grad) => {
        const sample = Array.from(grad.sampleSelectors);
        return {
          id: `grad-${fnvHash(grad.value)}`,
          value: grad.value,
          property: grad.property,
          count: grad.count,
          sampleSelectors: sample,
          provenance: fromComputedStyle('background-image', sample[0] ?? 'element'),
        };
      })
      .sort((a, b) => b.count - a.count);

    return {
      tokens,
      clusters,
      gradients,
      bySemanticRole: {
        primary: tokens.filter((t) => t.semanticRole === 'primary'),
        secondary: tokens.filter((t) => t.semanticRole === 'secondary'),
        accent: tokens.filter((t) => t.semanticRole === 'accent'),
        surfaceBackground: tokens.filter((t) => t.semanticRole === 'surface-background'),
        textMuted: tokens.filter((t) => t.semanticRole === 'text-muted'),
        borderStroke: tokens.filter((t) => t.semanticRole === 'border-stroke'),
      },
    };
  }
}

function resolveColorProvenance(
  hex: string,
  cssVarNames: readonly string[],
  roles: ReadonlySet<ColorRole>,
  selectors: readonly string[],
  signals: StylesheetDesignSignals,
): TokenProvenance {
  if (cssVarNames.length > 0) {
    const customProp = signals.customProperties.find((p) => p.name === cssVarNames[0]);
    if (customProp) return customProp.provenance;
  }

  for (const propName of ['background-color', 'color', 'border-color', 'fill', 'stroke']) {
    const ev = signals.declaredPropValues.get(`${propName}::${hex}`);
    if (ev) {
      return fromDeclaredStylesheet(propName, ev.selector, ev.sourceLabel);
    }
  }

  const primaryRole = Array.from(roles)[0] ?? 'color';
  const cssProp =
    primaryRole === 'background'
      ? 'background-color'
      : primaryRole === 'border'
        ? 'border-color'
        : primaryRole === 'svg'
          ? 'fill/stroke'
          : 'color';
  return fromComputedStyle(cssProp, selectors[0] ?? 'rendered element');
}

function inferSemanticColorRole(
  entry: MutableColorEntry,
  cssVarNames: readonly string[],
  saturation: number,
  lightness: number,
  assignedPrimary: boolean,
  assignedSecondary: boolean,
): SemanticColorRole {
  const joinedVars = cssVarNames.join(' ').toLowerCase();
  if (/secondary/.test(joinedVars)) {
    return 'secondary';
  }
  if (/primary|brand/.test(joinedVars)) {
    return 'primary';
  }
  if (/accent|highlight/.test(joinedVars)) {
    return 'accent';
  }
  if (/surface|bg|background|canvas/.test(joinedVars)) {
    return 'surface-background';
  }
  if (/border|stroke|divider|outline/.test(joinedVars)) {
    return 'border-stroke';
  }
  if (/text|fg|foreground|muted|heading|body/.test(joinedVars)) {
    return 'text-muted';
  }

  const dominantRole = (Object.entries(entry.roleCounts) as [ColorRole, number][]).sort(
    (a, b) => b[1] - a[1],
  )[0]?.[0];

  if (saturation >= 25 && lightness > 12 && lightness < 88) {
    if (!assignedPrimary) return 'primary';
    if (!assignedSecondary) return 'secondary';
    return 'accent';
  }
  if (dominantRole === 'background') return 'surface-background';
  if (dominantRole === 'border') return 'border-stroke';
  if (dominantRole === 'text' || dominantRole === 'svg') return 'text-muted';
  return 'other';
}

function parseHslOrFallback(hslCss: string): { h: number; s: number; l: number } {
  const m = hslCss.match(/hsla?\(\s*(\d+)\s*,\s*(\d+)%\s*,\s*(\d+)%/i);
  if (!m?.[1] || !m[2] || !m[3]) return { h: 0, s: 0, l: 50 };
  return {
    h: Number.parseInt(m[1], 10),
    s: Number.parseInt(m[2], 10),
    l: Number.parseInt(m[3], 10),
  };
}

function classifySimilarCluster(
  hue: number,
  saturation: number,
  lightness: number,
): { readonly key: string; readonly label: string } {
  if (saturation <= 12) {
    if (lightness <= 20) return { key: 'neutral-dark', label: 'Neutrals · Dark' };
    if (lightness >= 82) return { key: 'neutral-light', label: 'Neutrals · Light' };
    return { key: 'neutral-mid', label: 'Neutrals · Mid' };
  }
  if (hue < 20 || hue >= 340) return { key: 'hue-red', label: 'Red / Rose' };
  if (hue < 45) return { key: 'hue-orange', label: 'Orange / Amber' };
  if (hue < 70) return { key: 'hue-yellow', label: 'Yellow / Gold' };
  if (hue < 160) return { key: 'hue-green', label: 'Green / Emerald' };
  if (hue < 205) return { key: 'hue-cyan', label: 'Teal / Cyan' };
  if (hue < 250) return { key: 'hue-blue', label: 'Blue / Indigo' };
  if (hue < 305) return { key: 'hue-purple', label: 'Purple / Violet' };
  return { key: 'hue-pink', label: 'Pink / Magenta' };
}
