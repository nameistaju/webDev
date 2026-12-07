import type {
  ComponentPatternExample,
  ComponentPatternKind,
  DesignSystemComponentPattern,
} from '@wis/shared-types';
import { parseCssColor } from '../css-engine/index.js';
import { formatElementLabel, type DomNodeRegistry } from '../dom-engine/index.js';
import { fnvHash, inferredProvenance } from './provenance.js';

interface MutablePatternGroup {
  readonly kind: ComponentPatternKind;
  readonly label: string;
  readonly signature: string;
  readonly styleSummary: Readonly<Record<string, string>>;
  count: number;
  readonly examples: ComponentPatternExample[];
}

const PATTERN_TITLES: Readonly<Record<ComponentPatternKind, string>> = {
  button: 'Button',
  card: 'Card / Surface Block',
  navigation: 'Navigation',
  'form-control': 'Form Control',
  badge: 'Badge / Pill',
  container: 'Layout Container',
  header: 'Header',
  footer: 'Footer',
};

const IMPLEMENTATION_DISCLAIMER =
  'Grouped by DOM semantics and computed visual similarity; does not imply shared underlying component implementation.';

function sanitizePreviewText(element: Element): string {
  const raw =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.placeholder || element.value || element.name || element.type
      : (element.textContent ?? '');
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return formatElementLabel(element);
  return cleaned.length > 48 ? `${cleaned.slice(0, 45)}...` : cleaned;
}

function getClassString(element: Element): string {
  if (typeof element.className === 'string') return element.className;
  const attr = element.getAttribute('class');
  return attr ?? '';
}

function classifyElementPattern(
  element: Element,
  computed: CSSStyleDeclaration,
): ComponentPatternKind | null {
  const tag = element.tagName.toLowerCase();
  const role = element.getAttribute('role')?.trim().toLowerCase() ?? '';
  const cls = getClassString(element).toLowerCase();

  if (tag === 'header' || role === 'banner') {
    return 'header';
  }
  if (tag === 'footer' || role === 'contentinfo') {
    return 'footer';
  }
  if (tag === 'nav' || role === 'navigation') {
    return 'navigation';
  }
  if (tag === 'input' || tag === 'select' || tag === 'textarea') {
    const inputType = tag === 'input' ? (element as HTMLInputElement).type.toLowerCase() : '';
    if (inputType === 'hidden') return null;
    if (inputType === 'button' || inputType === 'submit' || inputType === 'reset') {
      return 'button';
    }
    return 'form-control';
  }

  if (tag === 'button' || role === 'button') {
    return 'button';
  }
  if (
    tag === 'a' &&
    (/\b(?:btn|button|cta)\b/.test(cls) ||
      (Number.parseFloat(computed.paddingLeft) >= 12 &&
        computed.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        computed.display.includes('inline')))
  ) {
    return 'button';
  }

  if (/\b(?:badge|pill|chip|tag|status)\b/.test(cls)) {
    return 'badge';
  }
  if (
    (tag === 'span' || tag === 'div') &&
    computed.display.includes('inline') &&
    Number.parseFloat(computed.fontSize) <= 13 &&
    Number.parseFloat(computed.borderRadius) >= 6 &&
    (computed.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
      (computed.borderTopStyle !== 'none' && Number.parseFloat(computed.borderTopWidth) > 0))
  ) {
    return 'badge';
  }

  if (tag === 'article' || /\bcard\b/.test(cls)) {
    return 'card';
  }
  if (
    (tag === 'div' || tag === 'section' || tag === 'li') &&
    element.children.length >= 2 &&
    Number.parseFloat(computed.borderRadius) >= 4 &&
    (computed.boxShadow !== 'none' ||
      (computed.borderTopStyle !== 'none' && Number.parseFloat(computed.borderTopWidth) > 0)) &&
    Number.parseFloat(computed.paddingTop) >= 8
  ) {
    return 'card';
  }

  if (
    tag === 'main' ||
    /\b(?:container|wrapper|shell)\b/.test(cls) ||
    (computed.maxWidth !== 'none' && Number.parseFloat(computed.maxWidth) >= 480)
  ) {
    return 'container';
  }

  return null;
}

export class ComponentPatternDetector {
  private readonly groups = new Map<string, MutablePatternGroup>();

  recordElement(
    element: Element,
    computed: CSSStyleDeclaration,
    getSelector: () => string,
    registry: DomNodeRegistry,
  ): void {
    const kind = classifyElementPattern(element, computed);
    if (!kind) return;

    const bgHex = parseCssColor(computed.backgroundColor)?.hex ?? computed.backgroundColor;
    const textHex = parseCssColor(computed.color)?.hex ?? computed.color;
    const radius = computed.borderRadius || '0px';
    const padding = `${computed.paddingTop} ${computed.paddingRight}`;
    const hasBorder =
      computed.borderTopStyle !== 'none' && Number.parseFloat(computed.borderTopWidth) > 0;
    const borderDesc = hasBorder ? `${computed.borderTopWidth} ${computed.borderTopStyle}` : 'none';
    const hasShadow = computed.boxShadow && computed.boxShadow !== 'none' ? 'yes' : 'no';
    const display = computed.display || 'block';

    // Signature balances grouping recurring visual variants without exploding into N=1 groups
    const signature =
      kind === 'button' || kind === 'badge' || kind === 'form-control'
        ? `${kind}|${bgHex}|${textHex}|${radius}|${padding}|${borderDesc}`
        : kind === 'card'
          ? `${kind}|${bgHex}|${radius}|${borderDesc}|shadow:${hasShadow}`
          : `${kind}|${display}|${computed.maxWidth || 'none'}`;

    const styleSummary: Record<string, string> = {
      display,
      background: bgHex,
      color: textHex,
      radius,
      padding,
      border: borderDesc,
      ...(hasShadow === 'yes' ? { shadow: 'present' } : {}),
      ...(computed.maxWidth && computed.maxWidth !== 'none' ? { maxWidth: computed.maxWidth } : {}),
    };

    const selector = getSelector();
    const nodeId = registry.getOrAssignId(element);
    const example: ComponentPatternExample = {
      nodeId,
      selector,
      tagName: element.tagName.toLowerCase(),
      textPreview: sanitizePreviewText(element),
      summaryStyles: styleSummary,
    };

    const existing = this.groups.get(signature);
    if (existing) {
      existing.count += 1;
      if (existing.examples.length < 6) {
        existing.examples.push(example);
      }
      return;
    }

    this.groups.set(signature, {
      kind,
      label: PATTERN_TITLES[kind],
      signature,
      styleSummary,
      count: 1,
      examples: [example],
    });
  }

  build(): readonly DesignSystemComponentPattern[] {
    const variantCounters = new Map<ComponentPatternKind, number>();
    return Array.from(this.groups.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 40)
      .map((group) => {
        const variantIdx = (variantCounters.get(group.kind) ?? 0) + 1;
        variantCounters.set(group.kind, variantIdx);
        const variantSuffix = variantIdx > 1 ? ` · Variant ${variantIdx}` : '';
        return {
          id: `comp-${fnvHash(group.signature)}`,
          kind: group.kind,
          label: `${group.label}${variantSuffix}`,
          signature: group.signature,
          count: group.count,
          styleSummary: group.styleSummary,
          examples: group.examples,
          provenance: inferredProvenance(
            `Pattern "${group.label}" grouped from DOM role/tag heuristics and shared computed CSS (${group.count} instance(s)).`,
          ),
          implementationDisclaimer: IMPLEMENTATION_DISCLAIMER,
        };
      });
  }
}
