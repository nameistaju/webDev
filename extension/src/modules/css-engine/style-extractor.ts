import type {
  BoxModelSnapshot,
  CategorizedCss,
  CssCustomPropertyEntry,
  DeclaredRuleMatch,
  RectBox,
  SideBox,
} from '@wis/shared-types';
import { parseCssColor } from './color-utils.js';

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

export function extractSideBoxes(computed: CSSStyleDeclaration): {
  readonly margin: SideBox;
  readonly border: SideBox;
  readonly padding: SideBox;
} {
  return {
    margin: {
      top: px(computed.marginTop),
      right: px(computed.marginRight),
      bottom: px(computed.marginBottom),
      left: px(computed.marginLeft),
    },
    border: {
      top: px(computed.borderTopWidth),
      right: px(computed.borderRightWidth),
      bottom: px(computed.borderBottomWidth),
      left: px(computed.borderLeftWidth),
    },
    padding: {
      top: px(computed.paddingTop),
      right: px(computed.paddingRight),
      bottom: px(computed.paddingBottom),
      left: px(computed.paddingLeft),
    },
  };
}

export function extractBoxModel(
  computed: CSSStyleDeclaration,
  viewportRect: RectBox,
): BoxModelSnapshot {
  const { margin, border, padding } = extractSideBoxes(computed);
  const contentWidth = Math.max(
    0,
    Math.round(
      (viewportRect.width - border.left - border.right - padding.left - padding.right) * 100,
    ) / 100,
  );
  const contentHeight = Math.max(
    0,
    Math.round(
      (viewportRect.height - border.top - border.bottom - padding.top - padding.bottom) * 100,
    ) / 100,
  );

  return {
    content: {
      x: Math.round((viewportRect.x + border.left + padding.left) * 100) / 100,
      y: Math.round((viewportRect.y + border.top + padding.top) * 100) / 100,
      width: contentWidth,
      height: contentHeight,
    },
    padding,
    border,
    margin,
    boxSizing: computed.boxSizing || 'content-box',
  };
}

function pickProperties(
  computed: CSSStyleDeclaration,
  names: readonly string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of names) {
    const val = computed.getPropertyValue(name);
    if (val) out[name] = val;
  }
  return out;
}

const LAYOUT_PROPS = [
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'overflow',
  'overflow-x',
  'overflow-y',
  'box-sizing',
] as const;

const BOX_PROPS = [
  'width',
  'height',
  'min-width',
  'max-width',
  'min-height',
  'max-height',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
] as const;

const VISUAL_PROPS = [
  'color',
  'background',
  'background-color',
  'background-image',
  'box-shadow',
  'opacity',
  'transform',
] as const;

const FLEX_GRID_PROPS = [
  'flex-direction',
  'flex-wrap',
  'justify-content',
  'align-items',
  'align-content',
  'gap',
  'row-gap',
  'column-gap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'grid-template-columns',
  'grid-template-rows',
  'grid-template-areas',
  'grid-auto-flow',
] as const;

const MOTION_PROPS = [
  'transition',
  'transition-property',
  'transition-duration',
  'transition-timing-function',
  'animation',
  'animation-name',
  'animation-duration',
  'animation-timing-function',
] as const;

function readRuleDeclarations(style: CSSStyleDeclaration): Record<string, string> {
  const decls: Record<string, string> = {};
  for (let i = 0; i < style.length; i += 1) {
    const prop = style.item(i);
    if (!prop) continue;
    const val = style.getPropertyValue(prop);
    const prio = style.getPropertyPriority(prop);
    decls[prop] = prio ? `${val} !${prio}` : val;
  }
  return decls;
}

function collectMatchingRulesFromList(
  rules: CSSRuleList,
  element: Element,
  sourceLabel: string,
  matches: DeclaredRuleMatch[],
): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      try {
        if (element.matches(rule.selectorText)) {
          const declarations = readRuleDeclarations(rule.style);
          if (Object.keys(declarations).length > 0) {
            matches.push({
              selector: rule.selectorText,
              source: sourceLabel,
              origin: 'stylesheet',
              declarations,
            });
          }
        }
      } catch {
        // Ignore selectors invalid for .matches() (e.g. pseudo-elements).
      }
    } else if ('cssRules' in rule) {
      try {
        const nested = (rule as CSSGroupingRule).cssRules;
        collectMatchingRulesFromList(nested, element, sourceLabel, matches);
      } catch {
        // Ignore unreadable nested rules.
      }
    }
  }
}

export function extractCategorizedCss(element: Element): CategorizedCss {
  const computed = getComputedStyle(element);
  const allComputed: Record<string, string> = {};
  for (let i = 0; i < computed.length; i += 1) {
    const prop = computed.item(i);
    if (!prop) continue;
    const val = computed.getPropertyValue(prop);
    if (val) allComputed[prop] = val;
  }

  const declaredRules: DeclaredRuleMatch[] = [];
  const inaccessibleStylesheets: string[] = [];

  if (element instanceof HTMLElement || element instanceof SVGElement) {
    const inlineDecls = readRuleDeclarations(element.style);
    if (Object.keys(inlineDecls).length > 0) {
      declaredRules.push({
        selector: 'element.style',
        source: 'inline attribute',
        origin: 'inline',
        declarations: inlineDecls,
      });
    }
  }

  const root = element.getRootNode();
  const sheetCollections: Array<{
    sheets: StyleSheetList | readonly CSSStyleSheet[];
    label: string;
  }> = [{ sheets: element.ownerDocument.styleSheets, label: 'document' }];
  if (root instanceof ShadowRoot) {
    sheetCollections.push({ sheets: root.styleSheets, label: 'shadow-dom' });
    if (root.adoptedStyleSheets.length > 0) {
      sheetCollections.push({ sheets: root.adoptedStyleSheets, label: 'shadow-adopted' });
    }
  }

  for (const collection of sheetCollections) {
    for (const sheet of Array.from(collection.sheets)) {
      const sourceLabel = sheet.href ?? `${collection.label} <style>`;
      try {
        const cssRules = sheet.cssRules;
        collectMatchingRulesFromList(cssRules, element, sourceLabel, declaredRules);
      } catch {
        inaccessibleStylesheets.push(sourceLabel);
      }
    }
  }

  return {
    layout: pickProperties(computed, LAYOUT_PROPS),
    box: pickProperties(computed, BOX_PROPS),
    visual: pickProperties(computed, VISUAL_PROPS),
    flexGrid: pickProperties(computed, FLEX_GRID_PROPS),
    motion: pickProperties(computed, MOTION_PROPS),
    allComputed,
    declaredRules,
    inaccessibleStylesheets: Array.from(new Set(inaccessibleStylesheets)),
  };
}

export function extractCssCustomProperties(documents: readonly Document[]): {
  readonly customProperties: readonly CssCustomPropertyEntry[];
  readonly inaccessibleStylesheets: readonly string[];
} {
  const seen = new Map<string, CssCustomPropertyEntry>();
  const inaccessible: string[] = [];

  const recordProp = (
    name: string,
    value: string,
    scope: string,
    computedSource?: CSSStyleDeclaration,
  ) => {
    if (!name.startsWith('--')) return;
    const key = `${scope}::${name}`;
    if (seen.has(key)) return;
    let resolvedHex: string | null = parseCssColor(value)?.hex ?? null;
    if (!resolvedHex && computedSource) {
      const computedVal = computedSource.getPropertyValue(name).trim();
      resolvedHex = parseCssColor(computedVal)?.hex ?? null;
    }
    seen.set(key, { name, value: value.trim(), resolvedHex, scope });
  };

  for (const doc of documents) {
    const rootComputed = doc.documentElement ? getComputedStyle(doc.documentElement) : undefined;
    for (const sheet of Array.from(doc.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule instanceof CSSStyleRule) {
            for (let i = 0; i < rule.style.length; i += 1) {
              const prop = rule.style.item(i);
              if (prop.startsWith('--')) {
                recordProp(
                  prop,
                  rule.style.getPropertyValue(prop),
                  rule.selectorText,
                  rootComputed,
                );
              }
            }
          }
        }
      } catch {
        if (sheet.href) inaccessible.push(sheet.href);
      }
    }

    if (doc.documentElement instanceof HTMLElement) {
      for (let i = 0; i < doc.documentElement.style.length; i += 1) {
        const prop = doc.documentElement.style.item(i);
        if (prop.startsWith('--')) {
          recordProp(
            prop,
            doc.documentElement.style.getPropertyValue(prop),
            ':root (inline)',
            rootComputed,
          );
        }
      }
    }
  }

  return {
    customProperties: Array.from(seen.values()),
    inaccessibleStylesheets: Array.from(new Set(inaccessible)),
  };
}
