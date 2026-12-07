import type { DesignSystemSnapshot, TokenProvenance } from '@wis/shared-types';
import { triggerBlobDownload } from '../inspection-engine/index.js';
import { fnvHash } from './provenance.js';

function sanitizeCssIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '');
  return `--${cleaned || 'token'}`;
}

function sanitizeCssValue(raw: string): string {
  // Prevent comment breakouts or declaration injection inside CSS exports
  return raw
    .replace(/\/\*|\*\//g, '')
    .replace(/[{};]/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function sanitizeCssComment(raw: string): string {
  return raw
    .replace(/\*\//g, '* /')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export function buildCssVariablesExport(snapshot: DesignSystemSnapshot): string {
  const lines: string[] = [
    '/*',
    ` * Web Inspector Studio — Design System CSS Variables`,
    ` * Source: ${sanitizeCssComment(snapshot.pageUrl)}`,
    ` * Exported: ${new Date(snapshot.extractedAt).toISOString()}`,
    ` * Declared custom properties: ${snapshot.customProperties.length}`,
    ' */',
    '',
    ':root {',
  ];

  const emittedNames = new Set<string>();
  if (snapshot.customProperties.length > 0) {
    lines.push('  /* Confirmed Declared CSS Custom Properties */');
    for (const prop of snapshot.customProperties) {
      const name = sanitizeCssIdentifier(prop.name);
      if (emittedNames.has(name)) continue;
      emittedNames.add(name);
      const val = sanitizeCssValue(prop.value);
      if (!val) continue;
      lines.push(
        `  ${name}: ${val}; /* scope: ${sanitizeCssComment(prop.scope)} | provenance: ${prop.provenance.kind} */`,
      );
    }
  } else {
    lines.push('  /* No declared CSS custom properties found in accessible stylesheets. */');
  }

  lines.push('');
  lines.push(
    '  /* Observed / Inferred Color & Spacing Suggestions (computed/declared observations) */',
  );
  let colorIdx = 1;
  for (const c of snapshot.colors.tokens.slice(0, 16)) {
    const varName = sanitizeCssIdentifier(`wis-observed-${c.semanticRole}-${colorIdx}`);
    colorIdx += 1;
    if (!emittedNames.has(varName)) {
      emittedNames.add(varName);
      const val = sanitizeCssValue(c.alpha < 1 ? c.rgb : c.hex);
      lines.push(
        `  ${varName}: ${val}; /* uses: ${c.count} | role: ${c.semanticRole} (inferred) | src: ${c.extractionProvenance.kind} */`,
      );
    }
  }

  let spaceIdx = 1;
  for (const pad of snapshot.spacingLayout.padding.slice(0, 8)) {
    const varName = sanitizeCssIdentifier(`wis-observed-space-${spaceIdx}`);
    spaceIdx += 1;
    if (!emittedNames.has(varName)) {
      emittedNames.add(varName);
      lines.push(
        `  ${varName}: ${sanitizeCssValue(pad.value)}; /* padding uses: ${pad.count} | src: ${pad.provenance.kind} */`,
      );
    }
  }

  let radIdx = 1;
  for (const rad of snapshot.spacingLayout.borderRadii.slice(0, 6)) {
    const varName = sanitizeCssIdentifier(`wis-observed-radius-${radIdx}`);
    radIdx += 1;
    if (!emittedNames.has(varName)) {
      emittedNames.add(varName);
      lines.push(
        `  ${varName}: ${sanitizeCssValue(rad.value)}; /* radius uses: ${rad.count} | src: ${rad.provenance.kind} */`,
      );
    }
  }

  lines.push('}');
  lines.push('');
  return lines.join('\n');
}

interface DtcgProvenanceExtension {
  readonly kind: TokenProvenance['kind'];
  readonly confirmed: boolean;
  readonly detail: string;
  readonly sourceLabel?: string;
  readonly occurrences?: number;
  readonly sampleSelectors?: readonly string[];
  readonly semanticRole?: string;
  readonly inferredRoleConfirmed?: boolean;
}

interface DtcgTokenNode {
  readonly $value: unknown;
  readonly $type: string;
  readonly $description?: string;
  readonly $extensions: {
    readonly 'com.webinspectorstudio.provenance': DtcgProvenanceExtension;
  };
}

function makeUniqueTokenKey(base: string, used: Set<string>): string {
  const cleaned =
    base
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'token';
  if (!used.has(cleaned)) {
    used.add(cleaned);
    return cleaned;
  }
  let idx = 2;
  while (used.has(`${cleaned}-${idx}`)) idx += 1;
  const next = `${cleaned}-${idx}`;
  used.add(next);
  return next;
}

function toProvenanceExt(
  prov: TokenProvenance,
  extra?: Partial<DtcgProvenanceExtension>,
): DtcgTokenNode['$extensions'] {
  return {
    'com.webinspectorstudio.provenance': {
      kind: prov.kind,
      confirmed: prov.confirmed,
      detail: prov.detail,
      ...(prov.sourceLabel ? { sourceLabel: prov.sourceLabel } : {}),
      ...extra,
    },
  };
}

export function buildW3cDtcgJsonExport(snapshot: DesignSystemSnapshot): string {
  const colorTokens: Record<string, DtcgTokenNode> = {};
  const usedColorKeys = new Set<string>();
  for (const c of snapshot.colors.tokens) {
    const preferredName =
      c.cssVarNames[0]?.replace(/^--+/, '') ?? `${c.semanticRole}-${c.hex.slice(1)}`;
    const key = makeUniqueTokenKey(preferredName, usedColorKeys);
    colorTokens[key] = {
      $value: c.alpha < 1 ? c.rgb : c.hex,
      $type: 'color',
      $description: `Observed ${c.roles.join('/')} color (${c.count} uses)`,
      $extensions: toProvenanceExt(c.extractionProvenance, {
        occurrences: c.count,
        sampleSelectors: c.sampleSelectors,
        semanticRole: c.semanticRole,
        inferredRoleConfirmed: c.semanticProvenance.confirmed,
      }),
    };
  }

  const typographyTokens: Record<string, DtcgTokenNode> = {};
  const usedTypeKeys = new Set<string>();
  for (const t of snapshot.typography.hierarchy) {
    const key = makeUniqueTokenKey(`${t.role}-${t.fontSize}-${t.fontWeight}`, usedTypeKeys);
    typographyTokens[key] = {
      $value: {
        fontFamily: t.fontFamily,
        fontSize: t.fontSize,
        fontWeight: Number.parseInt(t.fontWeight, 10) || t.fontWeight,
        lineHeight: t.lineHeight,
        letterSpacing: t.letterSpacing,
      },
      $type: 'typography',
      $description: `Text hierarchy ${t.role} (${t.count} uses)`,
      $extensions: toProvenanceExt(t.provenance, {
        occurrences: t.count,
        sampleSelectors: t.sampleSelectors,
        inferredRoleConfirmed: t.roleProvenance.confirmed,
      }),
    };
  }

  const dimensionTokens: Record<string, Record<string, DtcgTokenNode>> = {
    spacingPadding: {},
    spacingMargin: {},
    spacingGap: {},
    borderRadius: {},
    containerWidth: {},
    breakpoint: {},
  };

  const addDimensionGroup = (
    target: Record<string, DtcgTokenNode>,
    items: typeof snapshot.spacingLayout.padding,
    prefix: string,
  ) => {
    const used = new Set<string>();
    for (const item of items) {
      const key = makeUniqueTokenKey(`${prefix}-${item.value}`, used);
      target[key] = {
        $value: item.value,
        $type: 'dimension',
        $description: `Observed ${prefix} (${item.count} uses)`,
        $extensions: toProvenanceExt(item.provenance, {
          occurrences: item.count,
          sampleSelectors: item.sampleSelectors,
        }),
      };
    }
  };

  addDimensionGroup(dimensionTokens['spacingPadding']!, snapshot.spacingLayout.padding, 'pad');
  addDimensionGroup(dimensionTokens['spacingMargin']!, snapshot.spacingLayout.margin, 'margin');
  addDimensionGroup(dimensionTokens['spacingGap']!, snapshot.spacingLayout.gaps, 'gap');
  addDimensionGroup(dimensionTokens['borderRadius']!, snapshot.spacingLayout.borderRadii, 'radius');
  addDimensionGroup(
    dimensionTokens['containerWidth']!,
    snapshot.spacingLayout.containerWidths,
    'container',
  );

  const usedBpKeys = new Set<string>();
  for (const bp of snapshot.breakpoints) {
    const key = makeUniqueTokenKey(`bp-${bp.condition}`, usedBpKeys);
    dimensionTokens['breakpoint']![key] = {
      $value: bp.condition,
      $type: 'dimension',
      $description: `@media breakpoint (${bp.ruleCount} nested rules)`,
      $extensions: toProvenanceExt(bp.provenance),
    };
  }

  const shadowTokens: Record<string, DtcgTokenNode> = {};
  const usedShadowKeys = new Set<string>();
  for (const sh of snapshot.spacingLayout.shadows) {
    const key = makeUniqueTokenKey(`shadow-${fnvHash(sh.value).slice(0, 6)}`, usedShadowKeys);
    shadowTokens[key] = {
      $value: sh.value,
      $type: 'shadow',
      $description: `Observed box-shadow (${sh.count} uses)`,
      $extensions: toProvenanceExt(sh.provenance, {
        occurrences: sh.count,
        sampleSelectors: sh.sampleSelectors,
      }),
    };
  }

  const borderTokens: Record<string, DtcgTokenNode> = {};
  const usedBorderKeys = new Set<string>();
  for (const b of snapshot.spacingLayout.borders) {
    const key = makeUniqueTokenKey(`border-${fnvHash(b.value).slice(0, 6)}`, usedBorderKeys);
    borderTokens[key] = {
      $value: b.value,
      $type: 'border',
      $description: `Observed border (${b.count} uses)`,
      $extensions: toProvenanceExt(b.provenance, {
        occurrences: b.count,
        sampleSelectors: b.sampleSelectors,
      }),
    };
  }

  const doc = {
    $schema: 'https://tr.designtokens.org/format/',
    schemaVersion: '1.0.0',
    generator: 'Web Inspector Studio',
    source: {
      url: snapshot.pageUrl,
      title: snapshot.pageTitle,
      domain: snapshot.pageDomain,
      extractedAt: new Date(snapshot.extractedAt).toISOString(),
      viewport: snapshot.viewport,
      scannedNodes: snapshot.scannedNodes,
    },
    summary: {
      assessmentNote: snapshot.assessmentNote,
      hasFormalSpacingScale: snapshot.spacingLayout.hasFormalSpacingScale,
      spacingBaseUnitPx: snapshot.spacingLayout.spacingBaseUnitPx,
      scaleAssessmentNote: snapshot.spacingLayout.scaleAssessmentNote,
      totalStylesheets: snapshot.totalStylesheets,
      inaccessibleStylesheets: snapshot.inaccessibleStylesheets,
    },
    limitations: snapshot.limitations,
    color: colorTokens,
    typography: typographyTokens,
    dimension: dimensionTokens,
    shadow: shadowTokens,
    border: borderTokens,
    customProperties: snapshot.customProperties,
    components: snapshot.components,
  };

  return JSON.stringify(doc, null, 2);
}

export function downloadDesignMarkdownFile(
  doc: Document,
  snapshot: DesignSystemSnapshot,
  markdown: string,
): boolean {
  const name = `${snapshot.pageDomain.replace(/[^a-z0-9.-]/gi, '_')}-design-system.md`;
  return triggerBlobDownload(
    doc,
    name,
    new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
  );
}

export function downloadDesignCssVariablesFile(
  doc: Document,
  snapshot: DesignSystemSnapshot,
): boolean {
  const css = buildCssVariablesExport(snapshot);
  const name = `${snapshot.pageDomain.replace(/[^a-z0-9.-]/gi, '_')}-tokens.css`;
  return triggerBlobDownload(doc, name, new Blob([css], { type: 'text/css;charset=utf-8' }));
}

export function downloadDesignTokensJsonFile(
  doc: Document,
  snapshot: DesignSystemSnapshot,
): boolean {
  const json = buildW3cDtcgJsonExport(snapshot);
  const name = `${snapshot.pageDomain.replace(/[^a-z0-9.-]/gi, '_')}-tokens.json`;
  return triggerBlobDownload(
    doc,
    name,
    new Blob([json], { type: 'application/json;charset=utf-8' }),
  );
}
