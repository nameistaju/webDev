import type { DesignSystemSnapshot } from '@wis/shared-types';

export interface PageSemanticAnchor {
  readonly term: string;
  readonly reason: string;
}

export function detectPageSemanticAnchors(
  snapshot: DesignSystemSnapshot,
): readonly PageSemanticAnchor[] {
  const anchors: PageSemanticAnchor[] = [];

  if (snapshot.customProperties.length >= 6) {
    anchors.push({
      term: 'Semantic Design Tokens (CSS Custom Properties)',
      reason: `${snapshot.customProperties.length} custom properties declared on :root`,
    });
  }

  const surfaces = snapshot.colors.bySemanticRole.surfaceBackground;
  if (surfaces.length >= 2) {
    anchors.push({
      term: 'Stepped Surface Elevation Hierarchy',
      reason: `${surfaces.length} distinct background/surface layers observed`,
    });
  }

  if (snapshot.spacingLayout.gridPatterns.length > 0) {
    anchors.push({
      term: 'Modular CSS Grid / Bento Layout',
      reason: `${snapshot.spacingLayout.gridPatterns.length} grid pattern(s) measured`,
    });
  }

  if (snapshot.spacingLayout.shadows.length > 0) {
    const hasInset = snapshot.spacingLayout.shadows.some((s) => s.value.includes('inset'));
    anchors.push({
      term: hasInset ? 'Inner Rim Highlight + Layered Elevation' : 'Layered Elevation Shadows',
      reason: `${snapshot.spacingLayout.shadows.length} shadow token(s) measured`,
    });
  }

  if (snapshot.spacingLayout.borderRadii.some((r) => (r.normalizedPx ?? 0) >= 999)) {
    anchors.push({
      term: 'Pill / Capsule Controls',
      reason: 'Full-radius (999px) buttons or badges detected',
    });
  }

  if (snapshot.typography.hierarchy.length >= 3) {
    anchors.push({
      term: 'Structured Type Scale & Visual Hierarchy',
      reason: `${snapshot.typography.hierarchy.length} distinct typographic roles observed`,
    });
  }

  if (snapshot.spacingLayout.hasFormalSpacingScale && snapshot.spacingLayout.spacingBaseUnitPx) {
    anchors.push({
      term: `${snapshot.spacingLayout.spacingBaseUnitPx}pt Spacing Grid`,
      reason: 'Measured padding/gap tokens align to a consistent base unit',
    });
  }

  if (snapshot.breakpoints.length >= 2) {
    anchors.push({
      term: 'Responsive Breakpoint Adaptation',
      reason: `${snapshot.breakpoints.length} stylesheet media-query breakpoints detected`,
    });
  }

  return anchors;
}
