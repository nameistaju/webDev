import type {
  AnimationKeyframeRuleInfo,
  AnimationKeyframeStep,
  KeyframePropertyValue,
  ReducedMotionRuleInfo,
} from '@wis/shared-types';
import { normalizeKeyframeOffset } from './time-parser.js';

export interface StylesheetMotionMetadata {
  readonly keyframeRules: readonly AnimationKeyframeRuleInfo[];
  readonly keyframesByName: ReadonlyMap<string, readonly AnimationKeyframeRuleInfo[]>;
  readonly reducedMotionRules: readonly ReducedMotionRuleInfo[];
  readonly inaccessibleStylesheets: readonly string[];
}

function isKeyframesRule(rule: CSSRule): rule is CSSKeyframesRule {
  return (
    (typeof CSSKeyframesRule !== 'undefined' && rule instanceof CSSKeyframesRule) ||
    (rule.type === 7 && 'name' in rule && 'cssRules' in rule)
  );
}

function isMediaRule(rule: CSSRule): rule is CSSMediaRule {
  return (
    (typeof CSSMediaRule !== 'undefined' && rule instanceof CSSMediaRule) ||
    (rule.type === 4 && 'cssRules' in rule)
  );
}

function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  return (
    (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) ||
    (rule.type === 1 && 'selectorText' in rule)
  );
}

function extractKeyframeSteps(kfRule: CSSKeyframesRule): readonly AnimationKeyframeStep[] {
  const steps: AnimationKeyframeStep[] = [];
  for (const child of Array.from(kfRule.cssRules)) {
    const keyframe = child as CSSKeyframeRule;
    const keyText = keyframe.keyText || '';
    const { offset, offsetLabel } = normalizeKeyframeOffset(keyText);
    const props: KeyframePropertyValue[] = [];
    if (keyframe.style) {
      for (let i = 0; i < keyframe.style.length; i += 1) {
        const prop = keyframe.style.item(i);
        const val = keyframe.style.getPropertyValue(prop);
        const priority = keyframe.style.getPropertyPriority(prop);
        if (prop && val) {
          props.push({
            property: prop,
            value: priority ? `${val} !${priority}` : val,
          });
        }
      }
    }
    steps.push({
      offset,
      offsetLabel,
      properties: props,
      rawCssText: keyframe.cssText || '',
    });
  }

  return steps.sort((a, b) => (a.offset ?? 2) - (b.offset ?? 2));
}

function checkReducedMotionDeclaration(style: CSSStyleDeclaration): {
  readonly overridesAnimation: boolean;
  readonly overridesTransition: boolean;
  readonly summary: string;
} {
  let overridesAnimation = false;
  let overridesTransition = false;
  const parts: string[] = [];

  for (let i = 0; i < style.length; i += 1) {
    const prop = style.item(i);
    if (!prop) continue;
    const val = style.getPropertyValue(prop);
    if (prop.startsWith('animation')) {
      overridesAnimation = true;
      parts.push(`${prop}: ${val}`);
    } else if (prop.startsWith('transition')) {
      overridesTransition = true;
      parts.push(`${prop}: ${val}`);
    } else if (prop === 'scroll-behavior') {
      parts.push(`${prop}: ${val}`);
    }
  }

  return {
    overridesAnimation,
    overridesTransition,
    summary: parts.join('; '),
  };
}

function walkCssRulesForMotion(
  rules: CSSRuleList,
  sourceLabel: string,
  mediaStack: readonly string[],
  outKeyframes: AnimationKeyframeRuleInfo[],
  outReducedMotion: ReducedMotionRuleInfo[],
): void {
  for (const rule of Array.from(rules)) {
    if (isKeyframesRule(rule)) {
      const steps = extractKeyframeSteps(rule);
      const mediaQuery = mediaStack.length > 0 ? mediaStack.join(' and ') : undefined;
      outKeyframes.push({
        name: rule.name,
        source: sourceLabel,
        ...(mediaQuery ? { mediaQuery } : {}),
        steps,
        linkedSelectors: [],
        origin: 'stylesheet',
        rawCssText: rule.cssText || '',
      });
      continue;
    }

    if (isMediaRule(rule)) {
      const condition = rule.conditionText || rule.media?.mediaText || '';
      const nextStack = condition ? [...mediaStack, condition] : mediaStack;
      walkCssRulesForMotion(rule.cssRules, sourceLabel, nextStack, outKeyframes, outReducedMotion);
      continue;
    }

    if (isStyleRule(rule)) {
      const joinedMedia = mediaStack.join(' and ');
      if (/prefers-reduced-motion/i.test(joinedMedia)) {
        const decl = checkReducedMotionDeclaration(rule.style);
        if (decl.summary || rule.style.length > 0) {
          outReducedMotion.push({
            mediaQuery: joinedMedia,
            selector: rule.selectorText || '*',
            overridesAnimation: decl.overridesAnimation,
            overridesTransition: decl.overridesTransition,
            declarationSummary: decl.summary || '(non-animation properties only)',
            source: sourceLabel,
          });
        }
      }
      continue;
    }

    // Handle nested grouping rules such as @supports or @layer
    if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
      walkCssRulesForMotion(
        (rule as CSSGroupingRule).cssRules,
        sourceLabel,
        mediaStack,
        outKeyframes,
        outReducedMotion,
      );
    }
  }
}

export function extractStylesheetMotionMetadata(
  documents: readonly Document[],
  shadowRoots: readonly ShadowRoot[] = [],
): StylesheetMotionMetadata {
  const keyframeRules: AnimationKeyframeRuleInfo[] = [];
  const reducedMotionRules: ReducedMotionRuleInfo[] = [];
  const inaccessible = new Set<string>();
  const processedSheets = new Set<CSSStyleSheet>();

  const inspectSheetList = (
    sheets: StyleSheetList | readonly CSSStyleSheet[],
    scopeLabel: string,
  ) => {
    for (const sheet of Array.from(sheets)) {
      if (processedSheets.has(sheet)) continue;
      processedSheets.add(sheet);
      const sourceLabel = sheet.href || `${scopeLabel} <style>`;
      try {
        const rules = sheet.cssRules;
        walkCssRulesForMotion(rules, sourceLabel, [], keyframeRules, reducedMotionRules);
      } catch {
        inaccessible.add(sourceLabel);
      }
    }
  };

  for (let i = 0; i < documents.length; i += 1) {
    const doc = documents[i]!;
    inspectSheetList(doc.styleSheets, i === 0 ? 'document' : `iframe[${i}]`);
    if (doc.adoptedStyleSheets) {
      inspectSheetList(
        doc.adoptedStyleSheets,
        i === 0 ? 'document-adopted' : `iframe[${i}]-adopted`,
      );
    }
  }

  for (let i = 0; i < shadowRoots.length; i += 1) {
    const root = shadowRoots[i]!;
    inspectSheetList(root.styleSheets, `shadow-dom[${i}]`);
    if (root.adoptedStyleSheets) {
      inspectSheetList(root.adoptedStyleSheets, `shadow-dom[${i}]-adopted`);
    }
  }

  const keyframesByName = new Map<string, AnimationKeyframeRuleInfo[]>();
  for (const rule of keyframeRules) {
    const list = keyframesByName.get(rule.name) ?? [];
    list.push(rule);
    keyframesByName.set(rule.name, list);
  }

  return {
    keyframeRules,
    keyframesByName,
    reducedMotionRules,
    inaccessibleStylesheets: Array.from(inaccessible),
  };
}
