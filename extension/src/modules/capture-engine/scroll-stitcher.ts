export interface ScrollTargetInfo {
  readonly kind: 'window' | 'element';
  readonly element: HTMLElement | null;
  readonly selector: string | null;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly initialScrollLeft: number;
  readonly initialScrollTop: number;
  readonly targetRect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface FixedElementHandle {
  readonly element: HTMLElement;
  readonly position: string;
  readonly prevVisibility: string;
  readonly prevOpacity: string;
}

function buildSimpleSelector(el: HTMLElement): string {
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const classes = Array.from(el.classList).slice(0, 2).join('.');
  return classes ? `${tag}.${classes}` : tag;
}

export function detectPrimaryScrollTarget(doc: Document, win: Window): ScrollTargetInfo {
  const rootEl = doc.documentElement;
  const docScrollHeight = Math.max(
    rootEl.scrollHeight,
    doc.body ? doc.body.scrollHeight : 0,
    win.innerHeight,
  );
  const docScrollWidth = Math.max(
    rootEl.scrollWidth,
    doc.body ? doc.body.scrollWidth : 0,
    win.innerWidth,
  );

  // If the window itself scrolls meaningfully, prefer window scrolling.
  if (docScrollHeight > win.innerHeight + 16) {
    return {
      kind: 'window',
      element: null,
      selector: null,
      clientWidth: win.innerWidth,
      clientHeight: win.innerHeight,
      scrollWidth: docScrollWidth,
      scrollHeight: docScrollHeight,
      initialScrollLeft: win.scrollX,
      initialScrollTop: win.scrollY,
      targetRect: { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight },
    };
  }

  // Otherwise check for a primary nested scroll container (SPA / pinned-body layout).
  let bestCandidate: HTMLElement | null = null;
  let bestScore = 0;

  const elements = Array.from(doc.body ? doc.body.querySelectorAll<HTMLElement>('*') : []);
  for (let i = 0; i < Math.min(elements.length, 600); i += 1) {
    const el = elements[i];
    if (!el || el.tagName === 'WEB-INSPECTOR-STUDIO-HOST') continue;
    if (el.scrollHeight <= el.clientHeight + 24) continue;
    if (el.clientHeight < win.innerHeight * 0.4 || el.clientWidth < win.innerWidth * 0.4) continue;
    const style = win.getComputedStyle(el);
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll') continue;
    const areaScore = el.clientWidth * el.scrollHeight;
    if (areaScore > bestScore) {
      bestScore = areaScore;
      bestCandidate = el;
    }
  }

  if (bestCandidate) {
    const rect = bestCandidate.getBoundingClientRect();
    return {
      kind: 'element',
      element: bestCandidate,
      selector: buildSimpleSelector(bestCandidate),
      clientWidth: bestCandidate.clientWidth,
      clientHeight: bestCandidate.clientHeight,
      scrollWidth: bestCandidate.scrollWidth,
      scrollHeight: bestCandidate.scrollHeight,
      initialScrollLeft: bestCandidate.scrollLeft,
      initialScrollTop: bestCandidate.scrollTop,
      targetRect: {
        left: Math.max(0, Math.round(rect.left)),
        top: Math.max(0, Math.round(rect.top)),
        width: Math.max(1, Math.round(rect.width)),
        height: Math.max(1, Math.round(rect.height)),
      },
    };
  }

  return {
    kind: 'window',
    element: null,
    selector: null,
    clientWidth: win.innerWidth,
    clientHeight: win.innerHeight,
    scrollWidth: docScrollWidth,
    scrollHeight: docScrollHeight,
    initialScrollLeft: win.scrollX,
    initialScrollTop: win.scrollY,
    targetRect: { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight },
  };
}

export function findFixedAndStickyElements(doc: Document, win: Window): FixedElementHandle[] {
  const handles: FixedElementHandle[] = [];
  const elements = Array.from(doc.querySelectorAll<HTMLElement>('*'));
  for (let i = 0; i < Math.min(elements.length, 1500); i += 1) {
    const el = elements[i];
    if (!el || el.tagName === 'WEB-INSPECTOR-STUDIO-HOST') continue;
    const style = win.getComputedStyle(el);
    if (style.position === 'fixed' || style.position === 'sticky') {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      handles.push({
        element: el,
        position: style.position,
        prevVisibility: el.style.visibility,
        prevOpacity: el.style.opacity,
      });
    }
  }
  return handles;
}

export function hideFixedElements(handles: readonly FixedElementHandle[]): void {
  for (const h of handles) {
    h.element.style.setProperty('visibility', 'hidden', 'important');
    h.element.style.setProperty('opacity', '0', 'important');
  }
}

export function restoreFixedElements(handles: readonly FixedElementHandle[]): void {
  for (const h of handles) {
    if (h.prevVisibility) {
      h.element.style.setProperty('visibility', h.prevVisibility);
    } else {
      h.element.style.removeProperty('visibility');
    }
    if (h.prevOpacity) {
      h.element.style.setProperty('opacity', h.prevOpacity);
    } else {
      h.element.style.removeProperty('opacity');
    }
  }
}

export function computeVerticalSliceOffsets(scrollHeight: number, clientHeight: number): number[] {
  if (clientHeight <= 0 || scrollHeight <= clientHeight) {
    return [0];
  }
  const offsets: number[] = [];
  const maxOffset = Math.max(0, scrollHeight - clientHeight);
  let y = 0;
  while (y < maxOffset) {
    offsets.push(y);
    y += clientHeight;
    if (offsets.length >= 24) break; // Safe hard cap (~24 viewports max)
  }
  if (offsets[offsets.length - 1] !== maxOffset && offsets.length < 24) {
    offsets.push(maxOffset);
  }
  return offsets;
}

export function scrollTargetTo(target: ScrollTargetInfo, left: number, top: number): void {
  if (target.kind === 'element' && target.element) {
    target.element.scrollLeft = left;
    target.element.scrollTop = top;
    return;
  }
  window.scrollTo({ left, top, behavior: 'instant' as ScrollBehavior });
}
