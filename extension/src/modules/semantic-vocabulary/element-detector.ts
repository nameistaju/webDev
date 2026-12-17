import type { ElementInspection } from '@wis/shared-types';
import { SEMANTIC_VOCABULARY_CATALOG, type SemanticVocabularyEntry } from './vocabulary-catalog.js';

export interface DetectedElementTerm {
  readonly entry: SemanticVocabularyEntry;
  readonly evidence: string;
  readonly severity?: 'info' | 'hint';
  readonly prompt: string;
}

const BY_ID = new Map<string, SemanticVocabularyEntry>(
  SEMANTIC_VOCABULARY_CATALOG.map((e) => [e.id, e]),
);

const INTERACTIVE_TAGS = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary']);

function buildTerm(
  id: string,
  evidence: string,
  targetLabel: string,
  customPrompt?: string,
  severity: 'info' | 'hint' = 'info',
): DetectedElementTerm | null {
  const entry = BY_ID.get(id);
  if (!entry) return null;
  return {
    entry,
    evidence,
    severity,
    prompt: customPrompt ?? entry.promptTemplate.replaceAll('{{target}}', targetLabel),
  };
}

function readOpeningTagRole(outerHTML: string): string | null {
  const openTag = outerHTML.slice(0, outerHTML.indexOf('>') + 1);
  const match = /\brole\s*=\s*["']([^"']+)["']/i.exec(openTag);
  return match?.[1]?.toLowerCase() ?? null;
}

export function detectElementVocabulary(
  inspection: ElementInspection,
): readonly DetectedElementTerm[] {
  const results: DetectedElementTerm[] = [];
  const target = inspection.selector || `<${inspection.tagName}>`;
  const { layout, visual, box, flexGrid, motion, allComputed } = inspection.css;

  const prop = (name: string): string =>
    allComputed[name] ??
    visual[name] ??
    layout[name] ??
    box[name] ??
    flexGrid[name] ??
    motion[name] ??
    '';

  const w = Math.round(inspection.rect.width);
  const h = Math.round(inspection.rect.height);

  // 1. Small Hit Area / Touch Target on interactive controls (< 44x44px)
  const role = readOpeningTagRole(inspection.outerHTML);
  const isInteractive =
    INTERACTIVE_TAGS.has(inspection.tagName.toLowerCase()) ||
    role === 'button' ||
    role === 'link' ||
    role === 'slider' ||
    role === 'switch' ||
    role === 'checkbox' ||
    prop('cursor') === 'pointer';
  if (isInteractive && w > 0 && h > 0 && (w < 44 || h < 44)) {
    const item = buildTerm(
      'hit-area',
      `Observed interactive size ${w}×${h}px (< 44×44px target)`,
      target,
      `Increase the invisible hit area (touch target) of \`${target}\` to at least 44×44px while keeping its visual size at ${w}×${h}px.`,
      'hint',
    );
    if (item) results.push(item);
  }

  // 2. Glassmorphism / Backdrop Blur
  const backdrop = prop('backdrop-filter') || prop('-webkit-backdrop-filter');
  if (backdrop && backdrop !== 'none' && backdrop.includes('blur')) {
    const item = buildTerm(
      'glassmorphism',
      `backdrop-filter: ${backdrop}`,
      target,
      `Recreate the glassmorphism surface on \`${target}\` with \`backdrop-filter: ${backdrop}\` and translucent background \`${prop('background-color') || 'rgba(255,255,255,0.08)'}\`.`,
    );
    if (item) results.push(item);
  }

  // 3. Inner Rim Highlight / Layered Elevation
  const shadow = prop('box-shadow');
  if (shadow && shadow !== 'none') {
    if (shadow.includes('inset')) {
      const item = buildTerm(
        'inner-rim-highlight',
        'Observed inset box-shadow highlight',
        target,
        `Preserve the inner rim highlight on \`${target}\` using \`box-shadow: ${shadow}\`.`,
      );
      if (item) results.push(item);
    }
    if (shadow.includes('),')) {
      const item = buildTerm(
        'layered-elevation',
        'Multi-layer box-shadow detected',
        target,
        `Apply layered elevation on \`${target}\` matching \`box-shadow: ${shadow}\`.`,
      );
      if (item) results.push(item);
    }
  }

  // 4. Pill / Capsule radius
  const radius = prop('border-radius');
  const radiusPx = Number.parseFloat(radius);
  if (Number.isFinite(radiusPx) && radiusPx >= 999) {
    const item = buildTerm('pill-badge', `border-radius: ${radius}`, target);
    if (item) results.push(item);
  }

  // 5. Sticky Positioning
  const position = prop('position');
  if (position === 'sticky') {
    const item = buildTerm(
      'sticky-positioning',
      `position: sticky (top: ${prop('top') || 'auto'})`,
      target,
    );
    if (item) results.push(item);
  }

  // 6. Intrinsic / Bento Grid
  const display = prop('display');
  if (display === 'grid' || display === 'inline-grid') {
    const cols = prop('grid-template-columns');
    const gap = prop('gap');
    const id = cols.includes('repeat') || cols.includes('minmax') ? 'intrinsic-grid' : 'bento-grid';
    const item = buildTerm(
      id,
      `display: ${display}${gap && gap !== 'normal' ? ` · gap ${gap}` : ''}`,
      target,
    );
    if (item) results.push(item);
  }

  // 7. Line Clamp / Text Truncation
  if (
    prop('text-overflow') === 'ellipsis' ||
    (prop('overflow') === 'hidden' && prop('white-space') === 'nowrap')
  ) {
    const item = buildTerm(
      'line-clamp-truncation',
      'overflow: hidden + text-overflow: ellipsis',
      target,
    );
    if (item) results.push(item);
  }

  // 8. Optical Tracking (Display Headings)
  const fontSize = prop('font-size');
  const fontSizePx = Number.parseFloat(fontSize);
  const letterSpacing = prop('letter-spacing');
  if (
    Number.isFinite(fontSizePx) &&
    fontSizePx >= 28 &&
    letterSpacing &&
    letterSpacing !== 'normal' &&
    letterSpacing !== '0px'
  ) {
    const item = buildTerm(
      'optical-tracking',
      `font-size: ${fontSize} · letter-spacing: ${letterSpacing}`,
      target,
    );
    if (item) results.push(item);
  }

  // 9. Micro-interaction (transition present)
  const transition = prop('transition-duration') || prop('transition');
  if (
    transition &&
    transition !== '0s' &&
    transition !== 'none' &&
    transition !== 'all 0s ease 0s'
  ) {
    const item = buildTerm(
      'micro-interaction',
      `transition: ${prop('transition-property') || 'active'} (${transition})`,
      target,
    );
    if (item) results.push(item);
  }

  // 10. Gradient text
  const bgClip = prop('background-clip') || prop('-webkit-background-clip');
  if (bgClip === 'text') {
    const item = buildTerm('gradient-text', 'background-clip: text', target);
    if (item) results.push(item);
  }

  // 11. Z-Index Layering
  const zIdx = Number.parseInt(prop('z-index'), 10);
  if (Number.isFinite(zIdx) && zIdx !== 0) {
    const item = buildTerm('z-index-layering', `z-index: ${zIdx} (${position})`, target);
    if (item) results.push(item);
  }

  return results.slice(0, 6);
}
