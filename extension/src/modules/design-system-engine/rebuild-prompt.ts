import type {
  DesignSystemComponentPattern,
  DesignSystemSnapshot,
  ElementInspection,
} from '@wis/shared-types';
import { extractMotionSystem, formatMotionSystemSpec } from '../animation-engine/index.js';
import { detectPageSemanticAnchors } from '../semantic-vocabulary/index.js';

function isDarkHex(hex: string): boolean {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length < 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum < 0.35;
}

function summarizeComponentCss(className: string, comp: DesignSystemComponentPattern): string {
  const entries = Object.entries(comp.styleSummary).filter(
    ([, v]) => v && v !== 'none' && v !== 'normal' && v !== '0px' && v !== 'rgba(0, 0, 0, 0)',
  );
  if (entries.length === 0) return '';
  const body = entries.map(([k, v]) => `  ${k}: ${v};`).join('\n');
  return `.${className} {\n${body}\n}`;
}

function describeElementLayoutBlueprint(el: HTMLElement, win: Window | null): string {
  if (!win) return '';
  try {
    const cs = win.getComputedStyle(el);
    const parts: string[] = [];
    if (cs.display === 'grid' || cs.display === 'inline-grid') {
      const cols =
        cs.gridTemplateColumns && cs.gridTemplateColumns !== 'none'
          ? ` cols(${cs.gridTemplateColumns.split(/\s+/).length})`
          : '';
      parts.push(`grid${cols}`);
    } else if (cs.display === 'flex' || cs.display === 'inline-flex') {
      parts.push(`flex-${cs.flexDirection || 'row'}`);
    }
    if (cs.gap && cs.gap !== 'normal' && cs.gap !== '0px') parts.push(`gap ${cs.gap}`);
    if (cs.maxWidth && cs.maxWidth !== 'none') parts.push(`max-w ${cs.maxWidth}`);
    if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      parts.push(`bg ${cs.backgroundColor}`);
    }
    if (cs.padding && cs.padding !== '0px') parts.push(`pad ${cs.padding}`);
    return parts.length > 0 ? ` (${parts.join(', ')})` : '';
  } catch {
    return '';
  }
}

function extractLivePageSections(doc?: Document): readonly string[] {
  if (!doc || !doc.body) return [];
  const win = doc.defaultView;
  const candidates = Array.from(
    doc.body.querySelectorAll<HTMLElement>('header, nav, main > section, section, article, footer'),
  );
  const seen = new Set<HTMLElement>();
  const lines: string[] = [];

  for (const el of candidates) {
    if (lines.length >= 14) break;
    if (seen.has(el)) continue;
    if (el.closest('#wis-shadow-host, [data-wis-ui="true"]')) continue;
    const tag = el.tagName.toLowerCase();
    const heading =
      el.querySelector('h1, h2, h3')?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 90) ?? '';
    const subcopy =
      el.querySelector('p')?.textContent?.trim().replace(/\s+/g, ' ').slice(0, 100) ?? '';
    const buttons = Array.from(el.querySelectorAll('a, button'))
      .map((b) => b.textContent?.trim().replace(/\s+/g, ' ') ?? '')
      .filter((t) => t.length > 0 && t.length <= 36)
      .slice(0, 4);
    const imgs = el.querySelectorAll('img, picture, video, svg').length;
    const idOrClass = el.id
      ? `#${el.id}`
      : typeof el.className === 'string' && el.className.trim()
        ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
        : '';

    const layoutNote = describeElementLayoutBlueprint(el, win);

    if (!heading && buttons.length === 0 && tag === 'section') continue;
    seen.add(el);
    const titlePart = heading ? ` — "${heading}"` : '';
    const subPart = subcopy && subcopy !== heading ? ` · copy: "${subcopy}"` : '';
    const ctaPart = buttons.length > 0 ? ` | CTAs: ${buttons.join(', ')}` : '';
    const mediaPart = imgs > 0 ? ` | ${imgs} media/icon(s)` : '';
    lines.push(
      `${lines.length + 1}. <${tag}${idOrClass}>${titlePart}${layoutNote}${subPart}${ctaPart}${mediaPart}`,
    );
  }

  return lines;
}

export function generateRebuildPrompt(snapshot: DesignSystemSnapshot, doc?: Document): string {
  const domain = snapshot.pageDomain || snapshot.pageUrl;
  const title = snapshot.pageTitle || domain;

  const surfaceColors = snapshot.colors.bySemanticRole.surfaceBackground;
  const primarySurface = surfaceColors[0]?.hex ?? snapshot.colors.tokens[0]?.hex ?? '#1a1a1a';
  const darkTheme = isDarkHex(primarySurface);

  const aestheticTraits: string[] = [
    darkTheme ? 'dark UI on near-black/charcoal surfaces' : 'clean light UI surface palette',
  ];
  if (snapshot.colors.gradients.length > 0) aestheticTraits.push('gradient accents/backgrounds');
  if (snapshot.spacingLayout.shadows.length > 0) aestheticTraits.push('layered shadows for depth');
  if (snapshot.spacingLayout.gridPatterns.length > 0) aestheticTraits.push('CSS Grid sections');
  if (snapshot.spacingLayout.flexPatterns.length > 0) aestheticTraits.push('Flexbox layouts');

  const lines: string[] = [
    `Build a ${darkTheme ? 'dark' : 'light'}, responsive website matching the exact visual design language, spacing rhythm, and interactive feel of ${domain} ("${title}"). Every value below was measured directly from the live page: treat these tokens as strict constraints rather than inventing defaults. Use React + Tailwind CSS (or semantic HTML/CSS). Build section-by-section for highest visual fidelity.`,
    '',
    'About placeholder content: any copy or section titles below come from the inspected reference page. Use them to preserve layout proportions while building, then replace with your target brand copy before shipping.',
    '',
    'OVERALL AESTHETIC',
    `- ${aestheticTraits.join(', ')}.`,
    `- Inspected viewport: ${snapshot.viewport.width} × ${snapshot.viewport.height}px (${snapshot.scannedNodes} elements scanned).`,
  ];

  const pageAnchors = detectPageSemanticAnchors(snapshot);
  if (pageAnchors.length > 0) {
    lines.push('', 'SEMANTIC ANCHORS (verified from live DOM/CSS)');
    for (const anchor of pageAnchors) {
      lines.push(`- ${anchor.term}: ${anchor.reason}`);
    }
  }

  lines.push('', 'FONTS');

  const familyNames = snapshot.typography.families.slice(0, 6).map((f) => f.family);
  if (familyNames.length > 0) {
    lines.push(`- Font families: ${familyNames.join(', ')}`);
  }

  const byRole = new Map(snapshot.typography.hierarchy.map((h) => [h.role, h]));
  const bodyStyle = byRole.get('body');
  if (bodyStyle) {
    lines.push(
      `- Body text: ${bodyStyle.fontSize} / line-height ${bodyStyle.lineHeight}, weight ${bodyStyle.fontWeight}, color ${bodyStyle.colorHex}`,
    );
  }
  for (const role of ['h1', 'h2', 'h3', 'h4'] as const) {
    const style = byRole.get(role);
    if (style) {
      lines.push(
        `- ${role.toUpperCase()}: ${style.fontSize}, weight ${style.fontWeight}, line-height ${style.lineHeight}, color ${style.colorHex}`,
      );
    }
  }
  const typeScale = Array.from(new Set(snapshot.typography.hierarchy.map((h) => h.fontSize))).slice(
    0,
    10,
  );
  if (typeScale.length > 0) {
    lines.push(`- Type scale in use: ${typeScale.join(', ')}`);
  }

  lines.push('', 'COLOR THEME');
  if (snapshot.customProperties.length > 0) {
    lines.push(
      'The page defines these CSS custom properties — reuse them verbatim:',
      '',
      ':root {',
    );
    for (const prop of snapshot.customProperties.slice(0, 50)) {
      lines.push(`  ${prop.name}: ${prop.value};`);
    }
    lines.push('}', '');
  }

  const accents = [
    ...snapshot.colors.bySemanticRole.primary,
    ...snapshot.colors.bySemanticRole.accent,
  ]
    .slice(0, 8)
    .map((c) => c.hex.toLowerCase());
  const surfaces = snapshot.colors.bySemanticRole.surfaceBackground
    .slice(0, 8)
    .map((c) => c.hex.toLowerCase());
  const texts = snapshot.colors.bySemanticRole.textMuted
    .slice(0, 8)
    .map((c) => c.hex.toLowerCase());

  if (accents.length > 0) {
    lines.push(`- Accent/brand colors: ${Array.from(new Set(accents)).join(', ')}`);
  }
  if (surfaces.length > 0) {
    lines.push(`- Surface colors: ${Array.from(new Set(surfaces)).join(', ')}`);
  }
  if (texts.length > 0) {
    lines.push(`- Text colors: ${Array.from(new Set(texts)).join(', ')}`);
  }
  if (snapshot.colors.gradients.length > 0) {
    lines.push(
      `- Gradients: ${snapshot.colors.gradients
        .slice(0, 3)
        .map((g) => g.value)
        .join(' | ')}`,
    );
  }

  // Component CSS recipes
  const buttonComp = snapshot.components.find((c) => c.kind === 'button');
  const cardComp = snapshot.components.find((c) => c.kind === 'card');
  const badgeComp = snapshot.components.find((c) => c.kind === 'badge');
  const cssBlocks = [
    buttonComp ? summarizeComponentCss('button-primary', buttonComp) : '',
    cardComp ? summarizeComponentCss('card', cardComp) : '',
    badgeComp ? summarizeComponentCss('badge-pill', badgeComp) : '',
  ].filter(Boolean);

  if (cssBlocks.length > 0) {
    lines.push('', 'COMPONENT CSS (measured from the live page — reuse these blocks)', '');
    lines.push(cssBlocks.join('\n\n'));
  }

  // Layout, Spacing, Radii, Shadows, Breakpoints
  lines.push('', 'LAYOUT, SPACING & DEPTH');
  const radii = snapshot.spacingLayout.borderRadii.slice(0, 6).map((t) => t.value);
  const gaps = snapshot.spacingLayout.gaps.slice(0, 6).map((t) => t.value);
  const paddings = snapshot.spacingLayout.padding.slice(0, 6).map((t) => t.value);
  const shadows = snapshot.spacingLayout.shadows.slice(0, 3).map((t) => t.value);
  const widths = snapshot.spacingLayout.containerWidths.slice(0, 4).map((t) => t.value);
  const bps = snapshot.breakpoints.slice(0, 6).map((b) => b.condition);

  if (radii.length > 0) lines.push(`- Border radii: ${radii.join(', ')}`);
  if (gaps.length > 0) lines.push(`- Common gaps: ${gaps.join(', ')}`);
  if (paddings.length > 0) lines.push(`- Common padding: ${paddings.join(', ')}`);
  if (widths.length > 0) lines.push(`- Container widths: ${widths.join(', ')}`);
  if (shadows.length > 0) lines.push(`- Shadows: ${shadows.join(' | ')}`);
  if (bps.length > 0) lines.push(`- Responsive breakpoints: ${bps.join(', ')}`);

  // Motion & Interactive State Deltas (when live document is accessible)
  if (doc) {
    const motion = extractMotionSystem(doc);
    if (
      motion.durations.length > 0 ||
      motion.easings.length > 0 ||
      motion.hoverDeltas.length > 0 ||
      motion.keyframeCssBlocks.length > 0
    ) {
      lines.push('', formatMotionSystemSpec(motion));
    }
  }

  // Live Page Sections
  const sections = extractLivePageSections(doc);
  if (sections.length > 0) {
    lines.push('', 'PAGE SECTIONS (top to bottom — build section-by-section)', ...sections);
  }

  // Explicit Anti-Slop Prohibitions tailored to the page
  lines.push(
    '',
    'DO NOT (STRICT PROHIBITIONS)',
    `- Do NOT substitute measured surface (${primarySurface}) with generic Tailwind slate/gray defaults or pure #000000 unless measured above.`,
    `- Do NOT invent extra decorative linear gradients, glowing halos, or heavy drop shadows that were not measured on this page.`,
    '- Do NOT use emoji characters as UI icons—use clean inline SVG icons matching the visual stroke weight.',
    '- Do NOT compress all sections into identical 3-column generic cards when the measured layout uses asymmetric grids or editorial hierarchy.',
    '',
    'IMPLEMENTATION GUIDANCE',
    '- Preserve the measured color hierarchy, type scale, radii, motion curves, and section rhythm above.',
    '- Keep layout responsive across mobile (390px), tablet (768px), and desktop (1440px).',
    '- Guard all motion with `@media (prefers-reduced-motion: reduce)` and keep hover transitions GPU-composited (`transform`/`opacity`).',
  );

  return lines.join('\n');
}

export function generateSectionRecreationPrompt(
  inspection: ElementInspection,
  doc?: Document,
): string {
  const target = inspection.selector || `<${inspection.tagName}>`;
  const w = Math.round(inspection.rect.width);
  const h = Math.round(inspection.rect.height);
  const { layout, box, visual, flexGrid, motion, allComputed } = inspection.css;

  const pick = (name: string): string =>
    allComputed[name] ??
    visual[name] ??
    layout[name] ??
    box[name] ??
    flexGrid[name] ??
    motion[name] ??
    '';

  const cssEntries = [
    'display',
    'position',
    'flex-direction',
    'justify-content',
    'align-items',
    'grid-template-columns',
    'gap',
    'max-width',
    'padding',
    'background-color',
    'background-image',
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'line-height',
    'letter-spacing',
    'border',
    'border-radius',
    'box-shadow',
    'backdrop-filter',
    'transition',
  ]
    .map((k) => [k, pick(k)] as const)
    .filter(
      ([, v]) =>
        Boolean(v) &&
        v !== 'none' &&
        v !== 'normal' &&
        v !== 'auto' &&
        v !== '0px' &&
        v !== 'rgba(0, 0, 0, 0)' &&
        v !== 'all 0s ease 0s',
    );

  const lines: string[] = [
    `Recreate ONLY this specific UI section (\`${target}\`, measured ${w}×${h}px) with exact visual fidelity using React + Tailwind CSS (or clean HTML/CSS). Follow every measured style and layout rule below verbatim.`,
    '',
    'SECTION CONTAINER CSS (measured)',
    '```css',
    `.section-root {`,
    ...cssEntries.map(([k, v]) => `  ${k}: ${v};`),
    '}',
    '```',
  ];

  // Inspect live DOM subtree for headings, copy, CTAs, child cards, and media slots
  if (doc) {
    let liveEl: HTMLElement | null = null;
    try {
      liveEl = doc.querySelector<HTMLElement>(inspection.selector);
    } catch {
      // ignore invalid selector
    }

    if (liveEl) {
      const headings = Array.from(liveEl.querySelectorAll('h1, h2, h3, h4'))
        .map(
          (el) =>
            `${el.tagName.toLowerCase()}: "${el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 90)}"`,
        )
        .filter((s) => !s.endsWith('""'))
        .slice(0, 6);
      const paragraphs = Array.from(liveEl.querySelectorAll('p'))
        .map((el) => el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 120) ?? '')
        .filter(Boolean)
        .slice(0, 4);
      const ctas = Array.from(liveEl.querySelectorAll('a, button'))
        .map((el) => el.textContent?.trim().replace(/\s+/g, ' ') ?? '')
        .filter((t) => t.length > 0 && t.length <= 40)
        .slice(0, 8);
      const imgs = Array.from(liveEl.querySelectorAll('img')).slice(0, 6);

      if (headings.length > 0 || paragraphs.length > 0 || ctas.length > 0 || imgs.length > 0) {
        lines.push('', 'SECTION CONTENT & SUBTREE STRUCTURE');
        if (headings.length > 0) lines.push(`- Headings: ${headings.join(' | ')}`);
        if (paragraphs.length > 0)
          lines.push(`- Body copy samples: ${paragraphs.map((p) => `"${p}"`).join(' | ')}`);
        if (ctas.length > 0) lines.push(`- Interactive CTAs/links: ${ctas.join(', ')}`);
        lines.push(`- Direct child blocks: ${liveEl.children.length}`);
        if (imgs.length > 0) {
          lines.push(
            `- Media slots (${imgs.length}): ${imgs
              .map(
                (img) =>
                  `${Math.round(img.naturalWidth || img.width)}×${Math.round(img.naturalHeight || img.height)}px${img.alt ? ` ("${img.alt.slice(0, 40)}")` : ''}`,
              )
              .join(', ')}`,
          );
        }
      }
    }

    const motionSummary = extractMotionSystem(doc);
    const matchingHovers = motionSummary.hoverDeltas
      .filter(
        (d) =>
          inspection.classes.some((cls) => cls && d.selector.includes(`.${cls}`)) ||
          d.selector.includes(inspection.tagName),
      )
      .slice(0, 4);
    if (matchingHovers.length > 0 || motionSummary.easings.length > 0) {
      lines.push('', 'INTERACTIVE & MOTION RULES');
      if (motionSummary.durations.length > 0) {
        lines.push(`- Page durations: ${motionSummary.durations.slice(0, 4).join(', ')}`);
      }
      if (motionSummary.easings.length > 0) {
        lines.push(
          `- Page easings: ${motionSummary.easings
            .slice(0, 3)
            .map((e) => `${e.raw} (${e.feel})`)
            .join(' | ')}`,
        );
      }
      for (const hRule of matchingHovers) {
        const decls = Object.entries(hRule.declarations)
          .map(([k, v]) => `${k}: ${v}`)
          .join('; ');
        lines.push(`- ${hRule.selector} { ${decls} }`);
      }
    }
  }

  lines.push(
    '',
    'DO NOT',
    '- Do NOT alter measured colors, padding, border-radius, or typography hierarchy with generic defaults.',
    '- Do NOT add unmeasured drop shadows, random gradients, or emoji icons.',
    '- Keep layout responsive at 390px mobile and 1440px desktop, and respect `prefers-reduced-motion`.',
  );

  return lines.join('\n');
}
