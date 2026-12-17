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
  readonly placement: 'top' | 'bottom' | 'floating';
  readonly prevVisibility: string;
  readonly prevOpacity: string;
  readonly prevTransition: string;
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
  const vh = Math.max(1, win.innerHeight);
  for (let i = 0; i < Math.min(elements.length, 3500); i += 1) {
    const el = elements[i];
    if (!el || el.tagName === 'WEB-INSPECTOR-STUDIO-HOST') continue;
    const style = win.getComputedStyle(el);
    if (style.position === 'fixed' || style.position === 'sticky') {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const placement: FixedElementHandle['placement'] =
        rect.bottom >= vh * 0.65 && rect.top >= vh * 0.4
          ? 'bottom'
          : rect.top <= vh * 0.4
            ? 'top'
            : 'floating';
      handles.push({
        element: el,
        position: style.position,
        placement,
        prevVisibility: el.style.visibility,
        prevOpacity: el.style.opacity,
        prevTransition: el.style.transition,
      });
    }
  }
  return handles;
}

function applyHiddenState(handle: FixedElementHandle, hide: boolean): void {
  const { element } = handle;
  if (hide) {
    element.style.setProperty('transition', 'none', 'important');
    element.style.setProperty('visibility', 'hidden', 'important');
    element.style.setProperty('opacity', '0', 'important');
    return;
  }
  if (handle.prevVisibility) {
    element.style.setProperty('visibility', handle.prevVisibility);
  } else {
    element.style.removeProperty('visibility');
  }
  if (handle.prevOpacity) {
    element.style.setProperty('opacity', handle.prevOpacity);
  } else {
    element.style.removeProperty('opacity');
  }
  if (handle.prevTransition) {
    element.style.setProperty('transition', handle.prevTransition);
  } else {
    element.style.removeProperty('transition');
  }
}

export function setFixedElementsVisibility(
  handles: readonly FixedElementHandle[],
  visibleGroups: { readonly top: boolean; readonly bottom: boolean; readonly floating: boolean },
): void {
  for (const h of handles) {
    applyHiddenState(h, !visibleGroups[h.placement]);
  }
}

export function hideFixedElements(handles: readonly FixedElementHandle[]): void {
  for (const h of handles) {
    applyHiddenState(h, true);
  }
}

export function restoreFixedElements(handles: readonly FixedElementHandle[]): void {
  for (const h of handles) {
    applyHiddenState(h, false);
  }
}

export function computeVerticalSliceOffsets(
  scrollHeight: number,
  clientHeight: number,
  overlapPx = 0,
  maxSlices = 24,
): number[] {
  if (clientHeight <= 0 || scrollHeight <= clientHeight) {
    return [0];
  }
  const safeOverlap = Math.min(Math.floor(clientHeight * 0.35), Math.max(0, Math.round(overlapPx)));
  const step = Math.max(1, clientHeight - safeOverlap);
  const safeMaxSlices = Math.max(1, Math.round(maxSlices));
  const offsets: number[] = [];
  const maxOffset = Math.max(0, scrollHeight - clientHeight);
  let y = 0;
  while (y < maxOffset) {
    offsets.push(y);
    y += step;
    if (offsets.length >= safeMaxSlices) break;
  }
  if (offsets[offsets.length - 1] !== maxOffset && offsets.length < safeMaxSlices) {
    offsets.push(maxOffset);
  }
  return offsets;
}

export function readActualScrollPosition(
  target: ScrollTargetInfo,
  win: Window,
): { readonly left: number; readonly top: number } {
  if (target.kind === 'element' && target.element) {
    return {
      left: target.element.scrollLeft,
      top: target.element.scrollTop,
    };
  }
  return {
    left: win.scrollX,
    top: win.scrollY,
  };
}

export async function waitForVisibleImagesAndFonts(
  doc: Document,
  win: Window,
  signal?: AbortSignal,
  timeoutMs = 750,
): Promise<{ readonly timedOutCount: number }> {
  if (signal?.aborted) {
    throw new DOMException('Capture cancelled', 'AbortError');
  }

  // Race font readiness briefly so web fonts finish painting on newly revealed tiles
  const fontPromise =
    doc.fonts && typeof doc.fonts.ready?.then === 'function'
      ? Promise.race([
          doc.fonts.ready.catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 200)),
        ])
      : Promise.resolve();
  await fontPromise;

  const imgs = Array.from(doc.querySelectorAll('img'));
  const pending: Promise<boolean>[] = [];
  const vh = Math.max(1, win.innerHeight);

  for (let i = 0; i < Math.min(imgs.length, 400); i += 1) {
    const img = imgs[i];
    if (!img) continue;
    const rect = img.getBoundingClientRect();
    if (rect.bottom < -120 || rect.top > vh + 120) continue;
    if (rect.width === 0 && rect.height === 0 && !img.getAttribute('src')) continue;
    if (!img.complete) {
      pending.push(
        new Promise<boolean>((resolve) => {
          let done = false;
          const finish = (timedOut: boolean) => {
            if (done) return;
            done = true;
            img.removeEventListener('load', onLoad);
            img.removeEventListener('error', onLoad);
            resolve(timedOut);
          };
          const onLoad = () => finish(false);
          img.addEventListener('load', onLoad, { once: true });
          img.addEventListener('error', onLoad, { once: true });
          setTimeout(() => finish(true), timeoutMs);
        }),
      );
    } else if (typeof img.decode === 'function') {
      pending.push(
        Promise.race([
          img
            .decode()
            .then(() => false)
            .catch(() => false),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 250)),
        ]),
      );
    }
  }

  if (pending.length === 0) {
    return { timedOutCount: 0 };
  }
  const results = await Promise.all(pending);
  const timedOutCount = results.filter(Boolean).length;
  return { timedOutCount };
}

export function scrollTargetTo(target: ScrollTargetInfo, left: number, top: number): void {
  if (target.kind === 'element' && target.element) {
    target.element.scrollLeft = left;
    target.element.scrollTop = top;
    return;
  }
  window.scrollTo({ left, top, behavior: 'instant' as ScrollBehavior });
}
