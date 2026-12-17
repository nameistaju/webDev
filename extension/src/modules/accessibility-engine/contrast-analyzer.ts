import type { A11yAffectedNode, A11yContrastDetail, A11yFinding } from '@wis/shared-types';
import {
  extractColorTokens,
  extractGradients,
  parseCssColor,
  type ParsedColor,
} from '../css-engine/index.js';
import { buildCssSelector, type DomNodeRegistry, type TraversedNode } from '../dom-engine/index.js';

function srgbChannelToLinear(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function computeRelativeLuminance(r: number, g: number, b: number): number {
  const lr = srgbChannelToLinear(r);
  const lg = srgbChannelToLinear(g);
  const lb = srgbChannelToLinear(b);
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function computeWcagContrastRatio(fg: ParsedColor, bg: ParsedColor): number {
  // Composite semi-transparent foreground over opaque background per WCAG practice
  const effectiveFg = fg.a < 0.999 ? alphaCompositeOver(fg, bg) : fg;
  const l1 = computeRelativeLuminance(effectiveFg.r, effectiveFg.g, effectiveFg.b);
  const l2 = computeRelativeLuminance(bg.r, bg.g, bg.b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

export function alphaCompositeOver(
  top: { readonly r: number; readonly g: number; readonly b: number; readonly a: number },
  bottom: { readonly r: number; readonly g: number; readonly b: number; readonly a: number },
): ParsedColor {
  const a = top.a;
  const outA = a + bottom.a * (1 - a);
  if (outA <= 0) {
    return parseCssColor('rgba(0,0,0,0)')!;
  }
  const r = Math.round((top.r * a + bottom.r * bottom.a * (1 - a)) / outA);
  const g = Math.round((top.g * a + bottom.g * bottom.a * (1 - a)) / outA);
  const b = Math.round((top.b * a + bottom.b * bottom.a * (1 - a)) / outA);
  return parseCssColor(`rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.round(outA * 1000) / 1000)})`)!;
}

export function isLargeWcagText(fontSizePx: number, fontWeightRaw: string): boolean {
  const numericWeight =
    fontWeightRaw === 'bold' || fontWeightRaw === 'bolder'
      ? 700
      : fontWeightRaw === 'normal' || fontWeightRaw === 'lighter'
        ? 400
        : Number.parseInt(fontWeightRaw, 10) || 400;
  // 18pt = 24px (any weight), or 14pt = 18.66px bold (>= 700)
  return fontSizePx >= 24 || (fontSizePx >= 18.66 && numericWeight >= 700);
}

function getParentCrossingShadow(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    return root.host;
  }
  return null;
}

export interface ResolvedBackground {
  readonly color: ParsedColor | null;
  readonly source: A11yContrastDetail['backgroundSource'];
  readonly gradientStops?: readonly ParsedColor[];
  readonly note?: string;
}

export function resolveEffectiveBackground(el: Element): ResolvedBackground {
  const layers: ParsedColor[] = [];
  let cursor: Element | null = el;
  let seenComposited = false;

  while (cursor) {
    const style = getComputedStyle(cursor);
    if (style.mixBlendMode && style.mixBlendMode !== 'normal') {
      return {
        color: null,
        source: 'unknown',
        note: `Element or ancestor uses mix-blend-mode: ${style.mixBlendMode}, preventing deterministic CSS contrast calculation.`,
      };
    }
    const bgImage = style.backgroundImage;
    if (bgImage && bgImage !== 'none') {
      const gradients = extractGradients(bgImage);
      if (bgImage.toLowerCase().includes('url(')) {
        return {
          color: null,
          source: 'image',
          note: 'Background uses an image (url(...)); pixel color behind text requires visual inspection.',
        };
      }
      if (gradients.length > 0) {
        const stops = extractColorTokens(gradients[0]!);
        if (stops.length >= 2) {
          return {
            color: stops[0]!,
            source: 'gradient',
            gradientStops: stops,
            note: `Background uses a CSS gradient (${stops.length} color stops inspected).`,
          };
        }
        return {
          color: null,
          source: 'unknown',
          note: 'Background gradient color stops could not be parsed statically.',
        };
      }
    }

    const bg = parseCssColor(style.backgroundColor);
    if (bg && bg.a > 0) {
      layers.push(bg);
      if (bg.a >= 0.999) {
        let composed = bg;
        for (let i = layers.length - 2; i >= 0; i -= 1) {
          composed = alphaCompositeOver(layers[i]!, composed);
        }
        return {
          color: composed,
          source: seenComposited ? 'composited' : 'solid',
        };
      }
      seenComposited = true;
    }

    cursor = getParentCrossingShadow(cursor);
  }

  // Reached document root without an opaque layer -> composite over default white browser canvas
  const whiteCanvas = parseCssColor('#ffffff')!;
  if (layers.length > 0) {
    let composed = whiteCanvas;
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      composed = alphaCompositeOver(layers[i]!, composed);
    }
    return {
      color: composed,
      source: 'composited',
      note: 'Transparent ancestor chain composited over default light browser canvas (#ffffff).',
    };
  }

  return {
    color: whiteCanvas,
    source: 'composited',
    note: 'No opaque background declared on element or ancestors; assumed default light canvas (#ffffff) for estimation — verify manually.',
  };
}

function hasDirectVisibleText(el: Element): string {
  let out = '';
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += child.textContent ?? '';
    }
  }
  return out.trim().replace(/\s+/g, ' ');
}

function safelyEscapeSnippet(el: Element): string {
  const clone = el.cloneNode(false) as Element;
  const raw = clone.outerHTML || `<${el.tagName.toLowerCase()}>`;
  return raw.replace(/\s+/g, ' ').slice(0, 220);
}

export function runContrastSupplementalAudit(
  nodes: readonly TraversedNode[],
  registry: DomNodeRegistry,
): readonly A11yFinding[] {
  const failingNodes: A11yAffectedNode[] = [];
  const reviewNodes: A11yAffectedNode[] = [];
  const passingNodes: A11yAffectedNode[] = [];

  for (const { element, inShadowDom, inIframe } of nodes) {
    const tag = element.tagName.toLowerCase();
    if (
      tag === 'script' ||
      tag === 'style' ||
      tag === 'noscript' ||
      tag === 'meta' ||
      tag === 'link'
    ) {
      continue;
    }
    const style = getComputedStyle(element);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number.parseFloat(style.opacity || '1') === 0
    ) {
      continue;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const directText = hasDirectVisibleText(element);
    const isInputWithValueOrPlaceholder =
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
      element.type !== 'hidden' &&
      Boolean(element.value.trim() || element.placeholder.trim());

    if (!directText && !isInputWithValueOrPlaceholder) continue;

    const disabledExempt =
      element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';

    const fg = parseCssColor(style.color);
    if (!fg) continue;

    const fontSize = Number.parseFloat(style.fontSize || '16') || 16;
    const isLarge = isLargeWcagText(fontSize, style.fontWeight);
    const requiredRatio = isLarge ? 3.0 : 4.5;
    const aaaRatio = isLarge ? 4.5 : 7.0;

    const selector = buildCssSelector(element, false);
    const nodeId = registry.getOrAssignId(element);
    const textPreview = (
      directText ||
      (element as HTMLInputElement).placeholder ||
      (element as HTMLInputElement).value ||
      ''
    ).slice(0, 36);
    const label = `${tag}${textPreview ? ` “${textPreview}”` : ''}`;
    const snippet = safelyEscapeSnippet(element);

    const resolvedBg = resolveEffectiveBackground(element);

    // 1. Unknown or background-image contrast -> always needs-review, NEVER fabricate ratio!
    if (resolvedBg.source === 'image' || resolvedBg.source === 'unknown' || !resolvedBg.color) {
      reviewNodes.push({
        nodeId,
        selector,
        tagName: tag,
        label,
        htmlSnippet: snippet,
        failureSummary:
          resolvedBg.note ??
          'Rendered background behind text cannot be determined statically from CSS alone.',
        inShadowDom,
        inIframe,
        contrast: {
          foreground: fg.hex,
          background: 'unknown',
          ratio: null,
          requiredRatio,
          aaaRatio,
          isLargeText: isLarge,
          passesAA: null,
          passesAAA: null,
          backgroundSource: resolvedBg.source,
          disabledExempt,
          ...(resolvedBg.note ? { note: resolvedBg.note } : {}),
        },
      });
      continue;
    }

    // 2. Gradient background: check all color stops
    if (resolvedBg.source === 'gradient' && resolvedBg.gradientStops?.length) {
      const ratios = resolvedBg.gradientStops.map((stop) => computeWcagContrastRatio(fg, stop));
      const minRatio = Math.min(...ratios);
      const maxRatio = Math.max(...ratios);
      const worstBg = resolvedBg.gradientStops[ratios.indexOf(minRatio)] ?? resolvedBg.color;

      const contrastDetail: A11yContrastDetail = {
        foreground: fg.hex,
        background: `${worstBg.hex} (gradient)`,
        ratio: minRatio,
        requiredRatio,
        aaaRatio,
        isLargeText: isLarge,
        passesAA: minRatio >= requiredRatio,
        passesAAA: minRatio >= aaaRatio,
        backgroundSource: 'gradient',
        disabledExempt,
        note: `Gradient stops range ${minRatio}:1 to ${maxRatio}:1 against ${fg.hex}.`,
      };

      if (disabledExempt) {
        reviewNodes.push({
          nodeId,
          selector,
          tagName: tag,
          label,
          htmlSnippet: snippet,
          failureSummary: `Disabled control exempt from WCAG 1.4.3 AA, ratio ${minRatio}:1.`,
          inShadowDom,
          inIframe,
          contrast: contrastDetail,
        });
      } else if (minRatio < requiredRatio) {
        failingNodes.push({
          nodeId,
          selector,
          tagName: tag,
          label,
          htmlSnippet: snippet,
          failureSummary: `Minimum gradient contrast ${minRatio}:1 is below ${requiredRatio}:1 required for ${isLarge ? 'large' : 'normal'} text.`,
          inShadowDom,
          inIframe,
          contrast: contrastDetail,
        });
      } else {
        reviewNodes.push({
          nodeId,
          selector,
          tagName: tag,
          label,
          htmlSnippet: snippet,
          failureSummary: `Gradient stops pass ${minRatio}:1 statically; verify glyph overlap visually.`,
          inShadowDom,
          inIframe,
          contrast: contrastDetail,
        });
      }
      continue;
    }

    // 3. Solid / Composited background contrast calculation
    const ratio = computeWcagContrastRatio(fg, resolvedBg.color);
    const passesAA = ratio >= requiredRatio;
    const passesAAA = ratio >= aaaRatio;
    const detail: A11yContrastDetail = {
      foreground: fg.hex,
      background: resolvedBg.color.hex,
      ratio,
      requiredRatio,
      aaaRatio,
      isLargeText: isLarge,
      passesAA,
      passesAAA,
      backgroundSource: resolvedBg.source,
      disabledExempt,
      ...(resolvedBg.note ? { note: resolvedBg.note } : {}),
    };

    if (disabledExempt) continue;

    if (!passesAA) {
      failingNodes.push({
        nodeId,
        selector,
        tagName: tag,
        label,
        htmlSnippet: snippet,
        failureSummary: `Contrast ratio ${ratio}:1 (${fg.hex} on ${resolvedBg.color.hex}) is below WCAG AA threshold ${requiredRatio}:1.`,
        inShadowDom,
        inIframe,
        contrast: detail,
      });
    } else if (resolvedBg.source === 'composited' && resolvedBg.note) {
      reviewNodes.push({
        nodeId,
        selector,
        tagName: tag,
        label,
        htmlSnippet: snippet,
        failureSummary: `Estimated ${ratio}:1 (${resolvedBg.note})`,
        inShadowDom,
        inIframe,
        contrast: detail,
      });
    } else if (passingNodes.length < 25) {
      passingNodes.push({
        nodeId,
        selector,
        tagName: tag,
        label,
        htmlSnippet: snippet,
        failureSummary: `Passes WCAG 1.4.3 AA (${ratio}:1 >= ${requiredRatio}:1).`,
        inShadowDom,
        inIframe,
        contrast: detail,
      });
    }
  }

  const findings: A11yFinding[] = [];

  if (failingNodes.length > 0) {
    findings.push({
      id: 'contrast-analyzer:insufficient-contrast:violation',
      ruleId: 'color-contrast',
      title: 'Insufficient text color contrast',
      status: 'violation',
      severity: 'serious',
      wcagCriteria: ['WCAG 1.4.3 Contrast (Minimum) (AA)'],
      category: 'contrast',
      source: 'contrast-analyzer',
      confidence: 'confirmed',
      description:
        'Text foreground and rendered background color contrast falls below WCAG 2.2 AA thresholds (4.5:1 normal, 3:1 large).',
      impactExplanation:
        'Users with low vision, cataracts, or color vision deficiency struggle to read low-contrast text.',
      remediationSummary:
        'Darken or lighten the foreground or background color so contrast reaches >= 4.5:1 (or >= 3.0:1 for >= 24px / 18.66px bold text).',
      codeExample:
        '/* Example AA foreground adjustment */\n.text-muted { color: #e4e4e7; background-color: #18181b; } /* 13.7:1 */',
      nodes: failingNodes,
    });
  }

  if (reviewNodes.length > 0) {
    findings.push({
      id: 'contrast-analyzer:uncertain-background:needs-review',
      ruleId: 'contrast-uncertain-background',
      title: 'Text over gradient, image, or assumed canvas background requires review',
      status: 'needs-review',
      severity: 'moderate',
      wcagCriteria: ['WCAG 1.4.3 Contrast (Minimum) (AA)'],
      category: 'contrast',
      source: 'contrast-analyzer',
      confidence: 'manual-review',
      description:
        'Rendered contrast cannot be fully guaranteed when text sits over gradients, background images, blend modes, or unstyled transparent layers.',
      impactExplanation:
        'Visual contrast can vary wildly across pixels behind text on gradients or photos.',
      remediationSummary:
        'Ensure a solid scrim/overlay or verify worst-case contrast across the entire background area.',
      codeExample:
        '/* Add subtle dark scrim under light text over media */\n.hero-overlay { background: rgba(9, 9, 11, 0.72); color: #ffffff; }',
      nodes: reviewNodes,
    });
  }

  if (passingNodes.length > 0) {
    findings.push({
      id: 'contrast-analyzer:passing-contrast:pass',
      ruleId: 'color-contrast-pass',
      title: 'Text elements passing WCAG AA contrast',
      status: 'pass',
      severity: 'minor',
      wcagCriteria: ['WCAG 1.4.3 Contrast (Minimum) (AA)'],
      category: 'contrast',
      source: 'contrast-analyzer',
      confidence: 'confirmed',
      description:
        'Audited text nodes meet >= 4.5:1 (normal) or >= 3.0:1 (large) contrast against resolved backgrounds.',
      impactExplanation:
        'High contrast maintains legibility across devices and lighting conditions.',
      remediationSummary:
        'No change required; maintain AA or aim for AAA (7:1 / 4.5:1) where possible.',
      nodes: passingNodes,
    });
  }

  return findings;
}
