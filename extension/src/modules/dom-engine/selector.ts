import type { BreadcrumbItem } from '@wis/shared-types';
import type { DomNodeRegistry } from './node-registry.js';

export function getElementClasses(element: Element): readonly string[] {
  const raw = element.getAttribute('class');
  if (!raw) return [];
  return raw
    .split(/\s+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

export function formatElementLabel(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const idPart = element.id ? `#${element.id}` : '';
  const classes = getElementClasses(element).slice(0, 2);
  const classPart = classes.length > 0 ? `.${classes.join('.')}` : '';
  return `${tag}${idPart}${classPart}`;
}

export function isInShadowRoot(element: Element): boolean {
  return element.getRootNode() instanceof ShadowRoot;
}

export function isInIframe(element: Element, topDocument: Document): boolean {
  return element.ownerDocument !== topDocument;
}

export function escapeCssIdentifier(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

export function buildCssSelector(element: Element, verifyUniqueId: boolean = true): string {
  const parts: string[] = [];
  let current: Element | null = element;

  while (current) {
    const tag = current.tagName.toLowerCase();
    const root = current.getRootNode();

    if (current.id) {
      const idSelector = `#${escapeCssIdentifier(current.id)}`;
      if (!verifyUniqueId) {
        parts.unshift(idSelector);
        break;
      }
      if (
        (root instanceof Document || root instanceof ShadowRoot) &&
        root.querySelectorAll(idSelector).length === 1
      ) {
        parts.unshift(idSelector);
        break;
      }
    }

    let segment = tag;
    const classes = getElementClasses(current).slice(0, 2);
    if (classes.length > 0) {
      segment += classes.map((c) => `.${escapeCssIdentifier(c)}`).join('');
    }

    const parentEl: Element | null = current.parentElement;
    if (parentEl) {
      const sameTagSiblings = Array.from(parentEl.children).filter(
        (child) => child.tagName === current?.tagName,
      );
      if (sameTagSiblings.length > 1) {
        const index = sameTagSiblings.indexOf(current) + 1;
        segment += `:nth-of-type(${index})`;
      }
    }

    parts.unshift(segment);
    current = parentEl;
  }

  return parts.join(' > ');
}

export function buildXPath(element: Element, topDocument?: Document): string {
  if (isInShadowRoot(element)) {
    return `/*[shadow-dom]/${buildCssSelector(element)}`;
  }

  const inIframe = topDocument ? element.ownerDocument !== topDocument : false;
  const prefix = inIframe ? '/*[iframe]' : '';

  if (
    element.id &&
    element.ownerDocument.querySelectorAll(`#${escapeCssIdentifier(element.id)}`).length === 1
  ) {
    return `${prefix}//*[@id="${element.id.replace(/"/g, '\\"')}"]`;
  }

  const segments: string[] = [];
  let current: Element | null = element;
  while (current) {
    const tag = current.tagName.toLowerCase();
    const isHtmlNs = current.namespaceURI === 'http://www.w3.org/1999/xhtml';
    const nodeTest = isHtmlNs ? tag : `*[local-name()='${tag}']`;

    const parentEl: Element | null = current.parentElement;
    if (!parentEl) {
      segments.unshift(`/${nodeTest}`);
      break;
    }
    const siblings = Array.from(parentEl.children).filter((s) => s.tagName === current?.tagName);
    const index = siblings.length > 1 ? `[${siblings.indexOf(current) + 1}]` : '';
    segments.unshift(`/${nodeTest}${index}`);
    current = parentEl;
  }
  return `${prefix}${segments.join('')}`;
}

export function getParentAcrossBoundaries(element: Element): Element | null {
  if (element.parentElement) {
    return element.parentElement;
  }
  const root = element.getRootNode();
  if (root instanceof ShadowRoot) {
    return root.host;
  }
  const frameEl = element.ownerDocument.defaultView?.frameElement;
  return frameEl instanceof Element ? frameEl : null;
}

export function buildBreadcrumbs(
  element: Element,
  registry: DomNodeRegistry,
  topDocument: Document,
): readonly BreadcrumbItem[] {
  const chain: Element[] = [];
  let current: Element | null = element;
  while (current) {
    chain.unshift(current);
    current = getParentAcrossBoundaries(current);
  }

  return chain.map((el, depth) => ({
    nodeId: registry.getOrAssignId(el),
    label: formatElementLabel(el),
    selector: buildCssSelector(el),
    depth,
    inShadowDom: isInShadowRoot(el),
    inIframe: isInIframe(el, topDocument),
  }));
}
