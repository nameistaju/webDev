import type {
  ResponsiveAuditResult,
  ResponsiveLayoutIssue,
  ResponsivePreset,
} from '@wis/shared-types';
import { buildCssSelector, type DomNodeRegistry } from '../dom-engine/index.js';
import { extractStylesheetBreakpoints } from './breakpoint-analyzer.js';

const MAX_ELEMENTS_SCANNED = 900;
const MAX_REPORTED_ISSUES = 60;
const INTERACTIVE_SELECTOR =
  'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]';

function isElementVisible(el: HTMLElement, win: Window): boolean {
  const style = win.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0.5 && rect.height > 0.5;
}

function summarizeElementLabel(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase();
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32);
  if (el.id) return `${tag}#${el.id}${text ? ` (“${text}”)` : ''}`;
  if (text) return `${tag} “${text}”`;
  const firstClass = Array.from(el.classList)[0];
  return firstClass ? `${tag}.${firstClass}` : tag;
}

export function runResponsiveLayoutAudit(
  doc: Document,
  win: Window,
  preset: ResponsivePreset,
  environmentMode: 'real-tab' | 'simulated-frame',
  registry?: DomNodeRegistry,
): ResponsiveAuditResult {
  const rootEl = doc.documentElement;
  const measuredWidth = Math.max(1, Math.round(win.innerWidth || preset.width));
  const measuredHeight = Math.max(1, Math.round(win.innerHeight || preset.height));
  if (!rootEl) {
    return {
      preset,
      environmentMode,
      measuredWidth,
      measuredHeight,
      documentScrollWidth: measuredWidth,
      documentScrollHeight: measuredHeight,
      horizontalOverflowPx: 0,
      hasHorizontalOverflow: false,
      issues: [],
      breakpoints: [],
      capturedAt: new Date().toISOString(),
      limitations: ['Target document has no root element ready for layout audit yet.'],
    };
  }
  const documentScrollWidth = Math.max(
    measuredWidth,
    Math.round(rootEl.scrollWidth),
    doc.body ? Math.round(doc.body.scrollWidth) : 0,
  );
  const documentScrollHeight = Math.max(
    measuredHeight,
    Math.round(rootEl.scrollHeight),
    doc.body ? Math.round(doc.body.scrollHeight) : 0,
  );
  const horizontalOverflowPx = Math.max(0, documentScrollWidth - measuredWidth);
  const hasHorizontalOverflow = horizontalOverflowPx > 2;

  const issues: ResponsiveLayoutIssue[] = [];
  const seenKeys = new Set<string>();
  const isTouchViewport = preset.width < 1024;

  const addIssue = (issue: ResponsiveLayoutIssue) => {
    const key = `${issue.kind}:${issue.selector}`;
    if (seenKeys.has(key) || issues.length >= MAX_REPORTED_ISSUES) return;
    seenKeys.add(key);
    issues.push({
      ...issue,
      viewportWidth: preset.width,
      viewportHeight: preset.height,
    });
  };

  const candidates = Array.from(doc.body ? doc.body.querySelectorAll<HTMLElement>('*') : []);
  const limit = Math.min(candidates.length, MAX_ELEMENTS_SCANNED);

  for (let i = 0; i < limit; i += 1) {
    const el = candidates[i];
    if (!el || el.tagName === 'WEB-INSPECTOR-STUDIO-HOST') continue;
    if (!isElementVisible(el, win)) continue;

    const rect = el.getBoundingClientRect();
    const style = win.getComputedStyle(el);
    const nodeId = registry ? registry.getOrAssignId(el) : `resp-node-${i}`;
    const selector = buildCssSelector(el);
    const tagName = el.tagName.toLowerCase();
    const label = summarizeElementLabel(el);

    const roundedRect = {
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      top: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };

    // 1. Element extends horizontally past viewport bounds
    if (rect.right > measuredWidth + 2 || rect.left < -2) {
      const overRight = Math.max(0, Math.round(rect.right - measuredWidth));
      const overLeft = Math.max(0, Math.round(-rect.left));
      const fullOverflow = rect.width > measuredWidth + 2;
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: fullOverflow ? 'horizontal-overflow' : 'out-of-bounds',
        severity: 'error',
        certainty: 'confirmed',
        suggestedFix: fullOverflow
          ? 'Constrain width with max-width: 100%, box-sizing: border-box, or fluid grid/flex tracks.'
          : 'Inspect horizontal positioning (margin/transform/left/right) so the element stays inside viewport bounds.',
        nodeId,
        selector,
        tagName,
        label,
        detail:
          overRight > 0
            ? `Extends ${overRight}px beyond the ${measuredWidth}px right viewport edge (width ${roundedRect.width}px).`
            : `Positioned ${overLeft}px past the left viewport edge.`,
        rect: roundedRect,
      });
    }

    // 2. Oversized image geometry or high-res mobile payload
    if (tagName === 'img') {
      const img = el as HTMLImageElement;
      const parentWidth = el.parentElement?.clientWidth ?? measuredWidth;
      if (rect.width > measuredWidth + 2 || (parentWidth > 0 && rect.width > parentWidth + 4)) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'oversized-image',
          severity: 'error',
          certainty: 'confirmed',
          suggestedFix: 'Apply max-width: 100%; height: auto; on responsive images.',
          nodeId,
          selector,
          tagName,
          label,
          detail: `Image renders at ${roundedRect.width}px wide, exceeding its ${Math.min(measuredWidth, parentWidth)}px container/viewport.`,
          rect: roundedRect,
        });
      } else if (
        img.naturalWidth > 0 &&
        rect.width > 0 &&
        img.naturalWidth > Math.max(measuredWidth * 1.8, rect.width * 2.5)
      ) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'oversized-image',
          severity: 'info',
          certainty: 'heuristic',
          suggestedFix:
            'Add responsive srcset and sizes attributes to avoid shipping desktop bitmaps to smaller screens.',
          nodeId,
          selector,
          tagName,
          label,
          detail: `Image natural width (${img.naturalWidth}px) is over 2.5× its rendered width (${roundedRect.width}px).`,
          rect: roundedRect,
        });
      }
    }

    // 3. Rigid pixel fixed-width / min-width containers pushing past small viewports
    const parsedMinW = Number.parseFloat(style.minWidth);
    const parsedW = Number.parseFloat(style.width);
    if (
      tagName !== 'html' &&
      tagName !== 'body' &&
      tagName !== 'img' &&
      tagName !== 'svg' &&
      ((Number.isFinite(parsedMinW) && parsedMinW > measuredWidth + 2) ||
        (el.style.width.endsWith('px') && Number.isFinite(parsedW) && parsedW > measuredWidth + 2))
    ) {
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: 'fixed-width-layout',
        severity: 'error',
        certainty: 'confirmed',
        suggestedFix:
          'Replace fixed px width/min-width with max-width: 100% or fluid clamp()/percentage widths.',
        nodeId,
        selector,
        tagName,
        label,
        detail: `Fixed pixel sizing (${Math.round(Math.max(parsedMinW || 0, parsedW || 0))}px) exceeds ${measuredWidth}px viewport width.`,
        rect: roundedRect,
      });
    }

    // 4. Clipped text vs unclipped horizontal text overflow
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 4) {
      const hasHiddenOverflow = style.overflowX === 'hidden' || style.textOverflow === 'ellipsis';
      const hasTrimmedText = (el.textContent ?? '').trim().length > 0;
      if (hasHiddenOverflow && el.children.length === 0 && hasTrimmedText) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'clipped-text',
          severity: 'warning',
          certainty: 'confirmed',
          suggestedFix:
            'Allow wrapping (white-space: normal) or increase container width / responsive font-size.',
          nodeId,
          selector,
          tagName,
          label,
          detail: `Text width (${Math.round(el.scrollWidth)}px) exceeds container width (${Math.round(el.clientWidth)}px) with overflow hidden.`,
          rect: roundedRect,
        });
      } else if (
        !hasHiddenOverflow &&
        el.children.length === 0 &&
        hasTrimmedText &&
        (style.whiteSpace === 'nowrap' || el.scrollWidth > measuredWidth + 2)
      ) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'text-overflow',
          severity: 'warning',
          certainty: el.scrollWidth > measuredWidth + 2 ? 'confirmed' : 'heuristic',
          suggestedFix:
            'Use overflow-wrap: anywhere or allow line wrapping instead of nowrap on narrow viewports.',
          nodeId,
          selector,
          tagName,
          label,
          detail: `Unwrapped text width (${Math.round(el.scrollWidth)}px) overflows ${Math.round(el.clientWidth)}px box.`,
          rect: roundedRect,
        });
      }
    }

    // 5. Flex-wrap horizontal overflow
    if (
      (style.display === 'flex' || style.display === 'inline-flex') &&
      style.flexWrap === 'nowrap' &&
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 4
    ) {
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: 'flex-wrap-issue',
        severity: 'warning',
        certainty: 'confirmed',
        suggestedFix: 'Enable flex-wrap: wrap or set min-width: 0 on flex children.',
        nodeId,
        selector,
        tagName,
        label,
        detail: `No-wrap flex row (${Math.round(el.scrollWidth)}px content) overflows ${Math.round(el.clientWidth)}px container.`,
        rect: roundedRect,
      });
    }

    // 6. CSS Grid track overflow
    if (
      (style.display === 'grid' || style.display === 'inline-grid') &&
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 4
    ) {
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: 'grid-overflow',
        severity: 'warning',
        certainty: 'confirmed',
        suggestedFix:
          'Use minmax(0, 1fr) or collapse grid columns on narrow viewports via @media rules.',
        nodeId,
        selector,
        tagName,
        label,
        detail: `Grid tracks require ${Math.round(el.scrollWidth)}px inside a ${Math.round(el.clientWidth)}px container.`,
        rect: roundedRect,
      });
    }

    // 7. Fixed / sticky bar overlap risk on narrow/short screens
    if (
      (style.position === 'fixed' || style.position === 'sticky') &&
      (rect.height > Math.max(120, measuredHeight * 0.28) || rect.width > measuredWidth + 2)
    ) {
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: 'fixed-sticky-overlap',
        severity: 'warning',
        certainty: rect.width > measuredWidth + 2 ? 'confirmed' : 'heuristic',
        suggestedFix:
          'Reduce sticky/fixed height on compact viewports or switch to static positioning below mobile breakpoints.',
        nodeId,
        selector,
        tagName,
        label,
        detail: `${style.position} element occupies ${roundedRect.width}×${roundedRect.height}px of the ${measuredWidth}×${measuredHeight}px viewport.`,
        rect: roundedRect,
      });
    }

    // 8. Undersized interactive touch targets on mobile/tablet presets (< 36px)
    if (isTouchViewport && el.matches(INTERACTIVE_SELECTOR)) {
      const isInlineParagraphLink =
        tagName === 'a' && style.display === 'inline' && el.closest('p, li') !== null;
      if (!isInlineParagraphLink && (rect.width < 36 || rect.height < 36)) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'small-touch-target',
          severity: 'info',
          certainty: 'confirmed',
          suggestedFix: 'Increase tap target padding or min-height/min-width to at least 40×40px.',
          nodeId,
          selector,
          tagName,
          label,
          detail: `Interactive control measures ${roundedRect.width}×${roundedRect.height}px (recommended >= 40×40px for touch).`,
          rect: roundedRect,
        });
      }
    }
  }

  const bpAnalysis = extractStylesheetBreakpoints(doc, preset.width);
  const limitations: string[] = [];

  if (bpAnalysis.unreadableCrossOriginCount > 0) {
    limitations.push(
      `${bpAnalysis.unreadableCrossOriginCount} cross-origin stylesheet(s) could not be read for @media rules due to browser CORS restrictions.`,
    );
  }
  if (environmentMode === 'simulated-frame') {
    limitations.push(
      'Simulated preview frame uses an isolated static HTML/CSS snapshot at the preset width; interactive host JavaScript and external runtime state do not execute inside the simulation frame.',
    );
  } else {
    limitations.push(
      'Real-tab testing resizes the actual browser window via chrome.windows.update (not hardware device emulation or custom User-Agent spoofing).',
    );
  }

  return {
    preset,
    environmentMode,
    measuredWidth,
    measuredHeight,
    documentScrollWidth,
    documentScrollHeight,
    horizontalOverflowPx,
    hasHorizontalOverflow,
    issues,
    breakpoints: bpAnalysis.breakpoints,
    unreadableCrossOriginCount: bpAnalysis.unreadableCrossOriginCount,
    capturedAt: new Date().toISOString(),
    limitations,
  };
}

export interface ResponsiveAuditComparison {
  readonly baselineLabel: string;
  readonly candidateLabel: string;
  readonly widthDelta: number;
  readonly overflowDeltaPx: number;
  readonly introducedIssues: readonly ResponsiveLayoutIssue[];
  readonly resolvedIssues: readonly ResponsiveLayoutIssue[];
  readonly persistentIssues: readonly ResponsiveLayoutIssue[];
}

export function compareResponsiveAudits(
  baseline: ResponsiveAuditResult,
  candidate: ResponsiveAuditResult,
): ResponsiveAuditComparison {
  const keyOf = (i: ResponsiveLayoutIssue) => `${i.kind}:${i.selector}`;
  const baseKeys = new Set(baseline.issues.map(keyOf));
  const candKeys = new Set(candidate.issues.map(keyOf));

  return {
    baselineLabel: `${baseline.preset.name} (${baseline.preset.width}×${baseline.preset.height})`,
    candidateLabel: `${candidate.preset.name} (${candidate.preset.width}×${candidate.preset.height})`,
    widthDelta: candidate.preset.width - baseline.preset.width,
    overflowDeltaPx: candidate.horizontalOverflowPx - baseline.horizontalOverflowPx,
    introducedIssues: candidate.issues.filter((i) => !baseKeys.has(keyOf(i))),
    resolvedIssues: baseline.issues.filter((i) => !candKeys.has(keyOf(i))),
    persistentIssues: candidate.issues.filter((i) => baseKeys.has(keyOf(i))),
  };
}
