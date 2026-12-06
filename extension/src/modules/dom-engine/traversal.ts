import type { RectBox } from '@wis/shared-types';

export const EXTENSION_HOST_TAG = 'web-inspector-studio-host';

export interface TraversedNode {
  readonly element: Element;
  readonly parent: Element | null;
  readonly depth: number;
  readonly inShadowDom: boolean;
  readonly inIframe: boolean;
}

export interface DomTraversalResult {
  readonly nodes: readonly TraversedNode[];
  readonly limitations: readonly string[];
  readonly sameOriginDocuments: readonly Document[];
}

export function isExtensionOwnElement(element: Element | null): boolean {
  if (!element) return false;
  if (element.tagName.toLowerCase() === EXTENSION_HOST_TAG) return true;
  if (element.hasAttribute('data-wis-ui') || element.closest('[data-wis-ui]')) return true;
  const root = element.getRootNode();
  if (root instanceof ShadowRoot) {
    return isExtensionOwnElement(root.host);
  }
  return false;
}

export function getViewportRect(element: Element, topWindow: Window): RectBox {
  const rect = element.getBoundingClientRect();
  let offsetX = 0;
  let offsetY = 0;

  let win: Window | null = element.ownerDocument.defaultView;
  while (win && win !== topWindow) {
    try {
      const frame = win.frameElement;
      if (!frame) break;
      const frameRect = frame.getBoundingClientRect();
      offsetX += frameRect.left;
      offsetY += frameRect.top;
      win = win.parent;
    } catch {
      break;
    }
  }

  return {
    x: Math.round((rect.left + offsetX) * 100) / 100,
    y: Math.round((rect.top + offsetY) * 100) / 100,
    width: Math.round(rect.width * 100) / 100,
    height: Math.round(rect.height * 100) / 100,
  };
}

export function scanAccessibleDom(
  topDocument: Document,
  maxNodes: number = 2500,
): DomTraversalResult {
  const nodes: TraversedNode[] = [];
  const limitations: string[] = [];
  const docs: Document[] = [topDocument];
  let crossOriginIframes = 0;
  let canvasCount = 0;
  let potentialClosedShadowHosts = 0;

  const visit = (
    element: Element,
    parent: Element | null,
    depth: number,
    inShadowDom: boolean,
    inIframe: boolean,
  ): void => {
    if (nodes.length >= maxNodes) return;
    if (isExtensionOwnElement(element)) return;

    nodes.push({ element, parent, depth, inShadowDom, inIframe });

    if (element.tagName.toLowerCase() === 'canvas') {
      canvasCount += 1;
    }

    // Custom elements with zero light DOM children and no open shadowRoot may encapsulate a closed Shadow DOM.
    if (element.tagName.includes('-') && !element.shadowRoot && element.children.length === 0) {
      potentialClosedShadowHosts += 1;
    }

    if (element.shadowRoot) {
      for (const child of Array.from(element.shadowRoot.children)) {
        visit(child, element, depth + 1, true, inIframe);
      }
    }

    if (element instanceof HTMLIFrameElement) {
      let frameDoc: Document | null;
      try {
        frameDoc = element.contentDocument;
      } catch {
        frameDoc = null;
      }
      if (frameDoc?.documentElement) {
        docs.push(frameDoc);
        visit(frameDoc.documentElement, element, depth + 1, inShadowDom, true);
      } else {
        crossOriginIframes += 1;
      }
      return;
    }

    for (const child of Array.from(element.children)) {
      visit(child, element, depth + 1, inShadowDom, inIframe);
    }
  };

  if (topDocument.documentElement) {
    visit(topDocument.documentElement, null, 0, false, false);
  }

  if (nodes.length >= maxNodes) {
    limitations.push(`DOM scan capped at ${maxNodes} elements to preserve page responsiveness.`);
  }
  if (crossOriginIframes > 0) {
    limitations.push(
      `${crossOriginIframes} cross-origin iframe(s) cannot be accessed due to browser Same-Origin Policy.`,
    );
  }
  if (potentialClosedShadowHosts > 0) {
    limitations.push(
      `${potentialClosedShadowHosts} custom element(s) without open Shadow DOM detected (closed Shadow DOM internals are inaccessible).`,
    );
  }
  if (canvasCount > 0) {
    limitations.push(
      `${canvasCount} <canvas> element(s) detected (bitmap pixels are opaque to DOM/CSS extraction).`,
    );
  }

  return { nodes, limitations, sameOriginDocuments: docs };
}

export function elementFromPointDeep(
  clientX: number,
  clientY: number,
  topDocument: Document,
): Element | null {
  if (typeof topDocument.elementFromPoint !== 'function') {
    return null;
  }
  let localX = clientX;
  let localY = clientY;
  let current: Element | null = topDocument.elementFromPoint(localX, localY);
  const visited = new Set<Element>();

  while (current) {
    if (visited.has(current)) break;
    visited.add(current);

    if (isExtensionOwnElement(current)) {
      return null;
    }

    if (current.shadowRoot) {
      const inner = current.shadowRoot.elementFromPoint(localX, localY);
      if (inner && inner !== current && !visited.has(inner)) {
        current = inner;
        continue;
      }
    }

    if (current instanceof HTMLIFrameElement) {
      let frameDoc: Document | null;
      try {
        frameDoc = current.contentDocument;
      } catch {
        frameDoc = null;
      }
      if (frameDoc) {
        const rect = current.getBoundingClientRect();
        localX -= rect.left;
        localY -= rect.top;
        const inner = frameDoc.elementFromPoint(localX, localY);
        if (inner && !visited.has(inner)) {
          current = inner;
          continue;
        }
      }
      return current;
    }

    break;
  }

  return current;
}
