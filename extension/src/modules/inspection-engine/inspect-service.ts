import type { BreadcrumbItem, ElementInspection, HoverHighlightState } from '@wis/shared-types';
import { extractBoxModel, extractCategorizedCss } from '../css-engine/index.js';
import {
  buildBreadcrumbs,
  buildCssSelector,
  buildXPath,
  formatElementLabel,
  getElementClasses,
  getParentAcrossBoundaries,
  getViewportRect,
  isInIframe,
  isInShadowRoot,
  type DomNodeRegistry,
  type VisibilityManager,
} from '../dom-engine/index.js';

const OUTER_HTML_PREVIEW_LIMIT = 1400;

export function buildHoverHighlight(
  element: Element | null,
  registry: DomNodeRegistry,
  topDocument: Document,
  topWindow: Window,
): HoverHighlightState {
  if (!element || !element.isConnected) {
    return {
      nodeId: null,
      label: '',
      rect: null,
      boxModel: null,
      inShadowDom: false,
      inIframe: false,
    };
  }
  const rect = getViewportRect(element, topWindow);
  const computed = getComputedStyle(element);
  return {
    nodeId: registry.getOrAssignId(element),
    label: formatElementLabel(element),
    rect,
    boxModel: extractBoxModel(computed, rect),
    inShadowDom: isInShadowRoot(element),
    inIframe: isInIframe(element, topDocument),
  };
}

export function inspectElementDetails(
  element: Element,
  registry: DomNodeRegistry,
  visibility: VisibilityManager,
  topDocument: Document,
  topWindow: Window,
): ElementInspection {
  const nodeId = registry.getOrAssignId(element);
  const rect = getViewportRect(element, topWindow);
  const computed = getComputedStyle(element);
  const boxModel = extractBoxModel(computed, rect);
  const css = extractCategorizedCss(element);
  const breadcrumbs = buildBreadcrumbs(element, registry, topDocument);

  const parentEl = getParentAcrossBoundaries(element);
  const parent: BreadcrumbItem | null = parentEl
    ? {
        nodeId: registry.getOrAssignId(parentEl),
        label: formatElementLabel(parentEl),
        selector: buildCssSelector(parentEl),
        depth: Math.max(0, breadcrumbs.length - 2),
        inShadowDom: isInShadowRoot(parentEl),
        inIframe: isInIframe(parentEl, topDocument),
      }
    : null;

  const directChildren: Element[] = [
    ...(element.shadowRoot ? Array.from(element.shadowRoot.children) : []),
    ...Array.from(element.children),
  ];

  if (element instanceof HTMLIFrameElement) {
    try {
      if (element.contentDocument?.documentElement) {
        directChildren.push(element.contentDocument.documentElement);
      }
    } catch {
      // Cross-origin iframe
    }
  }

  const children: BreadcrumbItem[] = directChildren
    .filter((child) => child.tagName.toLowerCase() !== 'web-inspector-studio-host')
    .slice(0, 60)
    .map((child) => ({
      nodeId: registry.getOrAssignId(child),
      label: formatElementLabel(child),
      selector: buildCssSelector(child),
      depth: breadcrumbs.length,
      inShadowDom: isInShadowRoot(child),
      inIframe: isInIframe(child, topDocument),
    }));

  const outerHTML = element.outerHTML;
  const outerHTMLPreview =
    outerHTML.length > OUTER_HTML_PREVIEW_LIMIT
      ? `${outerHTML.slice(0, OUTER_HTML_PREVIEW_LIMIT)}...`
      : outerHTML;

  const limitations: string[] = [];
  if (css.inaccessibleStylesheets.length > 0) {
    limitations.push(
      `${css.inaccessibleStylesheets.length} cross-origin stylesheet(s) could not be read for declared CSS rules.`,
    );
  }
  if (element instanceof HTMLIFrameElement) {
    let frameDoc: Document | null;
    try {
      frameDoc = element.contentDocument;
    } catch {
      frameDoc = null;
    }
    if (!frameDoc) {
      limitations.push('Cross-origin iframe internals are blocked by Same-Origin Policy.');
    }
  }
  if (element.tagName.includes('-') && !element.shadowRoot && element.children.length === 0) {
    limitations.push(
      'Custom element has no open Shadow DOM; if a closed shadow root is attached, its internals cannot be inspected.',
    );
  }
  if (element.tagName.toLowerCase() === 'canvas') {
    limitations.push('Canvas bitmap contents cannot be inspected as DOM elements.');
  }

  return {
    nodeId,
    tagName: element.tagName.toLowerCase(),
    elementId: element.id || null,
    classes: getElementClasses(element),
    selector: buildCssSelector(element),
    xpath: buildXPath(element, topDocument),
    outerHTML,
    outerHTMLPreview,
    rect,
    boxModel,
    isHidden: visibility.isHidden(element),
    inShadowDom: isInShadowRoot(element),
    inIframe: isInIframe(element, topDocument),
    breadcrumbs,
    parent,
    children,
    css,
    limitations,
  };
}
