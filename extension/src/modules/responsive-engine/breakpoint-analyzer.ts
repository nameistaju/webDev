import type { ResponsiveBreakpointHit } from '@wis/shared-types';

const LENGTH_TOKEN_RE = /(\d*\.?\d+)\s*(px|rem|em)/i;

function toPixels(value: number, unit: string, baseFontSizePx = 16): number {
  const lower = unit.toLowerCase();
  if (lower === 'rem' || lower === 'em') {
    return Math.round(value * baseFontSizePx);
  }
  return Math.round(value);
}

export function evaluateMediaQueryWidthMatch(
  mediaText: string,
  widthPx: number,
  baseFontSizePx = 16,
): {
  readonly minWidthPx: number | null;
  readonly maxWidthPx: number | null;
  readonly normalizedPx: number | null;
  readonly activeAtPreset: boolean;
} {
  const minMatch = /\(\s*min-width\s*:\s*([^)]+)\)/i.exec(mediaText);
  const maxMatch = /\(\s*max-width\s*:\s*([^)]+)\)/i.exec(mediaText);

  let minWidthPx: number | null = null;
  let maxWidthPx: number | null = null;

  if (minMatch?.[1]) {
    const token = LENGTH_TOKEN_RE.exec(minMatch[1]);
    if (token?.[1] && token[2]) {
      minWidthPx = toPixels(Number(token[1]), token[2], baseFontSizePx);
    }
  }
  if (maxMatch?.[1]) {
    const token = LENGTH_TOKEN_RE.exec(maxMatch[1]);
    if (token?.[1] && token[2]) {
      maxWidthPx = toPixels(Number(token[1]), token[2], baseFontSizePx);
    }
  }

  let activeAtPreset = true;
  if (minWidthPx !== null && widthPx < minWidthPx) {
    activeAtPreset = false;
  }
  if (maxWidthPx !== null && widthPx > maxWidthPx) {
    activeAtPreset = false;
  }
  if (minWidthPx === null && maxWidthPx === null) {
    activeAtPreset = false;
  }

  return {
    minWidthPx,
    maxWidthPx,
    normalizedPx: minWidthPx ?? maxWidthPx,
    activeAtPreset,
  };
}

export function extractStylesheetBreakpoints(
  doc: Document,
  presetWidthPx: number,
): {
  readonly breakpoints: readonly ResponsiveBreakpointHit[];
  readonly unreadableCrossOriginCount: number;
} {
  const grouped = new Map<string, { ruleCount: number }>();
  let unreadableCrossOriginCount = 0;

  const visitRules = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if ('media' in rule && 'cssRules' in rule) {
        const mediaRule = rule as CSSMediaRule;
        const rawQuery = mediaRule.conditionText || mediaRule.media.mediaText;
        if (rawQuery && /width/i.test(rawQuery)) {
          const prev = grouped.get(rawQuery) ?? { ruleCount: 0 };
          grouped.set(rawQuery, { ruleCount: prev.ruleCount + mediaRule.cssRules.length });
        }
        visitRules(mediaRule.cssRules);
      } else if (
        'cssRules' in rule &&
        typeof (rule as CSSGroupingRule).cssRules === 'object' &&
        (rule as CSSGroupingRule).cssRules !== null
      ) {
        visitRules((rule as CSSGroupingRule).cssRules);
      }
    }
  };

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      visitRules(rules);
    } catch {
      unreadableCrossOriginCount += 1;
    }
  }

  const hits: ResponsiveBreakpointHit[] = [];
  for (const [rawQuery, meta] of grouped.entries()) {
    const evaluated = evaluateMediaQueryWidthMatch(rawQuery, presetWidthPx);
    hits.push({
      rawQuery,
      normalizedPx: evaluated.normalizedPx,
      minWidthPx: evaluated.minWidthPx,
      maxWidthPx: evaluated.maxWidthPx,
      activeAtPreset: evaluated.activeAtPreset,
      ruleCount: meta.ruleCount,
    });
  }

  hits.sort((a, b) => (a.normalizedPx ?? 99999) - (b.normalizedPx ?? 99999));
  return {
    breakpoints: hits,
    unreadableCrossOriginCount,
  };
}
