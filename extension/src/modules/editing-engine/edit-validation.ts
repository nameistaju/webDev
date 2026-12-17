import type { EditableCategory, ValidationResult } from '@wis/shared-types';
import { extractGradients, parseCssColor } from '../css-engine/index.js';

export type EditablePropertyKind =
  | 'color'
  | 'gradient'
  | 'background'
  | 'font-family'
  | 'length-auto'
  | 'length-none'
  | 'length-nonneg'
  | 'line-height'
  | 'letter-spacing'
  | 'font-weight'
  | 'opacity'
  | 'box-shadow'
  | 'grid-template'
  | 'integer'
  | 'enum';

export interface EditablePropertySpec {
  readonly property: string;
  readonly category: EditableCategory;
  readonly kind: EditablePropertyKind;
  readonly allowedValues?: readonly string[];
}

export const EDITABLE_PROPERTY_SPECS: readonly EditablePropertySpec[] = [
  // Color Editor
  { property: 'color', category: 'color', kind: 'color' },
  { property: 'background-color', category: 'color', kind: 'color' },
  { property: 'border-color', category: 'color', kind: 'color' },
  { property: 'fill', category: 'color', kind: 'color' },
  { property: 'stroke', category: 'color', kind: 'color' },
  { property: 'background-image', category: 'color', kind: 'gradient' },

  // Typography Editor
  { property: 'font-family', category: 'typography', kind: 'font-family' },
  { property: 'font-size', category: 'typography', kind: 'length-nonneg' },
  { property: 'font-weight', category: 'typography', kind: 'font-weight' },
  { property: 'line-height', category: 'typography', kind: 'line-height' },
  { property: 'letter-spacing', category: 'typography', kind: 'letter-spacing' },
  {
    property: 'text-align',
    category: 'typography',
    kind: 'enum',
    allowedValues: ['left', 'center', 'right', 'justify', 'start', 'end'],
  },
  {
    property: 'text-decoration',
    category: 'typography',
    kind: 'enum',
    allowedValues: ['none', 'underline', 'overline', 'line-through'],
  },
  {
    property: 'text-transform',
    category: 'typography',
    kind: 'enum',
    allowedValues: ['none', 'uppercase', 'lowercase', 'capitalize'],
  },
  {
    property: 'font-style',
    category: 'typography',
    kind: 'enum',
    allowedValues: ['normal', 'italic', 'oblique'],
  },

  // Spacing & Dimensions Editor
  { property: 'width', category: 'spacing', kind: 'length-auto' },
  { property: 'height', category: 'spacing', kind: 'length-auto' },
  { property: 'min-width', category: 'spacing', kind: 'length-auto' },
  { property: 'max-width', category: 'spacing', kind: 'length-none' },
  { property: 'min-height', category: 'spacing', kind: 'length-auto' },
  { property: 'max-height', category: 'spacing', kind: 'length-none' },
  { property: 'margin-top', category: 'spacing', kind: 'length-auto' },
  { property: 'margin-right', category: 'spacing', kind: 'length-auto' },
  { property: 'margin-bottom', category: 'spacing', kind: 'length-auto' },
  { property: 'margin-left', category: 'spacing', kind: 'length-auto' },
  { property: 'padding-top', category: 'spacing', kind: 'length-nonneg' },
  { property: 'padding-right', category: 'spacing', kind: 'length-nonneg' },
  { property: 'padding-bottom', category: 'spacing', kind: 'length-nonneg' },
  { property: 'padding-left', category: 'spacing', kind: 'length-nonneg' },
  { property: 'row-gap', category: 'spacing', kind: 'length-nonneg' },
  { property: 'column-gap', category: 'spacing', kind: 'length-nonneg' },
  { property: 'gap', category: 'spacing', kind: 'length-nonneg' },
  {
    property: 'display',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['block', 'inline-block', 'flex', 'inline-flex', 'grid', 'inline-grid'],
  },
  {
    property: 'flex-direction',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['row', 'row-reverse', 'column', 'column-reverse'],
  },
  {
    property: 'flex-wrap',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['nowrap', 'wrap', 'wrap-reverse'],
  },
  {
    property: 'justify-content',
    category: 'spacing',
    kind: 'enum',
    allowedValues: [
      'flex-start',
      'center',
      'flex-end',
      'space-between',
      'space-around',
      'space-evenly',
      'start',
      'end',
      'stretch',
    ],
  },
  {
    property: 'align-items',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['stretch', 'flex-start', 'center', 'flex-end', 'baseline', 'start', 'end'],
  },
  {
    property: 'justify-items',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['stretch', 'start', 'center', 'end'],
  },
  {
    property: 'align-self',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['auto', 'stretch', 'flex-start', 'center', 'flex-end', 'baseline'],
  },
  { property: 'grid-template-columns', category: 'spacing', kind: 'grid-template' },
  { property: 'order', category: 'spacing', kind: 'integer' },
  {
    property: 'position',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['static', 'relative', 'absolute', 'fixed', 'sticky'],
  },
  { property: 'top', category: 'spacing', kind: 'length-auto' },
  { property: 'right', category: 'spacing', kind: 'length-auto' },
  { property: 'bottom', category: 'spacing', kind: 'length-auto' },
  { property: 'left', category: 'spacing', kind: 'length-auto' },
  {
    property: 'box-sizing',
    category: 'spacing',
    kind: 'enum',
    allowedValues: ['content-box', 'border-box'],
  },

  // Appearance Editor
  { property: 'border-width', category: 'appearance', kind: 'length-nonneg' },
  {
    property: 'border-style',
    category: 'appearance',
    kind: 'enum',
    allowedValues: ['none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge'],
  },
  { property: 'border-radius', category: 'appearance', kind: 'length-nonneg' },
  { property: 'box-shadow', category: 'appearance', kind: 'box-shadow' },
  { property: 'opacity', category: 'appearance', kind: 'opacity' },
  { property: 'background', category: 'appearance', kind: 'background' },
  {
    property: 'overflow',
    category: 'appearance',
    kind: 'enum',
    allowedValues: ['visible', 'hidden', 'scroll', 'auto', 'clip'],
  },
] as const;

const SPEC_BY_PROP = new Map<string, EditablePropertySpec>(
  EDITABLE_PROPERTY_SPECS.map((spec) => [spec.property, spec]),
);

const UNSAFE_CSS_PATTERN =
  /[;{}<>]|expression\s*\(|javascript:|@import|url\s*\(\s*['"]?\s*javascript:/i;
const LENGTH_REGEX = /^-?(?:\d+\.?\d*|\.\d+)(px|%|rem|em)$/;
const NONNEG_LENGTH_REGEX = /^(?:\d+\.?\d*|\.\d+)(px|%|rem|em)$/;
const UNITLESS_NUMBER_REGEX = /^-?(?:\d+\.?\d*|\.\d+)$/;

export function getEditablePropertySpec(property: string): EditablePropertySpec | null {
  return SPEC_BY_PROP.get(property.trim().toLowerCase()) ?? null;
}

export function isEditableProperty(property: string): boolean {
  return SPEC_BY_PROP.has(property.trim().toLowerCase());
}

function hasBalancedParens(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function validateCssEdit(property: string, rawValue: string): ValidationResult {
  const spec = getEditablePropertySpec(property);
  if (!spec) {
    return { ok: false, error: `Unsupported CSS property: ${property}` };
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return { ok: false, error: 'Value cannot be empty' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: 'Value exceeds maximum length' };
  }
  if (UNSAFE_CSS_PATTERN.test(trimmed) || !hasBalancedParens(trimmed)) {
    return { ok: false, error: 'Invalid or unsafe CSS syntax' };
  }

  const lower = trimmed.toLowerCase();

  switch (spec.kind) {
    case 'color': {
      if (lower === 'transparent' || lower === 'currentcolor' || lower === 'none') {
        return { ok: true, normalized: lower === 'currentcolor' ? 'currentColor' : lower };
      }
      const parsed = parseCssColor(trimmed);
      if (!parsed) {
        return { ok: false, error: 'Enter a valid HEX, RGB, HSL, or named CSS color' };
      }
      return { ok: true, normalized: trimmed };
    }

    case 'gradient': {
      if (lower === 'none') return { ok: true, normalized: 'none' };
      if (/url\s*\(/i.test(trimmed)) {
        return { ok: false, error: 'External url() values are not allowed in gradient editor' };
      }
      const gradients = extractGradients(trimmed);
      if (gradients.length === 0) {
        return { ok: false, error: 'Enter a valid linear, radial, or conic gradient or "none"' };
      }
      return { ok: true, normalized: trimmed };
    }

    case 'background': {
      if (lower === 'none' || lower === 'transparent') {
        return { ok: true, normalized: lower };
      }
      if (/url\s*\(/i.test(trimmed)) {
        return { ok: false, error: 'External url() values are not allowed in background editor' };
      }
      if (parseCssColor(trimmed) || extractGradients(trimmed).length > 0) {
        return { ok: true, normalized: trimmed };
      }
      return { ok: false, error: 'Enter a valid color, CSS gradient, or "none"' };
    }

    case 'font-family': {
      if (!/^[a-zA-Z0-9\s,"'_-]+$/.test(trimmed)) {
        return { ok: false, error: 'Font family contains unsupported characters' };
      }
      return { ok: true, normalized: trimmed };
    }

    case 'length-auto': {
      if (lower === 'auto' || lower === '0') {
        return { ok: true, normalized: lower === '0' ? '0px' : 'auto' };
      }
      if (LENGTH_REGEX.test(lower)) {
        return { ok: true, normalized: lower };
      }
      return { ok: false, error: 'Use px, %, rem, em, or auto' };
    }

    case 'length-none': {
      if (lower === 'none' || lower === 'auto' || lower === '0') {
        return { ok: true, normalized: lower === '0' ? '0px' : lower };
      }
      if (LENGTH_REGEX.test(lower)) {
        return { ok: true, normalized: lower };
      }
      return { ok: false, error: 'Use px, %, rem, em, none, or auto' };
    }

    case 'length-nonneg': {
      if (lower === '0') return { ok: true, normalized: '0px' };
      if (NONNEG_LENGTH_REGEX.test(lower)) {
        return { ok: true, normalized: lower };
      }
      if (
        (spec.property === 'border-radius' || spec.property === 'border-width') &&
        lower.split(/\s+/).every((part) => part === '0' || NONNEG_LENGTH_REGEX.test(part))
      ) {
        return { ok: true, normalized: lower };
      }
      return { ok: false, error: 'Use a non-negative length (px, %, rem, em)' };
    }

    case 'line-height': {
      if (lower === 'normal') return { ok: true, normalized: 'normal' };
      if (
        NONNEG_LENGTH_REGEX.test(lower) ||
        (UNITLESS_NUMBER_REGEX.test(lower) && Number(lower) >= 0)
      ) {
        return { ok: true, normalized: lower };
      }
      return { ok: false, error: 'Use unitless number, px, %, rem, em, or normal' };
    }

    case 'letter-spacing': {
      if (lower === 'normal' || lower === '0') {
        return { ok: true, normalized: lower === '0' ? '0px' : 'normal' };
      }
      if (LENGTH_REGEX.test(lower)) {
        return { ok: true, normalized: lower };
      }
      return { ok: false, error: 'Use px, rem, em, or normal' };
    }

    case 'font-weight': {
      const keywords = ['normal', 'bold', 'bolder', 'lighter'];
      if (keywords.includes(lower)) return { ok: true, normalized: lower };
      const num = Number(trimmed);
      if (Number.isInteger(num) && num >= 100 && num <= 900) {
        return { ok: true, normalized: String(num) };
      }
      return { ok: false, error: 'Use 100–900 or normal/bold/lighter/bolder' };
    }

    case 'opacity': {
      if (!UNITLESS_NUMBER_REGEX.test(trimmed)) {
        return { ok: false, error: 'Opacity must be between 0 and 1' };
      }
      const num = Number.parseFloat(trimmed);
      if (!Number.isFinite(num) || num < 0 || num > 1) {
        return { ok: false, error: 'Opacity must be between 0 and 1' };
      }
      return { ok: true, normalized: String(Math.round(num * 100) / 100) };
    }

    case 'box-shadow': {
      if (lower === 'none') return { ok: true, normalized: 'none' };
      if (/url\s*\(/i.test(trimmed)) {
        return { ok: false, error: 'External url() is not allowed in box-shadow' };
      }
      // Basic structural validation: at least two numeric/length offsets
      if (!/(?:-?\d+\.?\d*|\.\d+)(?:px|rem|em)|^0\b/.test(lower)) {
        return { ok: false, error: 'Enter a valid CSS box-shadow or "none"' };
      }
      return { ok: true, normalized: trimmed };
    }

    case 'grid-template': {
      if (lower === 'none' || lower === 'auto') return { ok: true, normalized: lower };
      if (/url\s*\(|expression\s*\(|javascript:/i.test(trimmed)) {
        return { ok: false, error: 'Unsafe CSS expression in grid-template-columns' };
      }
      if (!/^[a-z0-9\s.,()%/-]+$/i.test(trimmed) || trimmed.length > 160) {
        return { ok: false, error: 'Enter a valid grid track definition (e.g. repeat(3, 1fr))' };
      }
      return { ok: true, normalized: trimmed };
    }

    case 'integer': {
      const n = Number(trimmed);
      if (!Number.isInteger(n) || n < -999 || n > 999) {
        return { ok: false, error: 'Enter an integer between -999 and 999' };
      }
      return { ok: true, normalized: String(n) };
    }

    case 'enum': {
      if (spec.allowedValues?.includes(lower)) {
        return { ok: true, normalized: lower };
      }
      return {
        ok: false,
        error: `Allowed values: ${spec.allowedValues?.join(', ') ?? ''}`,
      };
    }
  }
}
