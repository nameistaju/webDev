import type { DesignSystemSnapshot, TokenProvenance } from '@wis/shared-types';

function escMd(value: string): string {
  return value
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim();
}

function formatProvenanceBadge(prov: TokenProvenance): string {
  return prov.confirmed ? `confirmed:${prov.kind}` : `inferred:${prov.kind}`;
}

export function generateDesignMarkdown(snapshot: DesignSystemSnapshot): string {
  const lines: string[] = [];

  lines.push(`# Design System Documentation — ${escMd(snapshot.pageTitle)}`);
  lines.push('');
  lines.push(
    '> Generated locally by Web Inspector Studio. Explicit CSS custom properties, declared rules, and computed styles are separated from heuristic inferences.',
  );
  lines.push('');

  // 1. Project Overview
  lines.push('## 1. Project Overview');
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

  // 2. Extracted Color Palette
  lines.push('## 2. Extracted Color Palette');
  lines.push('');
  if (snapshot.colors.tokens.length === 0 && snapshot.colors.gradients.length === 0) {
    lines.push('_No non-transparent colors extracted from accessible elements._');
  } else {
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

  // 7. Component Patterns
  lines.push('## 7. Component Patterns');
  lines.push('');
  lines.push(
    '> Note: Component patterns are inferred from DOM structure, semantic elements, and computed CSS similarity; visual similarity does not prove shared source component implementation.',
  );
  lines.push('');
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

  return lines.join('\n');
}
