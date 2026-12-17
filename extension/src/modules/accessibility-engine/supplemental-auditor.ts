import type { A11yAffectedNode, A11yFinding } from '@wis/shared-types';
import { buildCssSelector, type DomNodeRegistry, type TraversedNode } from '../dom-engine/index.js';

const VALID_ARIA_ROLES = new Set([
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'blockquote',
  'button',
  'caption',
  'cell',
  'checkbox',
  'code',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'deletion',
  'dialog',
  'directory',
  'document',
  'emphasis',
  'feed',
  'figure',
  'form',
  'generic',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'insertion',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'meter',
  'navigation',
  'none',
  'note',
  'option',
  'paragraph',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'strong',
  'subscript',
  'superscript',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'time',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
]);

const VALID_ARIA_ATTRS = new Set([
  'aria-activedescendant',
  'aria-atomic',
  'aria-autocomplete',
  'aria-braillelabel',
  'aria-brailleroledescription',
  'aria-busy',
  'aria-checked',
  'aria-colcount',
  'aria-colindex',
  'aria-colindextext',
  'aria-colspan',
  'aria-controls',
  'aria-current',
  'aria-describedby',
  'aria-description',
  'aria-details',
  'aria-disabled',
  'aria-dropeffect',
  'aria-errormessage',
  'aria-expanded',
  'aria-flowto',
  'aria-grabbed',
  'aria-haspopup',
  'aria-hidden',
  'aria-invalid',
  'aria-keyshortcuts',
  'aria-label',
  'aria-labelledby',
  'aria-level',
  'aria-live',
  'aria-modal',
  'aria-multiline',
  'aria-multiselectable',
  'aria-orientation',
  'aria-owns',
  'aria-placeholder',
  'aria-posinset',
  'aria-pressed',
  'aria-readonly',
  'aria-relevant',
  'aria-required',
  'aria-roledescription',
  'aria-rowcount',
  'aria-rowindex',
  'aria-rowindextext',
  'aria-rowspan',
  'aria-selected',
  'aria-setsize',
  'aria-sort',
  'aria-valuemax',
  'aria-valuemin',
  'aria-valuenow',
  'aria-valuetext',
]);

const REQUIRED_PROPS_BY_ROLE: Readonly<Record<string, readonly string[]>> = {
  checkbox: ['aria-checked'],
  switch: ['aria-checked'],
  radio: ['aria-checked'],
  menuitemcheckbox: ['aria-checked'],
  menuitemradio: ['aria-checked'],
  slider: ['aria-valuenow', 'aria-valuemin', 'aria-valuemax'],
  scrollbar: ['aria-controls', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax'],
  combobox: ['aria-expanded'],
  heading: ['aria-level'],
};

const MEANINGLESS_ALT_RE =
  /^(image|photo|picture|pic|img|icon|logo|graphic|banner|spacer|placeholder|untitled|\d+|.*\.(png|jpe?g|webp|gif|svg|bmp))$/i;

const GENERIC_LINK_TEXT_RE = /^(click here|here|read more|learn more|more|details|link|view)$/i;

function makeNode(
  el: Element,
  registry: DomNodeRegistry,
  failureSummary: string,
  inShadowDom?: boolean,
  inIframe?: boolean,
): A11yAffectedNode {
  const tagName = el.tagName.toLowerCase();
  const clone = el.cloneNode(false) as Element;
  const snippet = (clone.outerHTML || `<${tagName}>`).replace(/\s+/g, ' ').slice(0, 220);
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 34);
  return {
    nodeId: registry.getOrAssignId(el),
    selector: buildCssSelector(el, false),
    tagName,
    label: el.id ? `${tagName}#${el.id}` : text ? `${tagName} “${text}”` : tagName,
    htmlSnippet: snippet,
    failureSummary,
    ...(inShadowDom ? { inShadowDom } : {}),
    ...(inIframe ? { inIframe } : {}),
  };
}

function isHiddenFromA11y(el: Element): boolean {
  const style = getComputedStyle(el);
  return (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    el.getAttribute('aria-hidden') === 'true'
  );
}

function getIdTargetRoot(el: Element): Document | ShadowRoot {
  const root = el.getRootNode();
  return typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root : el.ownerDocument;
}

function computeAccessibleText(el: Element): string {
  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel;

  const labelledBy = el.getAttribute('aria-labelledby')?.trim();
  if (labelledBy) {
    const root = getIdTargetRoot(el);
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => root.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean);
    if (parts.length > 0) return parts.join(' ');
  }

  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
  if (text) return text;

  for (const img of Array.from(el.querySelectorAll('img[alt]'))) {
    const alt = img.getAttribute('alt')?.trim();
    if (alt) return alt;
  }
  const svgTitle = el.querySelector('svg title')?.textContent?.trim();
  if (svgTitle) return svgTitle;

  const titleAttr = el.getAttribute('title')?.trim();
  return titleAttr ?? '';
}

function hasFormLabel(el: Element, doc: Document): boolean {
  if (el.getAttribute('aria-label')?.trim()) return true;
  const labelledBy = el.getAttribute('aria-labelledby')?.trim();
  if (labelledBy) {
    const root = getIdTargetRoot(el);
    const resolved = labelledBy
      .split(/\s+/)
      .some((id) => Boolean(root.getElementById(id)?.textContent?.trim()));
    if (resolved) return true;
  }
  if (el.closest('label')) return true;
  if (el.id) {
    try {
      if (doc.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return true;
    } catch {
      // ignore selector escape edge
    }
  }
  if (el.getAttribute('title')?.trim()) return true;
  return false;
}

function isFocusableElement(el: Element): boolean {
  if (el.hasAttribute('disabled')) return false;
  const tabIndex = el.getAttribute('tabindex');
  if (tabIndex !== null) {
    const n = Number.parseInt(tabIndex, 10);
    return Number.isFinite(n) && n >= 0;
  }
  const tag = el.tagName.toLowerCase();
  return (
    (tag === 'a' && el.hasAttribute('href')) ||
    tag === 'button' ||
    (tag === 'input' && (el as HTMLInputElement).type !== 'hidden') ||
    tag === 'select' ||
    tag === 'textarea' ||
    tag === 'summary'
  );
}

export function runSupplementalWcagAudit(
  doc: Document,
  nodes: readonly TraversedNode[],
  registry: DomNodeRegistry,
): readonly A11yFinding[] {
  const findings: A11yFinding[] = [];

  // Collected buckets per rule
  const missingAltNodes: A11yAffectedNode[] = [];
  const decorativeAltPassNodes: A11yAffectedNode[] = [];
  const meaninglessAltNodes: A11yAffectedNode[] = [];
  const linkedImgNoNameNodes: A11yAffectedNode[] = [];
  const svgNoNameNodes: A11yAffectedNode[] = [];

  const mainElements: Element[] = [];
  const navElements: Element[] = [];
  const emptyHeadingNodes: A11yAffectedNode[] = [];
  const skippedHeadingNodes: A11yAffectedNode[] = [];

  const unlabeledFormNodes: A11yAffectedNode[] = [];
  const brokenForLabelNodes: A11yAffectedNode[] = [];
  const invalidErrorAssocNodes: A11yAffectedNode[] = [];

  const invalidRoleNodes: A11yAffectedNode[] = [];
  const invalidAriaAttrNodes: A11yAffectedNode[] = [];
  const missingRequiredAriaNodes: A11yAffectedNode[] = [];
  const brokenAriaRefNodes: A11yAffectedNode[] = [];
  const duplicateIdNodes: A11yAffectedNode[] = [];
  const conflictingSemanticsNodes: A11yAffectedNode[] = [];
  const ariaHiddenFocusNodes: A11yAffectedNode[] = [];

  const positiveTabindexNodes: A11yAffectedNode[] = [];
  const clickableNonInteractiveNodes: A11yAffectedNode[] = [];
  const missingFocusOutlineNodes: A11yAffectedNode[] = [];
  const dialogFocusReviewNodes: A11yAffectedNode[] = [];
  const emptyButtonNodes: A11yAffectedNode[] = [];
  const emptyLinkNodes: A11yAffectedNode[] = [];
  const smallTargetNodes: A11yAffectedNode[] = [];
  const ambiguousLinkNodes: A11yAffectedNode[] = [];

  const seenIds = new Map<string, Element[]>();
  const linkTextsToHrefs = new Map<string, Set<string>>();
  const linkElementsByText = new Map<string, Element[]>();
  let prevHeadingLevel = 0;

  for (const { element, inShadowDom, inIframe } of nodes) {
    const tag = element.tagName.toLowerCase();

    // Track duplicate IDs (non-empty) inside root document
    if (!inShadowDom && !inIframe && element.id) {
      const list = seenIds.get(element.id) ?? [];
      list.push(element);
      seenIds.set(element.id, list);
    }

    const hidden = isHiddenFromA11y(element);

    // 1. Landmarks & Headings
    if (!hidden && (tag === 'main' || element.getAttribute('role') === 'main')) {
      mainElements.push(element);
    }
    if (!hidden && (tag === 'nav' || element.getAttribute('role') === 'navigation')) {
      navElements.push(element);
    }

    if (!hidden && /^h[1-6]$/.test(tag)) {
      const level = Number.parseInt(tag.slice(1), 10);
      const headingText = computeAccessibleText(element);
      if (!headingText) {
        emptyHeadingNodes.push(
          makeNode(
            element,
            registry,
            'Heading element contains no accessible text.',
            inShadowDom,
            inIframe,
          ),
        );
      } else {
        if (prevHeadingLevel > 0 && level > prevHeadingLevel + 1) {
          skippedHeadingNodes.push(
            makeNode(
              element,
              registry,
              `Heading level jumps from <h${prevHeadingLevel}> to <h${level}>.`,
              inShadowDom,
              inIframe,
            ),
          );
        }
        prevHeadingLevel = level;
      }
    }

    // 2. Images & SVGs
    if (!hidden && tag === 'img') {
      const altAttr = element.getAttribute('alt');
      const interactiveParent = element.closest('a[href], button');
      if (altAttr === null) {
        missingAltNodes.push(
          makeNode(
            element,
            registry,
            '<img> element is missing an alt attribute.',
            inShadowDom,
            inIframe,
          ),
        );
      } else if (altAttr.trim() === '') {
        if (interactiveParent && !computeAccessibleText(interactiveParent)) {
          linkedImgNoNameNodes.push(
            makeNode(
              element,
              registry,
              'Linked/button image has empty alt="" while parent control lacks accessible text.',
              inShadowDom,
              inIframe,
            ),
          );
        } else {
          decorativeAltPassNodes.push(
            makeNode(
              element,
              registry,
              'Uses alt="" for decorative imagery cleanly.',
              inShadowDom,
              inIframe,
            ),
          );
        }
      } else if (MEANINGLESS_ALT_RE.test(altAttr.trim())) {
        meaninglessAltNodes.push(
          makeNode(
            element,
            registry,
            `Alt text "${altAttr.trim()}" appears generic or filename-like; verify descriptive quality.`,
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    if (!hidden && tag === 'svg') {
      const role = element.getAttribute('role');
      const inInteractive = Boolean(element.closest('a[href], button'));
      const svgText =
        element.querySelector('title')?.textContent?.trim() ||
        element.getAttribute('aria-label')?.trim() ||
        element.getAttribute('aria-labelledby')?.trim();
      if (role === 'img' && !svgText) {
        svgNoNameNodes.push(
          makeNode(
            element,
            registry,
            '<svg role="img"> has no <title>, aria-label, or aria-labelledby.',
            inShadowDom,
            inIframe,
          ),
        );
      } else if (!inInteractive && !svgText && role !== 'presentation' && role !== 'none') {
        const rect = element.getBoundingClientRect();
        if (rect.width >= 32 && rect.height >= 32) {
          svgNoNameNodes.push(
            makeNode(
              element,
              registry,
              'Standalone SVG graphic lacks aria-hidden="true" or accessible <title>/aria-label.',
              inShadowDom,
              inIframe,
            ),
          );
        }
      }
    }

    // 3. Forms
    if (
      !hidden &&
      (tag === 'input' || tag === 'select' || tag === 'textarea') &&
      (element as HTMLInputElement).type !== 'hidden' &&
      (element as HTMLInputElement).type !== 'submit' &&
      (element as HTMLInputElement).type !== 'reset' &&
      (element as HTMLInputElement).type !== 'button' &&
      (element as HTMLInputElement).type !== 'image'
    ) {
      if (!hasFormLabel(element, doc)) {
        unlabeledFormNodes.push(
          makeNode(
            element,
            registry,
            `Form ${tag} (type=${(element as HTMLInputElement).type || tag}) has no associated label or ARIA name.`,
            inShadowDom,
            inIframe,
          ),
        );
      }
      if (
        element.getAttribute('aria-invalid') === 'true' &&
        !element.getAttribute('aria-errormessage') &&
        !element.getAttribute('aria-describedby')
      ) {
        invalidErrorAssocNodes.push(
          makeNode(
            element,
            registry,
            'Control has aria-invalid="true" without aria-errormessage or aria-describedby.',
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    if (!hidden && tag === 'label') {
      const forId = element.getAttribute('for');
      if (forId && !getIdTargetRoot(element).getElementById(forId)) {
        brokenForLabelNodes.push(
          makeNode(
            element,
            registry,
            `<label for="${forId}"> does not match any element id in scope.`,
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    // 4. ARIA Validation
    const roleAttr = element.getAttribute('role');
    if (roleAttr !== null) {
      const roles = roleAttr.trim().split(/\s+/).filter(Boolean);
      const primaryRole = roles[0];
      if (!primaryRole || roles.some((r) => !VALID_ARIA_ROLES.has(r.toLowerCase()))) {
        invalidRoleNodes.push(
          makeNode(element, registry, `Invalid ARIA role="${roleAttr}".`, inShadowDom, inIframe),
        );
      } else {
        const lowerRole = primaryRole.toLowerCase();
        const required = REQUIRED_PROPS_BY_ROLE[lowerRole];
        if (required) {
          const isNativeEquivalent =
            (tag === 'input' &&
              ((element as HTMLInputElement).type === 'checkbox' ||
                (element as HTMLInputElement).type === 'radio' ||
                (element as HTMLInputElement).type === 'range')) ||
            /^h[1-6]$/.test(tag);
          if (!isNativeEquivalent) {
            const missing = required.filter((attr) => !element.hasAttribute(attr));
            if (missing.length > 0) {
              missingRequiredAriaNodes.push(
                makeNode(
                  element,
                  registry,
                  `Role "${lowerRole}" is missing required ARIA attribute(s): ${missing.join(', ')}.`,
                  inShadowDom,
                  inIframe,
                ),
              );
            }
          }
        }

        // Conflicting semantics check
        if (
          (tag === 'button' && lowerRole === 'link') ||
          (tag === 'a' && element.hasAttribute('href') && lowerRole === 'button') ||
          (tag === 'h1' && lowerRole === 'button') ||
          (tag === 'input' && lowerRole === 'heading')
        ) {
          conflictingSemanticsNodes.push(
            makeNode(
              element,
              registry,
              `Native <${tag}> conflicts with role="${lowerRole}".`,
              inShadowDom,
              inIframe,
            ),
          );
        }
      }
    }

    for (const attr of Array.from(element.attributes)) {
      if (attr.name.startsWith('aria-') && !VALID_ARIA_ATTRS.has(attr.name.toLowerCase())) {
        invalidAriaAttrNodes.push(
          makeNode(
            element,
            registry,
            `Unrecognized ARIA attribute "${attr.name}".`,
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    for (const refAttr of ['aria-labelledby', 'aria-describedby'] as const) {
      const refVal = element.getAttribute(refAttr)?.trim();
      if (refVal) {
        const root = getIdTargetRoot(element);
        const missingIds = refVal.split(/\s+/).filter((id) => !root.getElementById(id));
        if (missingIds.length > 0) {
          brokenAriaRefNodes.push(
            makeNode(
              element,
              registry,
              `${refAttr} references nonexistent id(s): ${missingIds.join(', ')}.`,
              inShadowDom,
              inIframe,
            ),
          );
        }
      }
    }

    if (element.getAttribute('aria-hidden') === 'true' && isFocusableElement(element)) {
      ariaHiddenFocusNodes.push(
        makeNode(
          element,
          registry,
          'Element has aria-hidden="true" while remaining keyboard focusable.',
          inShadowDom,
          inIframe,
        ),
      );
    }

    // 5. Keyboard & Interactive Controls
    const tabIdxAttr = element.getAttribute('tabindex');
    if (tabIdxAttr !== null) {
      const parsedTab = Number.parseInt(tabIdxAttr, 10);
      if (Number.isFinite(parsedTab) && parsedTab > 0) {
        positiveTabindexNodes.push(
          makeNode(
            element,
            registry,
            `Positive tabindex="${parsedTab}" alters natural DOM focus order.`,
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    if (
      !hidden &&
      (tag === 'div' || tag === 'span' || tag === 'p' || tag === 'li') &&
      element.hasAttribute('onclick') &&
      tabIdxAttr === null
    ) {
      clickableNonInteractiveNodes.push(
        makeNode(
          element,
          registry,
          `Clickable <${tag} onclick> lacks keyboard role and tabindex="0".`,
          inShadowDom,
          inIframe,
        ),
      );
    }

    if (!hidden && isFocusableElement(element)) {
      const st = getComputedStyle(element);
      const outlineWidth = Number.parseFloat(st.outlineWidth || '0');
      if (
        (st.outlineStyle === 'none' || outlineWidth === 0) &&
        (!st.boxShadow || st.boxShadow === 'none')
      ) {
        if (missingFocusOutlineNodes.length < 15) {
          missingFocusOutlineNodes.push(
            makeNode(
              element,
              registry,
              'Element declares outline: none / 0 with no box-shadow fallback; verify :focus-visible outline.',
              inShadowDom,
              inIframe,
            ),
          );
        }
      }

      // Target size heuristic WCAG 2.2 SC 2.5.8 (24x24 minimum)
      const rect = element.getBoundingClientRect();
      const isInlineSentenceLink =
        tag === 'a' && st.display === 'inline' && element.closest('p, li') !== null;
      if (
        !isInlineSentenceLink &&
        rect.width > 0 &&
        rect.height > 0 &&
        (rect.width < 24 || rect.height < 24) &&
        smallTargetNodes.length < 20
      ) {
        smallTargetNodes.push(
          makeNode(
            element,
            registry,
            `Target measures ${Math.round(rect.width)}×${Math.round(rect.height)}px (< 24×24px); check spacing exceptions.`,
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    if (!hidden && (tag === 'dialog' || roleAttr === 'dialog' || element.hasAttribute('popover'))) {
      if (!element.getAttribute('aria-label') && !element.getAttribute('aria-labelledby')) {
        dialogFocusReviewNodes.push(
          makeNode(
            element,
            registry,
            'Dialog / popover lacks aria-label or aria-labelledby; verify focus trap and Escape handling manually.',
            inShadowDom,
            inIframe,
          ),
        );
      }
    }

    if (!hidden && tag === 'button' && !computeAccessibleText(element)) {
      emptyButtonNodes.push(
        makeNode(element, registry, '<button> has no accessible text name.', inShadowDom, inIframe),
      );
    }

    if (!hidden && tag === 'a' && element.hasAttribute('href')) {
      const linkText = computeAccessibleText(element);
      const href = element.getAttribute('href') ?? '';
      if (!linkText) {
        emptyLinkNodes.push(
          makeNode(
            element,
            registry,
            '<a href> has no accessible text or image alt.',
            inShadowDom,
            inIframe,
          ),
        );
      } else if (GENERIC_LINK_TEXT_RE.test(linkText)) {
        ambiguousLinkNodes.push(
          makeNode(
            element,
            registry,
            `Link label "${linkText}" is generic out of context.`,
            inShadowDom,
            inIframe,
          ),
        );
      } else {
        const key = linkText.toLowerCase();
        const hrefSet = linkTextsToHrefs.get(key) ?? new Set<string>();
        hrefSet.add(href);
        linkTextsToHrefs.set(key, hrefSet);
        const list = linkElementsByText.get(key) ?? [];
        list.push(element);
        linkElementsByText.set(key, list);
      }
    }
  }

  for (const [id, els] of seenIds.entries()) {
    if (els.length > 1) {
      for (const el of els.slice(0, 6)) {
        duplicateIdNodes.push(
          makeNode(el, registry, `Duplicate id="${id}" appears ${els.length} times in document.`),
        );
      }
    }
  }

  for (const [key, hrefSet] of linkTextsToHrefs.entries()) {
    if (hrefSet.size > 1) {
      for (const el of (linkElementsByText.get(key) ?? []).slice(0, 4)) {
        ambiguousLinkNodes.push(
          makeNode(
            el,
            registry,
            `Repeated link text "${key}" points to ${hrefSet.size} different URLs.`,
          ),
        );
      }
    }
  }

  // Document-level checks
  const titleText = doc.title?.trim() ?? '';
  if (!titleText && doc.documentElement) {
    findings.push({
      id: 'wis:document-title:violation',
      ruleId: 'document-title',
      title: 'Document is missing a descriptive <title>',
      status: 'violation',
      severity: 'serious',
      wcagCriteria: ['WCAG 2.4.2 Page Titled (A)'],
      category: 'document',
      source: 'wcag-supplemental',
      confidence: 'confirmed',
      description: 'The document <title> element is missing or empty.',
      impactExplanation:
        'Users cannot distinguish tabs or confirm page context via screen reader announcement.',
      remediationSummary: 'Add a unique, meaningful <title> inside <head>.',
      codeExample: '<head>\n  <title>Checkout — Storefront</title>\n</head>',
      nodes: [makeNode(doc.documentElement, registry, 'Empty or missing <title>.')],
    });
  }

  const langAttr = doc.documentElement?.getAttribute('lang')?.trim() ?? '';
  if (doc.documentElement && !langAttr) {
    findings.push({
      id: 'wis:html-lang:violation',
      ruleId: 'html-has-lang',
      title: 'Document root <html> is missing a lang attribute',
      status: 'violation',
      severity: 'serious',
      wcagCriteria: ['WCAG 3.1.1 Language of Page (A)'],
      category: 'document',
      source: 'wcag-supplemental',
      confidence: 'confirmed',
      description: 'The root <html> element has no lang attribute.',
      impactExplanation:
        'Screen readers may read copy with an incorrect speech synthesis accent or grammar rule.',
      remediationSummary: 'Declare lang="en" (or appropriate BCP 47 tag) on <html>.',
      codeExample: '<html lang="en">',
      nodes: [makeNode(doc.documentElement, registry, 'Missing lang attribute on <html>.')],
    });
  } else if (doc.documentElement && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(langAttr)) {
    findings.push({
      id: 'wis:html-lang-valid:violation',
      ruleId: 'html-lang-valid',
      title: `Invalid <html lang="${langAttr}"> subtag`,
      status: 'violation',
      severity: 'serious',
      wcagCriteria: ['WCAG 3.1.1 Language of Page (A)'],
      category: 'document',
      source: 'wcag-supplemental',
      confidence: 'confirmed',
      description: `lang="${langAttr}" does not match valid BCP 47 primary language syntax.`,
      impactExplanation: 'Assistive technology fails to select the right pronunciation dictionary.',
      remediationSummary: 'Set lang to a valid BCP 47 code such as "en" or "en-US".',
      nodes: [makeNode(doc.documentElement, registry, `Invalid lang value "${langAttr}".`)],
    });
  }

  if (doc.body && mainElements.length === 0) {
    findings.push({
      id: 'wis:missing-main:needs-review',
      ruleId: 'landmark-one-main',
      title: 'Page is missing a <main> landmark',
      status: 'needs-review',
      severity: 'moderate',
      wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)', 'WCAG 2.4.1 Bypass Blocks (A)'],
      category: 'headings-landmarks',
      source: 'wcag-supplemental',
      confidence: 'confirmed',
      description: 'No visible <main> or role="main" landmark exists on the page.',
      impactExplanation:
        'Landmark navigation shortcuts let assistive tech users skip straight to primary content.',
      remediationSummary: 'Wrap primary page content in one semantic <main> element.',
      codeExample: '<main id="main-content">...</main>',
      nodes: [makeNode(doc.body, registry, 'No <main> landmark found in visible DOM.')],
    });
  } else if (mainElements.length > 1) {
    findings.push({
      id: 'wis:duplicate-main:violation',
      ruleId: 'landmark-no-duplicate-main',
      title: 'Multiple visible <main> landmarks detected',
      status: 'violation',
      severity: 'moderate',
      wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)'],
      category: 'headings-landmarks',
      source: 'wcag-supplemental',
      confidence: 'confirmed',
      description: `Found ${mainElements.length} visible <main> landmarks; documents should expose one main content region.`,
      impactExplanation:
        'Duplicate main landmarks create ambiguity for skip links and screen reader landmark lists.',
      remediationSummary:
        'Keep one <main> element and convert secondary containers to <section> or <aside>.',
      nodes: mainElements.map((el) => makeNode(el, registry, 'Duplicate <main> landmark.')),
    });
  }

  if (doc.body && navElements.length > 1) {
    const unnamedNavs = navElements.filter(
      (n) => !n.getAttribute('aria-label') && !n.getAttribute('aria-labelledby'),
    );
    if (unnamedNavs.length > 0) {
      findings.push({
        id: 'wis:unnamed-nav-landmarks:needs-review',
        ruleId: 'landmark-unique',
        title: 'Multiple <nav> landmarks without unique accessible labels',
        status: 'needs-review',
        severity: 'minor',
        wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)'],
        category: 'headings-landmarks',
        source: 'wcag-supplemental',
        confidence: 'partial',
        description:
          'Multiple navigation regions share generic landmark announcements when unlabeled.',
        impactExplanation: 'Screen reader users see multiple identical "navigation" entries.',
        remediationSummary:
          'Add distinct aria-label values such as "Primary" and "Footer" on each <nav>.',
        codeExample: '<nav aria-label="Primary navigation">...</nav>',
        nodes: unnamedNavs.map((n) => makeNode(n, registry, '<nav> has no aria-label.')),
      });
    }
  }

  const pushBucket = (items: readonly A11yAffectedNode[], spec: Omit<A11yFinding, 'nodes'>) => {
    if (items.length === 0) return;
    findings.push({ ...spec, nodes: items });
  };

  pushBucket(missingAltNodes, {
    id: 'wis:img-missing-alt:violation',
    ruleId: 'image-alt',
    title: 'Images missing alt attribute',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 1.1.1 Non-text Content (A)'],
    category: 'images',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'Rendered <img> elements omit an alt attribute.',
    impactExplanation: 'Screen readers announce image URLs or skip vital visual content.',
    remediationSummary: 'Add meaningful alt="..." text, or alt="" if purely decorative.',
    codeExample: '<img src="/hero.jpg" alt="Studio toolbar preview" />',
  });

  pushBucket(linkedImgNoNameNodes, {
    id: 'wis:linked-img-empty-alt:violation',
    ruleId: 'link-name',
    title: 'Linked image has empty alt="" without control label',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 1.1.1 Non-text Content (A)', 'WCAG 2.4.4 Link Purpose (A)'],
    category: 'images',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'An <a> or <button> whose only content is an <img alt=""> has no accessible name.',
    impactExplanation: 'Interactive graphic links become completely silent or unidentifiable.',
    remediationSummary:
      'Provide descriptive alt text describing the link action or aria-label on the parent link.',
  });

  pushBucket(meaninglessAltNodes, {
    id: 'wis:img-generic-alt:needs-review',
    ruleId: 'image-alt-quality',
    title: 'Potentially meaningless or filename-like image alt text',
    status: 'needs-review',
    severity: 'moderate',
    wcagCriteria: ['WCAG 1.1.1 Non-text Content (A)'],
    category: 'images',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description:
      'Alt attributes such as "image", "logo", or file names rarely communicate informative content.',
    impactExplanation: 'Placeholder alt text wastes user time without describing purpose.',
    remediationSummary: 'Replace generic alt words with what the image conveys in context.',
  });

  pushBucket(decorativeAltPassNodes.slice(0, 15), {
    id: 'wis:img-decorative-pass:pass',
    ruleId: 'decorative-image-alt',
    title: 'Decorative images properly marked with empty alt=""',
    status: 'pass',
    severity: 'minor',
    wcagCriteria: ['WCAG 1.1.1 Non-text Content (A)'],
    category: 'images',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'Non-interactive images using alt="" are cleanly ignored by screen readers.',
    impactExplanation: 'Avoids noisy announcements on decorative graphics.',
    remediationSummary: 'Confirm these images are indeed purely decorative.',
  });

  pushBucket(svgNoNameNodes, {
    id: 'wis:svg-missing-name:violation',
    ruleId: 'svg-img-alt',
    title: 'Informative SVG graphics missing accessible name',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 1.1.1 Non-text Content (A)'],
    category: 'images',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'Inline <svg> graphics lack a <title>, aria-label, or aria-hidden="true".',
    impactExplanation:
      'Inline vector icons and diagrams are announced unpredictably across screen readers.',
    remediationSummary:
      'Add aria-label or <title> for meaningful graphics, or aria-hidden="true" if decorative.',
  });

  pushBucket(emptyHeadingNodes, {
    id: 'wis:empty-heading:violation',
    ruleId: 'empty-heading',
    title: 'Empty heading element',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)', 'WCAG 2.4.6 Headings and Labels (AA)'],
    category: 'headings-landmarks',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'A heading tag (<h1..h6>) renders with zero accessible text.',
    impactExplanation: 'Screen reader heading menus list blank entries.',
    remediationSummary: 'Add heading text or replace the empty tag with non-heading layout markup.',
  });

  pushBucket(skippedHeadingNodes, {
    id: 'wis:skipped-heading-level:needs-review',
    ruleId: 'heading-order',
    title: 'Skipped heading level in outline (advisory)',
    status: 'needs-review',
    severity: 'moderate',
    wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)'],
    category: 'headings-landmarks',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description: 'Heading hierarchy skips one or more levels (e.g., <h1> followed by <h3>).',
    impactExplanation:
      'Sequential heading ranks clarify page structure for keyboard and screen reader users.',
    remediationSummary:
      'Use sequential heading tags for outline order and CSS classes for visual size.',
  });

  pushBucket(unlabeledFormNodes, {
    id: 'wis:form-unlabeled:violation',
    ruleId: 'label',
    title: 'Form controls missing accessible label',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'forms',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'Form fields, checkboxes, radios, or selects lack an associated <label> or ARIA label.',
    impactExplanation: 'Users cannot tell what input is requested before typing or toggling.',
    remediationSummary: 'Connect a native <label for="..."> element to each control id.',
    codeExample:
      '<label for="terms">\n  <input id="terms" type="checkbox" /> Accept terms\n</label>',
  });

  pushBucket(brokenForLabelNodes, {
    id: 'wis:label-broken-for:violation',
    ruleId: 'label-broken-for',
    title: '<label for="..."> points to missing control id',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)'],
    category: 'forms',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'A <label> element specifies a "for" attribute whose target id does not exist.',
    impactExplanation:
      'Clicking the label fails to focus the input and assistive tech loses association.',
    remediationSummary:
      'Match the <label for="..."> value strictly to the form control id attribute.',
  });

  pushBucket(invalidErrorAssocNodes, {
    id: 'wis:invalid-error-assoc:needs-review',
    ruleId: 'form-error-association',
    title: 'Invalid field lacks aria-errormessage or aria-describedby',
    status: 'needs-review',
    severity: 'moderate',
    wcagCriteria: ['WCAG 3.3.1 Error Identification (A)'],
    category: 'forms',
    source: 'wcag-supplemental',
    confidence: 'partial',
    description: 'A field marked aria-invalid="true" has no programmatic link to an error message.',
    impactExplanation:
      'Screen reader users hearing "invalid entry" may miss why validation failed.',
    remediationSummary:
      'Reference the visible validation message container via aria-describedby or aria-errormessage.',
  });

  pushBucket(invalidRoleNodes, {
    id: 'wis:aria-invalid-role:violation',
    ruleId: 'aria-roles',
    title: 'Invalid ARIA role attribute value',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'An element declares a role value not defined in WAI-ARIA.',
    impactExplanation: 'Invalid roles strip intended semantics across browsers and screen readers.',
    remediationSummary: 'Use native HTML elements first, or replace with a valid WAI-ARIA role.',
  });

  pushBucket(invalidAriaAttrNodes, {
    id: 'wis:aria-invalid-attr:violation',
    ruleId: 'aria-valid-attr',
    title: 'Invalid or unrecognized aria-* attribute',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'An element uses a non-standard or misspelled aria-* attribute.',
    impactExplanation: 'Assistive technologies ignore unknown ARIA attributes.',
    remediationSummary:
      'Fix the ARIA attribute spelling or remove unnecessary attributes when native HTML suffices.',
  });

  pushBucket(missingRequiredAriaNodes, {
    id: 'wis:aria-required-attr:violation',
    ruleId: 'aria-required-attr',
    title: 'ARIA widget missing required state attributes',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'Custom ARIA roles (checkbox, switch, slider, combobox, etc.) omit required ARIA state attributes.',
    impactExplanation: 'Screen readers cannot announce checked, expanded, or slider values.',
    remediationSummary:
      'Prefer native HTML (<input type="checkbox">, <button>), or set all required aria-* states.',
  });

  pushBucket(brokenAriaRefNodes, {
    id: 'wis:aria-broken-ref:violation',
    ruleId: 'aria-broken-references',
    title: 'Broken aria-labelledby / aria-describedby ID reference',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 1.3.1 Info and Relationships (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'aria-labelledby or aria-describedby references an element id not present in scope.',
    impactExplanation: 'Intended labels or hints are silently omitted.',
    remediationSummary:
      'Ensure referenced IDs exist within the same document/ShadowRoot and spell-match.',
  });

  pushBucket(conflictingSemanticsNodes, {
    id: 'wis:aria-conflicting-semantics:violation',
    ruleId: 'aria-conflicting-semantics',
    title: 'Conflicting native HTML element and ARIA role',
    status: 'violation',
    severity: 'moderate',
    wcagCriteria: ['WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'Native semantics clash with explicit ARIA role overrides (e.g., <a href role="button">).',
    impactExplanation:
      'Key activation expectations (Space vs Enter) diverge between native link and button semantics.',
    remediationSummary:
      'Use native <button type="button"> for actions and <a href> strictly for navigation.',
  });

  pushBucket(ariaHiddenFocusNodes, {
    id: 'wis:aria-hidden-focus:violation',
    ruleId: 'aria-hidden-focus',
    title: 'Focusable element marked with aria-hidden="true"',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 2.4.3 Focus Order (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'A keyboard-focusable element hides itself from screen readers via aria-hidden="true".',
    impactExplanation:
      'Keyboard users land on focus stops that announce nothing to screen readers.',
    remediationSummary: 'Remove aria-hidden or make hidden elements inert / tabindex="-1".',
  });

  pushBucket(duplicateIdNodes, {
    id: 'wis:duplicate-ids:violation',
    ruleId: 'duplicate-id-aria',
    title: 'Duplicate HTML id attributes found in document',
    status: 'violation',
    severity: 'moderate',
    wcagCriteria: ['WCAG 4.1.1 / 4.1.2 Name, Role, Value (A)'],
    category: 'aria',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'Multiple elements share identical id values in the same document scope.',
    impactExplanation: 'Labels, skip links, and aria-labelledby references bind to the wrong node.',
    remediationSummary: 'Ensure every id value is unique across the document.',
  });

  pushBucket(positiveTabindexNodes, {
    id: 'wis:positive-tabindex:violation',
    ruleId: 'tabindex',
    title: 'Positive tabindex (> 0) disrupts keyboard focus order',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 2.4.3 Focus Order (A)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'Elements declare tabindex values above 0.',
    impactExplanation: 'Keyboard Tab sequence jumps unexpectedly before returning to DOM flow.',
    remediationSummary:
      'Replace positive tabindex values with logical DOM order and tabindex="0" only where needed.',
  });

  pushBucket(clickableNonInteractiveNodes, {
    id: 'wis:clickable-non-interactive:violation',
    ruleId: 'clickable-non-interactive',
    title: 'Clickable non-interactive element inaccessible to keyboard',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 2.1.1 Keyboard (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: 'A <div>/<span>/<li> carries onclick without a keyboard role or tabindex.',
    impactExplanation: 'Keyboard-only users cannot Tab to or activate the element.',
    remediationSummary: 'Replace the element with native <button type="button"> or <a href>.',
    codeExample: '<button type="button" onClick={handleAction}>Submit</button>',
  });

  pushBucket(missingFocusOutlineNodes, {
    id: 'wis:focus-outline-none:needs-review',
    ruleId: 'focus-visible-check',
    title: 'Focusable control declares outline: none without static fallback',
    status: 'needs-review',
    severity: 'moderate',
    wcagCriteria: ['WCAG 2.4.7 Focus Visible (AA)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description:
      'Resting computed style suppresses focus outline without a static shadow indicator; dynamic :focus-visible styles must be verified manually.',
    impactExplanation:
      'Keyboard users lose sight of where focus sits without a visible focus ring.',
    remediationSummary:
      'Ensure :focus-visible provides at least a 2px high-contrast outline or ring.',
    codeExample: '.btn:focus-visible { outline: 2px solid #8b5cf6; outline-offset: 2px; }',
  });

  pushBucket(dialogFocusReviewNodes, {
    id: 'wis:dialog-focus-review:needs-review',
    ruleId: 'dialog-accessibility',
    title: 'Dialog / popover accessibility and focus containment review',
    status: 'needs-review',
    severity: 'moderate',
    wcagCriteria: ['WCAG 2.4.3 Focus Order (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description:
      'Modal dialog/popover lacks explicit accessible name or requires keyboard Escape/focus-return testing.',
    impactExplanation:
      'Focus escaping behind modals prevents keyboard users from dismissing overlays.',
    remediationSummary:
      'Give <dialog> an aria-labelledby/aria-label and verify focus trapping and Escape handling.',
  });

  pushBucket(emptyButtonNodes, {
    id: 'wis:empty-button:violation',
    ruleId: 'button-name',
    title: 'Buttons without accessible name',
    status: 'violation',
    severity: 'critical',
    wcagCriteria: ['WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description:
      'Native <button> elements have no visible text, aria-label, aria-labelledby, or title.',
    impactExplanation: 'Icon-only buttons cannot be identified by screen readers or voice control.',
    remediationSummary: 'Add concise text or aria-label describing the button action.',
  });

  pushBucket(emptyLinkNodes, {
    id: 'wis:empty-link:violation',
    ruleId: 'link-name',
    title: 'Links without discernible accessible name',
    status: 'violation',
    severity: 'serious',
    wcagCriteria: ['WCAG 2.4.4 Link Purpose (A)', 'WCAG 4.1.2 Name, Role, Value (A)'],
    category: 'document',
    source: 'wcag-supplemental',
    confidence: 'confirmed',
    description: '<a href> elements contain no readable text or alternative text.',
    impactExplanation: 'Destination is completely hidden from screen reader navigation.',
    remediationSummary: 'Add descriptive link text or image alt inside the anchor.',
  });

  pushBucket(smallTargetNodes, {
    id: 'wis:small-target-size:needs-review',
    ruleId: 'target-size',
    title: 'Interactive target below 24×24px (WCAG 2.2 AA advisory)',
    status: 'needs-review',
    severity: 'minor',
    wcagCriteria: ['WCAG 2.5.8 Target Size (Minimum) (WCAG 2.2 AA)'],
    category: 'keyboard',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description:
      'Interactive targets measure under 24×24px; verify whether 24px spacing or inline exceptions apply.',
    impactExplanation:
      'Tiny targets cause accidental taps on touch or motor-impaired pointer setups.',
    remediationSummary:
      'Increase padding or spacing around the interactive control to >= 24×24 CSS px.',
  });

  pushBucket(ambiguousLinkNodes, {
    id: 'wis:ambiguous-links:needs-review',
    ruleId: 'ambiguous-link-text',
    title: 'Generic or ambiguous repeated link labels',
    status: 'needs-review',
    severity: 'minor',
    wcagCriteria: ['WCAG 2.4.4 Link Purpose (In Context) (A)'],
    category: 'document',
    source: 'wcag-supplemental',
    confidence: 'manual-review',
    description:
      'Links use generic phrases ("click here", "read more") or identical text pointing to distinct URLs.',
    impactExplanation:
      'Users jumping via link lists cannot distinguish destinations without surrounding context.',
    remediationSummary: 'Write self-explanatory link labels identifying each unique destination.',
  });

  return findings;
}
