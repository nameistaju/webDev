import type {
  DesignSystemColorToken,
  DesignSystemComponentPattern,
  DesignSystemSnapshot,
  TokenProvenance,
} from '@wis/shared-types';
import { extractMotionSystem, type MotionSystemSummary } from '../animation-engine/index.js';

function escMd(value: string): string {
  return value
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim();
}

function escYaml(value: string): string {
  return value
    .replace(/\r?\n+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, "'")
    .trim();
}

function formatProvenanceBadge(prov: TokenProvenance): string {
  return prov.confirmed ? `confirmed:${prov.kind}` : `inferred:${prov.kind}`;
}

interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function parseHexRgb(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length < 6) return null;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return { r, g, b };
}

function relativeLuminance(rgb: RgbColor): number {
  return (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
}

function rgbToHsl(rgb: RgbColor): { h: number; s: number; l: number } {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function describeReadableColorName(token: DesignSystemColorToken): string {
  const rgb = parseHexRgb(token.hex);
  if (!rgb) return token.hex.toUpperCase();
  const { h, s, l } = rgbToHsl(rgb);

  let base: string;
  if (s < 0.12) {
    if (l <= 0.06) base = 'Near Black';
    else if (l <= 0.14) base = 'Charcoal';
    else if (l <= 0.24) base = 'Graphite';
    else if (l <= 0.45) base = 'Slate Gray';
    else if (l <= 0.68) base = 'Muted Gray';
    else if (l <= 0.88) base = 'Cool Silver';
    else if (l <= 0.97) base = 'Snow';
    else base = 'White';
  } else {
    const tone = l < 0.3 ? 'Deep ' : l > 0.75 ? 'Soft ' : '';
    let hueName: string;
    if (h < 15 || h >= 335) hueName = 'Crimson';
    else if (h < 42) hueName = 'Orange';
    else if (h < 68) hueName = 'Amber';
    else if (h < 155) hueName = 'Emerald';
    else if (h < 195) hueName = 'Cyan';
    else if (h < 245) hueName = 'Blue';
    else if (h < 285) hueName = 'Violet';
    else hueName = 'Magenta';
    base = `${tone}${hueName}`;
  }

  if (token.alpha < 0.99) {
    return `${base} ${Math.round(token.alpha * 100)}%`;
  }
  return base;
}

interface SemanticPaletteMap {
  readonly isDarkTheme: boolean;
  readonly entries: ReadonlyArray<{
    readonly key: string;
    readonly roleDesc: string;
    readonly token: DesignSystemColorToken;
  }>;
  readonly byKey: Readonly<Record<string, DesignSystemColorToken>>;
}

function buildSemanticPaletteMap(snapshot: DesignSystemSnapshot): SemanticPaletteMap {
  const opaqueSurfaces = snapshot.colors.bySemanticRole.surfaceBackground
    .filter((c) => c.alpha >= 0.85)
    .map((c) => ({
      token: c,
      lum: parseHexRgb(c.hex) ? relativeLuminance(parseHexRgb(c.hex)!) : 0.5,
    }));
  const topSurface = opaqueSurfaces[0] ?? {
    token: snapshot.colors.tokens[0],
    lum: snapshot.colors.tokens[0]
      ? relativeLuminance(parseHexRgb(snapshot.colors.tokens[0].hex) ?? { r: 24, g: 24, b: 27 })
      : 0.1,
  };
  const isDarkTheme = topSurface.lum < 0.4;

  // Order surfaces from canvas outward (darkest->lighter on dark themes, lightest->darker on light themes)
  const orderedSurfaces = [...opaqueSurfaces]
    .sort((a, b) => (isDarkTheme ? a.lum - b.lum : b.lum - a.lum))
    .map((x) => x.token);

  // Order text from highest contrast to most subtle
  const orderedTexts = snapshot.colors.bySemanticRole.textMuted
    .filter((c) => c.alpha >= 0.5)
    .map((c) => ({
      token: c,
      lum: parseHexRgb(c.hex) ? relativeLuminance(parseHexRgb(c.hex)!) : 0.5,
    }))
    .sort((a, b) => (isDarkTheme ? b.lum - a.lum : a.lum - b.lum))
    .map((x) => x.token);

  const translucentOverlay = snapshot.colors.tokens.find((c) => c.alpha > 0.02 && c.alpha < 0.65);
  const borderTokens = snapshot.colors.bySemanticRole.borderStroke;
  const primaryAccent =
    snapshot.colors.bySemanticRole.primary[0] ?? snapshot.colors.bySemanticRole.accent[0];
  const secondaryAccent =
    snapshot.colors.bySemanticRole.accent.find((c) => c.hex !== primaryAccent?.hex) ??
    snapshot.colors.bySemanticRole.secondary[0];

  const entries: { key: string; roleDesc: string; token: DesignSystemColorToken }[] = [];
  const byKey: Record<string, DesignSystemColorToken> = {};
  const add = (key: string, roleDesc: string, token: DesignSystemColorToken | undefined) => {
    if (!token || byKey[key]) return;
    byKey[key] = token;
    entries.push({ key, roleDesc, token });
  };

  add('background', 'Primary page canvas', orderedSurfaces[0]);
  add('surface-container-low', 'Raised surface one step from canvas', orderedSurfaces[1]);
  add('surface-container', 'Card and panel surface', orderedSurfaces[2]);
  add('surface-container-high', 'Elevated control / hover fill', orderedSurfaces[3]);
  add('on-surface', 'Primary text and headings', orderedTexts[0]);
  add('on-surface-variant', 'Secondary text', orderedTexts[1]);
  add('on-surface-muted', 'Muted metadata and captions', orderedTexts[2]);
  add('on-surface-subtle', 'Subtle labels and placeholders', orderedTexts[3]);
  add('overlay', 'Translucent overlay / glass tint', translucentOverlay);
  add('outline', 'Primary hairline border / divider', borderTokens[0]);
  add('outline-variant', 'Secondary border / divider', borderTokens[1]);
  add('primary', 'Primary brand / CTA accent', primaryAccent);
  add('secondary', 'Secondary accent', secondaryAccent);

  return { isDarkTheme, entries, byKey };
}

function classifyButtonVariants(components: readonly DesignSystemComponentPattern[]): {
  readonly primary?: { readonly label: string; readonly styles: Readonly<Record<string, string>> };
  readonly ghost?: { readonly label: string; readonly styles: Readonly<Record<string, string>> };
} {
  const btnPatterns = components.filter((c) => c.kind === 'button');
  let primary: { label: string; styles: Readonly<Record<string, string>> } | undefined;
  let ghost: { label: string; styles: Readonly<Record<string, string>> } | undefined;

  for (const pat of btnPatterns) {
    const bg = (pat.styleSummary.background ?? pat.styleSummary['background-color'] ?? '')
      .trim()
      .toLowerCase();
    const isTransparent =
      !bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)' || bg === '#00000000';
    const sampleLabel =
      pat.examples
        .find((e) => e.textPreview.trim())
        ?.textPreview.trim()
        .slice(0, 32) ?? '';
    if (!isTransparent && !primary) {
      primary = { label: sampleLabel, styles: pat.styleSummary };
    } else if (isTransparent && !ghost) {
      ghost = { label: sampleLabel, styles: pat.styleSummary };
    }
  }

  return {
    ...(primary ? { primary } : {}),
    ...(ghost ? { ghost } : {}),
  };
}

function buildStitchYamlFrontmatter(
  snapshot: DesignSystemSnapshot,
  palette: SemanticPaletteMap,
  motion: MotionSystemSummary | null,
): readonly string[] {
  const primaryFont = snapshot.typography.families[0]?.family ?? 'system-ui';
  const dominantRadius = snapshot.spacingLayout.borderRadii[0];
  const controlShape =
    (dominantRadius?.normalizedPx ?? 0) >= 999
      ? 'pill-shaped controls'
      : dominantRadius
        ? `${dominantRadius.value} rounded controls`
        : 'clean structural surfaces';
  const desc = `${palette.isDarkTheme ? 'Dark' : 'Light'} interface measured from ${snapshot.pageDomain || snapshot.pageUrl}: ${primaryFont} typography, tonal surfaces, and ${controlShape}.`;

  const yaml: string[] = [
    '---',
    'version: alpha',
    `name: "${escYaml(snapshot.pageTitle || snapshot.pageDomain)}"`,
    `domain: "${escYaml(snapshot.pageDomain || snapshot.pageUrl)}"`,
    `theme: "${palette.isDarkTheme ? 'dark' : 'light'}"`,
    `description: "${escYaml(desc)}"`,
  ];

  if (palette.entries.length > 0) {
    yaml.push('colors:');
    for (const item of palette.entries) {
      yaml.push(`  ${item.key}: "${item.token.hex.toUpperCase()}"`);
    }
  }

  if (snapshot.typography.hierarchy.length > 0) {
    yaml.push('typography:');
    const roleMap: Record<string, string> = {
      h1: 'headline-display',
      h2: 'headline-lg',
      h3: 'headline-md',
      body: 'body-md',
      caption: 'body-sm',
      control: 'label-md',
      code: 'code',
    };
    const emitted = new Set<string>();
    for (const style of snapshot.typography.hierarchy) {
      const tokenName = roleMap[style.role];
      if (!tokenName || emitted.has(tokenName)) continue;
      emitted.add(tokenName);
      yaml.push(`  ${tokenName}:`);
      yaml.push(`    fontFamily: "${escYaml(style.fontFamily)}"`);
      yaml.push(`    fontSize: "${escYaml(style.fontSize)}"`);
      yaml.push(`    fontWeight: ${escYaml(style.fontWeight)}`);
      if (style.lineHeight && style.lineHeight !== 'normal') {
        yaml.push(`    lineHeight: "${escYaml(style.lineHeight)}"`);
      }
      if (
        style.letterSpacing &&
        style.letterSpacing !== 'normal' &&
        style.letterSpacing !== '0px'
      ) {
        yaml.push(`    letterSpacing: "${escYaml(style.letterSpacing)}"`);
      }
    }
  }

  // Named radii scale
  const sortedRadii = snapshot.spacingLayout.borderRadii
    .filter((r) => r.normalizedPx !== null && r.normalizedPx > 0)
    .sort((a, b) => (a.normalizedPx ?? 0) - (b.normalizedPx ?? 0));
  if (sortedRadii.length > 0) {
    yaml.push('rounded:');
    const radiusKeys = ['sm', 'md', 'lg', 'xl'] as const;
    const nonPill = sortedRadii.filter((r) => (r.normalizedPx ?? 0) < 999).slice(0, 4);
    nonPill.forEach((r, idx) => {
      yaml.push(`  ${radiusKeys[idx] ?? `r${idx}`}: "${r.value}"`);
    });
    if (sortedRadii.some((r) => (r.normalizedPx ?? 0) >= 999)) {
      yaml.push('  full: "9999px"');
    }
  }

  // Named spacing scale
  const uniqueSpaces = Array.from(
    new Map(
      [...snapshot.spacingLayout.padding, ...snapshot.spacingLayout.gaps]
        .filter((s) => s.normalizedPx !== null && s.normalizedPx > 0 && s.normalizedPx <= 96)
        .map((s) => [s.normalizedPx!, s.value] as const),
    ).entries(),
  )
    .sort((a, b) => a[0] - b[0])
    .slice(0, 5);
  if (uniqueSpaces.length > 0) {
    yaml.push('spacing:');
    const spaceKeys = ['xs', 'sm', 'md', 'lg', 'xl'] as const;
    uniqueSpaces.forEach(([, val], idx) => {
      yaml.push(`  ${spaceKeys[idx] ?? `s${idx}`}: "${val}"`);
    });
    const topGap = snapshot.spacingLayout.gaps[0];
    if (topGap) yaml.push(`  gutter: "${topGap.value}"`);
  }

  // Component tokens referencing colors/rounded
  const btnVariants = classifyButtonVariants(snapshot.components);
  const cardComp = snapshot.components.find((c) => c.kind === 'card');
  if (btnVariants.primary || btnVariants.ghost || cardComp) {
    yaml.push('components:');
    if (btnVariants.primary) {
      const pBg =
        btnVariants.primary.styles.background ??
        btnVariants.primary.styles['background-color'] ??
        '';
      const pRadius =
        btnVariants.primary.styles.radius ?? btnVariants.primary.styles['border-radius'] ?? '';
      yaml.push('  button-primary:');
      yaml.push(
        `    backgroundColor: "${palette.byKey.primary ? '{colors.primary}' : escYaml(pBg)}"`,
      );
      if (btnVariants.primary.styles.color) {
        yaml.push(`    textColor: "${escYaml(btnVariants.primary.styles.color)}"`);
      }
      if (pRadius) {
        const rPx = Number.parseFloat(pRadius);
        yaml.push(
          `    rounded: "${Number.isFinite(rPx) && rPx >= 999 ? '{rounded.full}' : escYaml(pRadius)}"`,
        );
      }
      if (btnVariants.primary.styles.padding) {
        yaml.push(`    padding: "${escYaml(btnVariants.primary.styles.padding)}"`);
      }
    }
    if (btnVariants.ghost) {
      yaml.push('  button-ghost:');
      yaml.push('    backgroundColor: "transparent"');
      if (btnVariants.ghost.styles.color) {
        yaml.push(`    textColor: "${escYaml(btnVariants.ghost.styles.color)}"`);
      }
      if (btnVariants.ghost.styles.padding) {
        yaml.push(`    padding: "${escYaml(btnVariants.ghost.styles.padding)}"`);
      }
    }
    if (cardComp) {
      const cBg = cardComp.styleSummary.background ?? cardComp.styleSummary['background-color'];
      const cRadius = cardComp.styleSummary.radius ?? cardComp.styleSummary['border-radius'];
      yaml.push('  card:');
      if (cBg) {
        yaml.push(`    backgroundColor: "${escYaml(cBg)}"`);
      }
      if (cRadius) {
        yaml.push(`    rounded: "${escYaml(cRadius)}"`);
      }
      if (cardComp.styleSummary.padding) {
        yaml.push(`    padding: "${escYaml(cardComp.styleSummary.padding)}"`);
      }
    }
  }

  if (motion && (motion.durations.length > 0 || motion.easings.length > 0)) {
    yaml.push('motion:');
    if (motion.durations.length > 0) {
      yaml.push(
        `  durations: [${motion.durations
          .slice(0, 5)
          .map((d) => `"${escYaml(d)}"`)
          .join(', ')}]`,
      );
    }
    if (motion.easings.length > 0) {
      yaml.push(`  easing: "${escYaml(motion.easings[0]!.raw)}"`);
    }
    yaml.push(`  reducedMotionSupport: ${motion.hasReducedMotionSupport}`);
  }

  yaml.push('---', '');
  return yaml;
}

export function generateDesignMarkdown(snapshot: DesignSystemSnapshot, doc?: Document): string {
  const palette = buildSemanticPaletteMap(snapshot);
  const motion = doc ? extractMotionSystem(doc) : null;
  const lines: string[] = [...buildStitchYamlFrontmatter(snapshot, palette, motion)];

  lines.push(`# Design System Documentation — ${escMd(snapshot.pageTitle)}`);
  lines.push('');
  lines.push(
    '> Generated locally by Web Inspector Studio (Stitch-compatible YAML frontmatter + provenance-labeled tokens). Explicit CSS custom properties, declared rules, and computed styles are separated from heuristic inferences.',
  );
  lines.push('');

  // 1. Project Overview (Executive Narrative + Scan Metadata)
  lines.push('## 1. Project Overview');
  lines.push('');
  const bgToken = palette.byKey.background;
  const fgToken = palette.byKey['on-surface'];
  const accentToken = palette.byKey.primary;
  const primaryFont = snapshot.typography.families[0]?.family ?? 'system sans-serif';
  const secondaryFont = snapshot.typography.families[1]?.family;
  const bodyType = snapshot.typography.hierarchy.find((h) => h.role === 'body');
  const topRadius = snapshot.spacingLayout.borderRadii[0];
  const depthStyle =
    snapshot.spacingLayout.shadows.length > 0
      ? snapshot.spacingLayout.shadows.some((s) => s.value.includes('inset'))
        ? 'layered shadows and hairline inset rim highlights'
        : 'soft elevation shadows'
      : 'flat tonal surfaces and hairline borders';

  lines.push(
    `The interface is **${palette.isDarkTheme ? 'dark' : 'light'}**${
      bgToken
        ? `, built on **${describeReadableColorName(bgToken)} (\`${bgToken.hex.toUpperCase()}\`)**`
        : ''
    }${
      fgToken
        ? ` with **${describeReadableColorName(fgToken)} (\`${fgToken.hex.toUpperCase()}\`)** primary text`
        : ''
    }${
      accentToken
        ? ` and **${describeReadableColorName(accentToken)} (\`${accentToken.hex.toUpperCase()}\`)** accents`
        : ''
    }. Type is set in **${escMd(primaryFont)}**${secondaryFont ? ` paired with **${escMd(secondaryFont)}**` : ''}${bodyType ? ` (body at ${bodyType.fontSize})` : ''}. Depth comes from ${depthStyle}${topRadius ? `, with dominant \`${topRadius.value}\` corner radii` : ''}.`,
  );
  lines.push('');
  lines.push(`- **Source URL:** ${snapshot.pageUrl}`);
  lines.push(`- **Domain:** ${snapshot.pageDomain}`);
  lines.push(`- **Extracted At:** ${new Date(snapshot.extractedAt).toISOString()}`);
  lines.push(`- **Viewport:** ${snapshot.viewport.width} × ${snapshot.viewport.height} px`);
  lines.push(`- **Elements Scanned:** ${snapshot.scannedNodes}`);
  lines.push(
    `- **Stylesheets:** ${snapshot.totalStylesheets} total (${snapshot.inaccessibleStylesheets.length} missing or restricted by CORS)`,
  );
  lines.push(`- **Assessment:** ${snapshot.assessmentNote}`);
  lines.push('');

  // 2. Extracted Color Palette (Tonal Role Narrative + Full Provenance Table)
  lines.push('## 2. Extracted Color Palette');
  lines.push('');
  if (snapshot.colors.tokens.length === 0 && snapshot.colors.gradients.length === 0) {
    lines.push('_No non-transparent colors extracted from accessible elements._');
  } else {
    if (palette.entries.length > 0) {
      lines.push(`### Semantic Tonal Roles (${palette.entries.length} mapped)`);
      for (const item of palette.entries) {
        const varNote =
          item.token.cssVarNames.length > 0 ? `, CSS \`${escMd(item.token.cssVarNames[0]!)}\`` : '';
        lines.push(
          `- **${describeReadableColorName(item.token)} (\`${item.token.hex.toUpperCase()}\`):** ${item.roleDesc}, seen ${item.token.count} ${item.token.count === 1 ? 'time' : 'times'}. Token \`${item.key}\`${varNote}.`,
        );
      }
      lines.push('');
    }

    lines.push(
      '| HEX / Alpha | RGB | HSL | Inferred Role | Uses | CSS Variables | Extraction Provenance |',
    );
    lines.push('| :--- | :--- | :--- | :--- | :---: | :--- | :--- |');
    for (const c of snapshot.colors.tokens.slice(0, 40)) {
      const vars =
        c.cssVarNames.length > 0 ? c.cssVarNames.map((v) => `\`${escMd(v)}\``).join(', ') : '—';
      const alphaNote = c.alpha < 1 ? ` (alpha ${c.alpha})` : '';
      lines.push(
        `| \`${escMd(c.hex)}\`${alphaNote} | \`${escMd(c.rgb)}\` | \`${escMd(c.hsl)}\` | ${c.semanticRole} *(inferred)* | ${c.count} | ${vars} | ${formatProvenanceBadge(c.extractionProvenance)} |`,
      );
    }
    lines.push('');

    if (snapshot.colors.clusters.length > 0) {
      lines.push('### Similar Color Groups (Non-Destructive Grouping)');
      for (const cluster of snapshot.colors.clusters.slice(0, 12)) {
        lines.push(
          `- **${cluster.label}** (${cluster.colors.length} value(s), ${cluster.totalCount} uses): ${cluster.colors
            .slice(0, 8)
            .map((c) => `\`${c.hex}\``)
            .join(', ')}`,
        );
      }
      lines.push('');
    }

    if (snapshot.colors.gradients.length > 0) {
      lines.push('### Gradients');
      for (const g of snapshot.colors.gradients.slice(0, 15)) {
        lines.push(
          `- \`${escMd(g.value)}\` — ×${g.count} (${formatProvenanceBadge(g.provenance)})`,
        );
      }
      lines.push('');
    }
  }

  // 3. Typography System
  lines.push('## 3. Typography System');
  lines.push('');
  if (snapshot.typography.families.length === 0) {
    lines.push('_No typography families observed on readable text nodes._');
  } else {
    lines.push('### Font Families (Declared vs. Computed)');
    lines.push('| Family | Declared `@font-face` | Computed Usage | Runtime Status | Weights |');
    lines.push('| :--- | :---: | :---: | :--- | :--- |');
    for (const f of snapshot.typography.families) {
      lines.push(
        `| ${escMd(f.family)} | ${f.declaredInStylesheet ? 'Yes' : 'No'} | ${f.observedInComputed ? `Yes (×${f.usageCount})` : 'No'} | ${f.documentFontStatus} | ${f.weights.join(', ') || '—'} |`,
      );
    }
    lines.push('');

    if (snapshot.typography.hierarchy.length > 0) {
      lines.push('### Type Hierarchy & Text Styles');
      lines.push(
        '| Role | Font Family | Size | Weight | Line Height | Letter Spacing | Transform | Uses | Provenance |',
      );
      lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |');
      for (const t of snapshot.typography.hierarchy.slice(0, 25)) {
        lines.push(
          `| ${t.role} *(${t.roleProvenance.confirmed ? 'tag' : 'inferred'})* | ${escMd(t.fontFamily)} | \`${escMd(t.fontSize)}\` | ${escMd(t.fontWeight)} | \`${escMd(t.lineHeight)}\` | \`${escMd(t.letterSpacing)}\` | ${escMd(t.textTransform)} | ${t.count} | ${formatProvenanceBadge(t.provenance)} |`,
        );
      }
      lines.push('');
    }
  }

  // 4. Spacing System
  lines.push('## 4. Spacing System');
  lines.push('');
  lines.push(`- **Scale Assessment:** ${snapshot.spacingLayout.scaleAssessmentNote}`);
  lines.push('');
  const emitTokenBullets = (title: string, items: typeof snapshot.spacingLayout.padding) => {
    lines.push(`### ${title}`);
    if (items.length === 0) {
      lines.push('_None observed._');
    } else {
      for (const item of items.slice(0, 15)) {
        const varRef = item.cssVarNames.length > 0 ? ` · vars: ${item.cssVarNames.join(', ')}` : '';
        lines.push(
          `- \`${escMd(item.value)}\` — ×${item.count} (${formatProvenanceBadge(item.provenance)}${varRef})`,
        );
      }
    }
    lines.push('');
  };
  emitTokenBullets('Padding Values', snapshot.spacingLayout.padding);
  emitTokenBullets('Margin Values', snapshot.spacingLayout.margin);
  emitTokenBullets('Gaps', snapshot.spacingLayout.gaps);
  emitTokenBullets('Container Widths', snapshot.spacingLayout.containerWidths);

  // 5. Border & Shadow Styles
  lines.push('## 5. Border and Shadow Styles');
  lines.push('');
  emitTokenBullets('Border Radii', snapshot.spacingLayout.borderRadii);
  emitTokenBullets('Borders', snapshot.spacingLayout.borders);
  emitTokenBullets('Box Shadows', snapshot.spacingLayout.shadows);

  // 6. Layout Patterns
  lines.push('## 6. Layout Patterns');
  lines.push('');
  if (
    snapshot.spacingLayout.flexPatterns.length === 0 &&
    snapshot.spacingLayout.gridPatterns.length === 0
  ) {
    lines.push('_No Flexbox or CSS Grid containers observed._');
  } else {
    for (const g of snapshot.spacingLayout.gridPatterns.slice(0, 10)) {
      lines.push(
        `- **Grid:** \`${escMd(g.summary)}\` — ×${g.count} (${g.sampleSelectors.slice(0, 2).join(', ')})`,
      );
    }
    for (const f of snapshot.spacingLayout.flexPatterns.slice(0, 12)) {
      lines.push(
        `- **Flex:** \`${escMd(f.summary)}\` — ×${f.count} (${f.sampleSelectors.slice(0, 2).join(', ')})`,
      );
    }
  }
  lines.push('');

  // 7. Component Patterns (including Primary vs Ghost Button Variants)
  lines.push('## 7. Component Patterns');
  lines.push('');
  lines.push(
    '> Note: Component patterns are inferred from DOM structure, semantic elements, and computed CSS similarity; visual similarity does not prove shared source component implementation.',
  );
  lines.push('');
  const btnVariants = classifyButtonVariants(snapshot.components);
  if (btnVariants.primary || btnVariants.ghost) {
    if (btnVariants.primary) {
      const stylePairs = Object.entries(btnVariants.primary.styles)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      lines.push(
        `- **button-primary${btnVariants.primary.label ? ` (“${escMd(btnVariants.primary.label)}”)` : ''}:** ${stylePairs}.`,
      );
    }
    if (btnVariants.ghost) {
      const stylePairs = Object.entries(btnVariants.ghost.styles)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      lines.push(
        `- **button-ghost${btnVariants.ghost.label ? ` (“${escMd(btnVariants.ghost.label)}”)` : ''}:** ${stylePairs}.`,
      );
    }
  }
  if (snapshot.components.length === 0) {
    lines.push('_No recurring component patterns detected._');
  } else {
    for (const comp of snapshot.components.slice(0, 20)) {
      const stylePairs = Object.entries(comp.styleSummary)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
      const selectors = comp.examples.map((ex) => `\`${escMd(ex.selector)}\``).join(', ');
      lines.push(
        `- **${escMd(comp.label)}** (×${comp.count}, _inferred_): ${stylePairs}. Examples: ${selectors}`,
      );
    }
  }
  lines.push('');

  // 8. CSS Variables
  lines.push('## 8. CSS Variables');
  lines.push('');
  if (snapshot.customProperties.length === 0) {
    lines.push('_No CSS custom properties found in accessible stylesheets._');
  } else {
    lines.push('| Variable | Value | Category | Resolved Color | Scope |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const prop of snapshot.customProperties.slice(0, 80)) {
      lines.push(
        `| \`${escMd(prop.name)}\` | \`${escMd(prop.value)}\` | ${prop.category} | ${prop.resolvedHex ? `\`${prop.resolvedHex}\`` : '—'} | \`${escMd(prop.scope)}\` |`,
      );
    }
  }
  lines.push('');

  // 9. Responsive Observations
  lines.push('## 9. Responsive Observations');
  lines.push('');
  if (snapshot.breakpoints.length === 0) {
    lines.push(
      `No \`@media\` rules extracted from accessible stylesheets at current ${snapshot.viewport.width}×${snapshot.viewport.height} viewport.`,
    );
  } else {
    lines.push('| Media Query Condition | Min Width | Max Width | Rule Count | Source |');
    lines.push('| :--- | :---: | :---: | :---: | :--- |');
    for (const bp of snapshot.breakpoints) {
      lines.push(
        `| \`${escMd(bp.condition)}\` | ${bp.minWidthPx !== null ? `${bp.minWidthPx}px` : '—'} | ${bp.maxWidthPx !== null ? `${bp.maxWidthPx}px` : '—'} | ${bp.ruleCount} | ${escMd(bp.sourceLabel)} |`,
      );
    }
  }
  lines.push('');

  // 10. Extraction Methodology and Limitations
  lines.push('## 10. Extraction Methodology and Limitations');
  lines.push('');
  lines.push('- **Provenance Hierarchy:**');
  lines.push(
    '  1. `custom-property`: Explicit CSS `--variable` declarations in accessible stylesheets or `:root`.',
  );
  lines.push(
    '  2. `declared-stylesheet`: Explicit property values or `@media`/`@font-face` declarations in accessible stylesheets.',
  );
  lines.push(
    '  3. `computed-style`: Runtime `getComputedStyle()` values observed on rendered elements.',
  );
  lines.push(
    '  4. `inferred`: Heuristic groupings (color semantic roles, typography roles, spacing rhythm, visual component patterns).',
  );
  if (snapshot.limitations.length > 0) {
    lines.push('- **Known Scan Limitations on This Page:**');
    for (const lim of snapshot.limitations) {
      lines.push(`  - ${lim}`);
    }
  } else {
    lines.push(
      '- **Scan Coverage:** All accessible DOM nodes and same-origin stylesheets scanned without reported errors.',
    );
  }
  lines.push('');

  // 11. Motion & Interactive States
  lines.push('## 11. Motion & Interactive States');
  lines.push('');
  if (
    motion &&
    (motion.durations.length > 0 ||
      motion.easings.length > 0 ||
      motion.hoverDeltas.length > 0 ||
      motion.keyframeCssBlocks.length > 0)
  ) {
    if (motion.durations.length > 0) {
      lines.push(`- **Durations:** ${motion.durations.map((d) => `\`${escMd(d)}\``).join(', ')}`);
    }
    if (motion.easings.length > 0) {
      lines.push(
        `- **Easing:** ${motion.easings
          .slice(0, 5)
          .map((e) => `\`${escMd(e.raw)}\` (${e.feel})`)
          .join(', ')}`,
      );
    }
    lines.push(
      `- **Reduced motion:** ${
        motion.hasReducedMotionSupport
          ? 'Page defines `@media (prefers-reduced-motion)` rules.'
          : 'No `@media (prefers-reduced-motion)` rule observed; add one when recreating animations.'
      }`,
    );
    if (motion.hoverDeltas.length > 0) {
      lines.push('- **Observed `:hover` / `:focus-visible` Deltas:**');
      for (const hRule of motion.hoverDeltas.slice(0, 6)) {
        const decls = Object.entries(hRule.declarations)
          .map(([k, v]) => `${k}: ${v}`)
          .join('; ');
        lines.push(`  - \`${escMd(hRule.selector)}\` -> \`${escMd(decls)}\``);
      }
    }
  } else {
    lines.push(
      '_No CSS transitions, `:hover` deltas, or `@keyframes` captured in accessible stylesheets._',
    );
  }
  lines.push('');

  // 12. Do's and Don'ts (Measured Guardrails for AI Coding Agents)
  lines.push("## 12. Do's and Don'ts");
  lines.push('');
  const surfaceSteps = [
    palette.byKey.background,
    palette.byKey['surface-container-low'],
    palette.byKey['surface-container'],
    palette.byKey['surface-container-high'],
  ].filter((t): t is DesignSystemColorToken => Boolean(t));
  if (surfaceSteps.length >= 2) {
    lines.push(
      `- **Do** use \`${surfaceSteps[0]!.hex.toUpperCase()}\` for the page canvas and step surfaces cleanly through ${surfaceSteps
        .slice(1)
        .map((t) => `\`${t.hex.toUpperCase()}\``)
        .join(', ')}.`,
    );
  } else if (surfaceSteps[0]) {
    lines.push(`- **Do** anchor the page canvas on \`${surfaceSteps[0].hex.toUpperCase()}\`.`);
  }

  const textLevels = [
    palette.byKey['on-surface'],
    palette.byKey['on-surface-variant'],
    palette.byKey['on-surface-muted'],
    palette.byKey['on-surface-subtle'],
  ].filter((t): t is DesignSystemColorToken => Boolean(t));
  if (textLevels.length >= 2) {
    lines.push(
      `- **Do** preserve the ${textLevels.length}-level text contrast hierarchy: ${textLevels
        .map((t) => `\`${t.hex.toUpperCase()}\``)
        .join(', ')}.`,
    );
  }

  const observedFamilies = snapshot.typography.families.slice(0, 3).map((f) => f.family);
  if (observedFamilies.length > 0) {
    lines.push(
      `- **Don't** introduce unrelated font families beyond ${observedFamilies.map((f) => `**${escMd(f)}**`).join(' and ')}.`,
    );
  }

  const topPaddings = snapshot.spacingLayout.padding.slice(0, 4).map((p) => p.value);
  if (topPaddings.length > 0) {
    lines.push(`- **Do** reuse measured spacing steps (${topPaddings.join(', ')}).`);
  }

  if (topRadius) {
    lines.push(
      `- **Do** align component corners to the measured radius scale (dominant \`${topRadius.value}\`).`,
    );
  }

  if (snapshot.colors.gradients.length === 0) {
    lines.push(
      "- **Don't** add decorative linear gradients; the measured palette relies on solid/translucent surfaces.",
    );
  }
  if (motion && motion.durations.length > 0) {
    lines.push(
      `- **Do** keep UI transitions consistent with the page's measured timing (${motion.durations.slice(0, 3).join(', ')}).`,
    );
  }
  lines.push(
    "- **Don't** substitute measured tokens with generic Tailwind slate/indigo defaults or raw emoji icons.",
  );
  lines.push('');

  return lines.join('\n');
}
