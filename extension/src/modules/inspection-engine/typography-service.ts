import type {
  FontFamilyUsage,
  TypographyCombination,
  TypographyExtractionResult,
} from '@wis/shared-types';
import { parseCssColor } from '../css-engine/index.js';
import { scanAccessibleDom } from '../dom-engine/index.js';

interface MutableCombo {
  readonly combo: Omit<TypographyCombination, 'count' | 'sampleTags'>;
  count: number;
  readonly sampleTags: Set<string>;
}

function hasDirectReadableText(element: Element): boolean {
  for (const node of Array.from(element.childNodes)) {
    if (
      node.nodeType === Node.TEXT_NODE &&
      node.textContent &&
      node.textContent.trim().length > 0
    ) {
      return true;
    }
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value.trim().length > 0 || element.placeholder.trim().length > 0;
  }
  return false;
}

export function extractPageTypography(topDocument: Document): TypographyExtractionResult {
  const traversal = scanAccessibleDom(topDocument);
  const comboMap = new Map<string, MutableCombo>();
  const familyCounts = new Map<string, number>();

  for (const { element } of traversal.nodes) {
    const tag = element.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
    if (!hasDirectReadableText(element)) continue;

    const computed = getComputedStyle(element);
    if (computed.display === 'none' || computed.visibility === 'hidden') continue;

    const fontFamily = computed.fontFamily || 'sans-serif';
    const fontSize = computed.fontSize || '16px';
    const fontWeight = computed.fontWeight || '400';
    const lineHeight = computed.lineHeight || 'normal';
    const letterSpacing = computed.letterSpacing || 'normal';
    const textTransform = computed.textTransform || 'none';
    const textDecoration = computed.textDecorationLine || computed.textDecoration || 'none';
    const textAlign = computed.textAlign || 'start';
    const colorCss = computed.color || 'rgb(0, 0, 0)';
    const colorHex = parseCssColor(colorCss)?.hex ?? colorCss;

    const key = [
      fontFamily,
      fontSize,
      fontWeight,
      lineHeight,
      letterSpacing,
      textTransform,
      textDecoration,
      textAlign,
      colorHex,
    ].join('|');

    const primaryFamily =
      fontFamily
        .split(',')[0]
        ?.trim()
        .replace(/^["']|["']$/g, '') ?? fontFamily;
    familyCounts.set(primaryFamily, (familyCounts.get(primaryFamily) ?? 0) + 1);

    const existing = comboMap.get(key);
    if (existing) {
      existing.count += 1;
      if (existing.sampleTags.size < 4) {
        existing.sampleTags.add(tag);
      }
    } else {
      comboMap.set(key, {
        combo: {
          key,
          fontFamily,
          fontSize,
          fontWeight,
          lineHeight,
          letterSpacing,
          textTransform,
          textDecoration,
          textAlign,
          colorHex,
          colorCss,
        },
        count: 1,
        sampleTags: new Set([tag]),
      });
    }
  }

  const combinations: TypographyCombination[] = Array.from(comboMap.values())
    .map((entry) => ({
      ...entry.combo,
      count: entry.count,
      sampleTags: Array.from(entry.sampleTags),
    }))
    .sort((a, b) => b.count - a.count);

  const families: FontFamilyUsage[] = Array.from(familyCounts.entries())
    .map(([family, count]) => ({ family, count }))
    .sort((a, b) => b.count - a.count);

  return {
    combinations,
    families,
    scannedElements: traversal.nodes.length,
    limitations: traversal.limitations,
  };
}
