import type { AnimationScanResult } from '@wis/shared-types';
import { extractStylesheetMotionMetadata } from './keyframe-extractor.js';

export interface InteractiveStateDelta {
  readonly selector: string;
  readonly pseudoState: ':hover' | ':focus-visible' | ':focus' | ':active';
  readonly declarations: Readonly<Record<string, string>>;
  readonly source: string;
}

export interface MotionEasingToken {
  readonly raw: string;
  readonly count: number;
  readonly bezier: readonly [number, number, number, number] | null;
  readonly feel: string;
}

export interface LayoutThrashWarning {
  readonly selectorOrName: string;
  readonly properties: readonly string[];
  readonly recommendation: string;
}

export interface ScrollDrivenCue {
  readonly selector: string;
  readonly timeline: string;
  readonly range?: string;
}

export interface MotionSystemSummary {
  readonly durations: readonly string[];
  readonly easings: readonly MotionEasingToken[];
  readonly hoverDeltas: readonly InteractiveStateDelta[];
  readonly scrollDriven: readonly ScrollDrivenCue[];
  readonly layoutThrashWarnings: readonly LayoutThrashWarning[];
  readonly keyframeCssBlocks: readonly string[];
  readonly hasReducedMotionSupport: boolean;
}

const MAX_HOVER_DELTAS = 50;
const MAX_KEYFRAME_BLOCKS = 12;

const TRACKED_HOVER_PROPS = new Set([
  'transform',
  'opacity',
  'background',
  'background-color',
  'border-color',
  'box-shadow',
  'color',
  'scale',
  'translate',
  'filter',
  'backdrop-filter',
  'outline-color',
]);

const LAYOUT_THRASH_PROPS = new Set([
  'width',
  'height',
  'min-width',
  'max-width',
  'min-height',
  'max-height',
  'top',
  'left',
  'right',
  'bottom',
  'margin',
  'margin-top',
  'margin-left',
  'padding',
  'padding-top',
  'font-size',
  'border-width',
]);

const NAMED_BEZIERS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  linear: [0, 0, 1, 1],
};

export function parseCubicBezier(raw: string): readonly [number, number, number, number] | null {
  const lower = raw.trim().toLowerCase();
  const named = NAMED_BEZIERS[lower];
  if (named) return named;
  const match =
    /cubic-bezier\(\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*,\s*(-?\d*\.?\d+)\s*\)/i.exec(
      lower,
    );
  if (!match) return null;
  const coords = [
    Number.parseFloat(match[1]!),
    Number.parseFloat(match[2]!),
    Number.parseFloat(match[3]!),
    Number.parseFloat(match[4]!),
  ] as const;
  return coords.every(Number.isFinite) ? coords : null;
}

function classifyBezierFeel(
  raw: string,
  bezier: readonly [number, number, number, number] | null,
): string {
  if (!bezier) return 'Custom';
  const [x1, y1, x2, y2] = bezier;
  if (raw.trim().toLowerCase() === 'linear') return 'Linear / Ambient';
  if (y2 > 1 || y1 < 0) return 'Spring / Overshoot';
  if (x1 <= 0.22 && x2 <= 0.35 && y2 >= 0.95) return 'Snappy Deceleration';
  if (x1 >= 0.38 && x2 <= 0.65) return 'Smooth Standard';
  return 'Decelerated';
}

function detectPseudoState(
  selector: string,
): ':hover' | ':focus-visible' | ':focus' | ':active' | null {
  if (selector.includes(':hover')) return ':hover';
  if (selector.includes(':focus-visible')) return ':focus-visible';
  if (selector.includes(':active')) return ':active';
  if (selector.includes(':focus')) return ':focus';
  return null;
}

function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  return (
    (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) ||
    (rule.type === 1 && 'selectorText' in rule)
  );
}

export function extractMotionSystem(
  doc: Document,
  scanResult?: AnimationScanResult | null,
): MotionSystemSummary {
  const durationCounts = new Map<string, number>();
  const easingCounts = new Map<string, number>();
  const hoverDeltas: InteractiveStateDelta[] = [];
  const scrollDriven: ScrollDrivenCue[] = [];
  const thrashMap = new Map<string, Set<string>>();

  const recordTiming = (dur: string, ease: string) => {
    const cleanDur = dur.trim();
    if (cleanDur && cleanDur !== '0s' && cleanDur !== '0ms') {
      durationCounts.set(cleanDur, (durationCounts.get(cleanDur) ?? 0) + 1);
    }
    const cleanEase = ease.trim();
    if (cleanEase && cleanEase !== 'none') {
      easingCounts.set(cleanEase, (easingCounts.get(cleanEase) ?? 0) + 1);
    }
  };

  const walkRules = (rules: CSSRuleList, source: string) => {
    for (let i = 0; i < rules.length; i += 1) {
      const rule = rules[i];
      if (!rule) continue;

      if (isStyleRule(rule)) {
        const selector = rule.selectorText || '';
        const style = rule.style;

        const tDur = style.getPropertyValue('transition-duration');
        const tEase = style.getPropertyValue('transition-timing-function');
        const aDur = style.getPropertyValue('animation-duration');
        const aEase = style.getPropertyValue('animation-timing-function');
        if (tDur || tEase) recordTiming(tDur, tEase);
        if (aDur || aEase) recordTiming(aDur, aEase);

        // Check transition properties for layout thrashing
        const tProp = style.getPropertyValue('transition-property');
        if (tProp) {
          for (const p of tProp.split(',').map((s) => s.trim().toLowerCase())) {
            if (LAYOUT_THRASH_PROPS.has(p)) {
              const set = thrashMap.get(selector || 'transition') ?? new Set<string>();
              set.add(p);
              thrashMap.set(selector || 'transition', set);
            }
          }
        }

        // CSS Scroll-Driven Animations
        const timeline = style.getPropertyValue('animation-timeline').trim();
        if (timeline && timeline !== 'auto' && timeline !== 'none' && scrollDriven.length < 16) {
          const range = style.getPropertyValue('animation-range').trim();
          scrollDriven.push({
            selector: selector.slice(0, 100),
            timeline,
            ...(range ? { range } : {}),
          });
        }

        // Interactive :hover / :focus-visible / :active state deltas
        const pseudo = detectPseudoState(selector);
        if (pseudo && hoverDeltas.length < MAX_HOVER_DELTAS) {
          const decls: Record<string, string> = {};
          for (let j = 0; j < style.length; j += 1) {
            const prop = style.item(j);
            if (!TRACKED_HOVER_PROPS.has(prop)) continue;
            const val = style.getPropertyValue(prop).trim();
            if (val) decls[prop] = val;
          }
          if (Object.keys(decls).length > 0) {
            hoverDeltas.push({
              selector: selector.slice(0, 120),
              pseudoState: pseudo,
              declarations: decls,
              source,
            });
          }
        }
        continue;
      }

      if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
        walkRules((rule as CSSGroupingRule).cssRules, source);
      }
    }
  };

  if (doc.styleSheets) {
    for (const sheet of Array.from(doc.styleSheets)) {
      const owner = sheet.ownerNode;
      if (
        owner instanceof Element &&
        owner.closest('#wis-shadow-host, [data-wis-ui="true"], web-inspector-studio-host') !== null
      ) {
        continue;
      }
      try {
        walkRules(sheet.cssRules, sheet.href || 'inline <style>');
      } catch {
        // Cross-origin stylesheet skipped safely
      }
    }
  }

  // Merge metadata from existing keyframe extractor & optional scan result
  const meta = extractStylesheetMotionMetadata([doc]);
  const keyframeCssBlocks: string[] = [];
  for (const kf of meta.keyframeRules.slice(0, MAX_KEYFRAME_BLOCKS)) {
    if (kf.rawCssText) keyframeCssBlocks.push(kf.rawCssText);
    for (const step of kf.steps) {
      for (const prop of step.properties) {
        if (LAYOUT_THRASH_PROPS.has(prop.property.toLowerCase())) {
          const key = `@keyframes ${kf.name}`;
          const set = thrashMap.get(key) ?? new Set<string>();
          set.add(prop.property.toLowerCase());
          thrashMap.set(key, set);
        }
      }
    }
  }

  if (scanResult) {
    for (const entry of scanResult.entries) {
      if (entry.durationMs !== null && entry.durationMs > 0) {
        const label = `${Math.round(entry.durationMs)}ms`;
        durationCounts.set(label, (durationCounts.get(label) ?? 0) + 1);
      }
      if (entry.easing && entry.easing !== 'none') {
        easingCounts.set(entry.easing, (easingCounts.get(entry.easing) ?? 0) + 1);
      }
    }
  }

  // Check scroll-reveal DOM cues cleanly (bounded)
  if (doc.body && scrollDriven.length < 16) {
    const revealEls = doc.body.querySelectorAll(
      '[data-aos], [data-scroll], [data-framer-appear-id]',
    );
    if (revealEls.length > 0) {
      scrollDriven.push({
        selector: `${revealEls.length} element(s) with scroll-reveal attributes`,
        timeline: 'DOM attribute trigger (data-aos / data-scroll / data-framer-appear-id)',
      });
    }
  }

  const durations = Array.from(durationCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([d]) => d);

  const easings: MotionEasingToken[] = Array.from(easingCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([raw, count]) => {
      const bezier = parseCubicBezier(raw);
      return {
        raw,
        count,
        bezier,
        feel: classifyBezierFeel(raw, bezier),
      };
    });

  const layoutThrashWarnings: LayoutThrashWarning[] = Array.from(thrashMap.entries())
    .slice(0, 12)
    .map(([selectorOrName, props]) => ({
      selectorOrName,
      properties: Array.from(props),
      recommendation:
        'Animate GPU-composited `transform` and `opacity` instead of layout-triggering properties to keep 60fps smooth.',
    }));

  return {
    durations,
    easings,
    hoverDeltas,
    scrollDriven,
    layoutThrashWarnings,
    keyframeCssBlocks,
    hasReducedMotionSupport: meta.reducedMotionRules.length > 0,
  };
}

export function formatMotionSystemSpec(summary: MotionSystemSummary): string {
  const lines: string[] = ['MOTION & INTERACTION SYSTEM (measured from live stylesheets)'];

  if (summary.durations.length > 0) {
    lines.push(`- Duration tokens: ${summary.durations.join(', ')}`);
  }
  if (summary.easings.length > 0) {
    lines.push(
      `- Easing curves: ${summary.easings.map((e) => `${e.raw} (${e.feel})`).join(' | ')}`,
    );
  }
  if (summary.scrollDriven.length > 0) {
    lines.push(
      `- Scroll-driven motion: ${summary.scrollDriven
        .slice(0, 4)
        .map((s) => `${s.selector} -> ${s.timeline}`)
        .join('; ')}`,
    );
  }

  if (summary.hoverDeltas.length > 0) {
    lines.push('', 'INTERACTIVE STATE DELTAS (:hover / :focus-visible)');
    for (const d of summary.hoverDeltas.slice(0, 8)) {
      const decls = Object.entries(d.declarations)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
      lines.push(`- ${d.selector} { ${decls} }`);
    }
  }

  if (summary.keyframeCssBlocks.length > 0) {
    lines.push('', 'MEASURED @KEYFRAMES', ...summary.keyframeCssBlocks.slice(0, 4));
  }

  if (summary.layoutThrashWarnings.length > 0) {
    lines.push('', 'MOTION PERFORMANCE WARNINGS');
    for (const w of summary.layoutThrashWarnings.slice(0, 4)) {
      lines.push(
        `- ${w.selectorOrName} animates [${w.properties.join(', ')}] -> prefer GPU transform/opacity.`,
      );
    }
  }

  lines.push(
    '',
    'ACCESSIBILITY',
    summary.hasReducedMotionSupport
      ? '- Preserves @media (prefers-reduced-motion: reduce) guard observed on this page.'
      : '- Add @media (prefers-reduced-motion: reduce) to disable non-essential motion cleanly.',
  );

  return lines.join('\n');
}
