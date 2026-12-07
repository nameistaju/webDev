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
    issues.push(issue);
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
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: rect.width > measuredWidth + 2 ? 'horizontal-overflow' : 'out-of-bounds',
        severity: 'error',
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

    // 2. Potential clipped/truncated text inside fixed/overflow-hidden containers
    if (
      (style.overflowX === 'hidden' || style.textOverflow === 'ellipsis') &&
      el.clientWidth > 0 &&
      el.scrollWidth > el.clientWidth + 4 &&
      el.children.length === 0 &&
      (el.textContent ?? '').trim().length > 0
    ) {
      addIssue({
        id: `issue-${issues.length + 1}`,
        kind: 'clipped-text',
        severity: 'warning',
        nodeId,
        selector,
        tagName,
        label,
        detail: `Text width (${Math.round(el.scrollWidth)}px) exceeds container width (${Math.round(el.clientWidth)}px) with overflow hidden.`,
        rect: roundedRect,
      });
    }

    // 3. Undersized interactive touch targets on mobile/tablet presets (< 40x40)
    if (isTouchViewport && el.matches(INTERACTIVE_SELECTOR)) {
      const isInlineParagraphLink =
        tagName === 'a' && style.display === 'inline' && el.closest('p, li') !== null;
      if (!isInlineParagraphLink && (rect.width < 36 || rect.height < 36)) {
        addIssue({
          id: `issue-${issues.length + 1}`,
          kind: 'small-touch-target',
          severity: 'info',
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
    capturedAt: new Date().toISOString(),
    limitations,
  };
}
