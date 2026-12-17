import type {
  AiInterpretationResult,
  DesignMdAttributionMeta,
  DesignMdIndexEntry,
  DesignMdMatchResult,
  DesignSystemSnapshot,
} from '@wis/shared-types';

export const DESIGN_MD_REPO = 'https://github.com/Josephbadigar/design-md';
export const DESIGN_MD_LICENSE = 'CC-BY-4.0';
export const DESIGN_MD_LICENSE_URL = 'https://creativecommons.org/licenses/by/4.0/';

export const BUNDLED_DESIGN_MD_INDEX: readonly DesignMdIndexEntry[] = [
  {
    id: 'linear.app',
    brand: 'Linear',
    domain: 'linear.app',
    category: 'developer-tools',
    styleTags: ['dark-mode', 'minimal', 'precision', 'violet-accent', 'hairline-borders'],
    primaryColors: ['#08090a', '#141516', '#5e6ad2', '#f7f8f8'],
    fontFamilies: ['Inter', 'system-ui'],
    layoutTraits: ['flex', 'grid', 'sticky-nav', 'bento-sections'],
    density: 'compact',
    pathInRepo: 'design-md/linear.app/DESIGN.md',
    summary:
      'Ultra-crisp dark developer workspace with 1px hairline borders, Inter typography, and restrained indigo/violet accents.',
  },
  {
    id: 'vercel.com',
    brand: 'Vercel',
    domain: 'vercel.com',
    category: 'cloud-infrastructure',
    styleTags: ['monochrome', 'high-contrast', 'geometric', 'grid-lines', 'dark-mode'],
    primaryColors: ['#000000', '#111111', '#ffffff', '#0070f3'],
    fontFamilies: ['Geist', 'Inter', 'sans-serif'],
    layoutTraits: ['grid', 'flex', 'structural-gridlines'],
    density: 'balanced',
    pathInRepo: 'design-md/vercel.com/DESIGN.md',
    summary:
      'High-contrast monochrome grid system with Geist typography, exposed structural lines, and crisp light/dark polarity.',
  },
  {
    id: 'stripe.com',
    brand: 'Stripe',
    domain: 'stripe.com',
    category: 'fintech',
    styleTags: ['editorial', 'mesh-accent', 'light-mode', 'data-rich', 'polished'],
    primaryColors: ['#ffffff', '#0a2540', '#635bff', '#425466'],
    fontFamilies: ['Sohne', 'Inter', 'system-ui'],
    layoutTraits: ['grid', 'flex', 'angled-sections', 'interactive-demos'],
    density: 'balanced',
    pathInRepo: 'design-md/stripe.com/DESIGN.md',
    summary:
      'Editorial fintech design system pairing deep navy ink, crisp white surfaces, violet-indigo CTA accents, and structured multi-column grids.',
  },
  {
    id: 'anthropic.com',
    brand: 'Anthropic',
    domain: 'anthropic.com',
    category: 'ai-research',
    styleTags: ['warm-editorial', 'serif-headings', 'light-mode', 'generous-whitespace'],
    primaryColors: ['#f4f3ef', '#141413', '#d97757', '#e8e6dc'],
    fontFamilies: ['Georgia', 'Styrene', 'serif', 'sans-serif'],
    layoutTraits: ['flex', 'editorial-columns', 'spacious'],
    density: 'spacious',
    pathInRepo: 'design-md/anthropic.com/DESIGN.md',
    summary:
      'Warm parchment surfaces, editorial serif/sans pairing, terracotta accents, and calm generous reading margins.',
  },
  {
    id: 'raycast.com',
    brand: 'Raycast',
    domain: 'raycast.com',
    category: 'productivity',
    styleTags: ['dark-mode', 'command-palette', 'glass-subtle', 'red-violet-accent'],
    primaryColors: ['#07080a', '#16171a', '#ff6363', '#ffffff'],
    fontFamilies: ['Inter', 'SF Pro', 'system-ui'],
    layoutTraits: ['grid', 'flex', 'bento-cards'],
    density: 'compact',
    pathInRepo: 'design-md/raycast.com/DESIGN.md',
    summary:
      'Keyboard-first dark productivity interface with compact card density, crisp shortcut badges, and focused command-palette ergonomics.',
  },
  {
    id: 'supabase.com',
    brand: 'Supabase',
    domain: 'supabase.com',
    category: 'developer-tools',
    styleTags: ['dark-mode', 'emerald-accent', 'code-first', 'subtle-borders'],
    primaryColors: ['#121212', '#1c1c1c', '#3ecf8e', '#ededed'],
    fontFamilies: ['Inter', 'Source Code Pro', 'monospace'],
    layoutTraits: ['grid', 'flex', 'split-code-preview'],
    density: 'compact',
    pathInRepo: 'design-md/supabase.com/DESIGN.md',
    summary:
      'Charcoal developer aesthetic anchored by emerald primary actions, monospace code samples, and clean 1px card boundaries.',
  },
  {
    id: 'notion.so',
    brand: 'Notion',
    domain: 'notion.so',
    category: 'productivity',
    styleTags: ['light-mode', 'minimal', 'document-first', 'neutral-ink'],
    primaryColors: ['#ffffff', '#f7f6f3', '#37352f', '#2383e2'],
    fontFamilies: ['Inter', 'system-ui', 'Georgia'],
    layoutTraits: ['flex', 'clean-sections'],
    density: 'balanced',
    pathInRepo: 'design-md/notion.so/DESIGN.md',
    summary:
      'Clean document-first light surface system with warm neutral charcoal ink, restrained blue links, and minimal borders.',
  },
  {
    id: 'figma.com',
    brand: 'Figma',
    domain: 'figma.com',
    category: 'design-tools',
    styleTags: ['bold-color', 'playful-precision', 'grid', 'interactive-canvas'],
    primaryColors: ['#ffffff', '#1e1e1e', '#a259ff', '#0acf83'],
    fontFamilies: ['Inter', 'Whyte', 'sans-serif'],
    layoutTraits: ['grid', 'flex', 'canvas-preview'],
    density: 'balanced',
    pathInRepo: 'design-md/figma.com/DESIGN.md',
    summary:
      'Expressive design-tool visual language balancing high-contrast typography, structured canvas frames, and vivid categorical accents.',
  },
  {
    id: 'github.com',
    brand: 'GitHub',
    domain: 'github.com',
    category: 'developer-tools',
    styleTags: ['primer', 'dark-mode', 'information-dense', 'semantic-status'],
    primaryColors: ['#0d1117', '#161b22', '#2f81f7', '#3fb950'],
    fontFamilies: ['Mona Sans', 'system-ui', 'monospace'],
    layoutTraits: ['flex', 'grid', 'sidebar-layout'],
    density: 'compact',
    pathInRepo: 'design-md/github.com/DESIGN.md',
    summary:
      'Information-dense Primer design language with semantic status colors, crisp monospace metadata, and high-legibility dark/light themes.',
  },
  {
    id: 'resend.com',
    brand: 'Resend',
    domain: 'resend.com',
    category: 'developer-tools',
    styleTags: ['dark-mode', 'minimal', 'monochrome', 'code-first'],
    primaryColors: ['#000000', '#111111', '#ffffff', '#a1a1aa'],
    fontFamilies: ['Inter', 'JetBrains Mono', 'monospace'],
    layoutTraits: ['grid', 'flex', 'centered-hero'],
    density: 'balanced',
    pathInRepo: 'design-md/resend.com/DESIGN.md',
    summary:
      'Minimal obsidian developer API aesthetic combining crisp white typography, subtle metallic hairlines, and embedded SDK code previews.',
  },
];

export function buildDesignMdAttribution(
  entry: DesignMdIndexEntry,
  sourceMode: DesignMdAttributionMeta['sourceMode'],
  retrievedAt = new Date().toISOString(),
  versionRef = 'main',
): DesignMdAttributionMeta {
  return {
    repository: DESIGN_MD_REPO,
    license: DESIGN_MD_LICENSE,
    licenseUrl: DESIGN_MD_LICENSE_URL,
    attributionNotice: `Reference design metadata/document adapted from ${DESIGN_MD_REPO} (Sitepeel DESIGN.md library) under CC BY 4.0. Reference material is non-authoritative and never overrides browser-observed values.`,
    retrievedAt,
    sourceUrl: `${DESIGN_MD_REPO}/blob/${versionRef}/${entry.pathInRepo}`,
    sourceMode,
    versionRef,
  };
}

export function searchDesignMdIndex(
  index: readonly DesignMdIndexEntry[],
  options?: { readonly query?: string; readonly category?: string; readonly limit?: number },
): readonly DesignMdIndexEntry[] {
  const q = options?.query?.trim().toLowerCase() ?? '';
  const cat = options?.category?.trim().toLowerCase() ?? '';
  const limit = Math.max(1, Math.min(options?.limit ?? 15, 50));

  return index
    .filter((entry) => {
      if (cat && entry.category.toLowerCase() !== cat) return false;
      if (!q) return true;
      return (
        entry.brand.toLowerCase().includes(q) ||
        entry.domain.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.styleTags.some((t) => t.toLowerCase().includes(q)) ||
        entry.fontFamilies.some((f) => f.toLowerCase().includes(q))
      );
    })
    .slice(0, limit);
}

export function matchDesignMdReferences(
  evidence: {
    readonly colors: readonly string[];
    readonly fonts: readonly string[];
    readonly hasGrid: boolean;
    readonly hasFlex: boolean;
    readonly isDarkSurface: boolean;
    readonly categoryHint?: string;
    readonly excludedIds?: readonly string[];
  },
  index: readonly DesignMdIndexEntry[] = BUNDLED_DESIGN_MD_INDEX,
): readonly DesignMdMatchResult[] {
  const excluded = new Set((evidence.excludedIds ?? []).map((id) => id.toLowerCase()));
  const obsFonts = evidence.fonts.map((f) => f.toLowerCase());
  const obsColors = evidence.colors.map((c) => c.toLowerCase());

  const scored = index
    .filter((entry) => !excluded.has(entry.id.toLowerCase()))
    .map((entry) => {
      let score = 0;
      const similarities: string[] = [];
      const differences: string[] = [];

      const refIsDark = entry.styleTags.includes('dark-mode');
      const refIsLight = entry.styleTags.includes('light-mode');
      if (evidence.isDarkSurface && refIsDark) {
        score += 30;
        similarities.push('Shared dark surface polarity');
      } else if (!evidence.isDarkSurface && refIsLight) {
        score += 30;
        similarities.push('Shared light editorial surface polarity');
      } else {
        differences.push(
          evidence.isDarkSurface
            ? `${entry.brand} reference primarily uses a light surface whereas inspected site is dark`
            : `${entry.brand} reference primarily uses a dark surface whereas inspected site is light`,
        );
      }

      const sharedFonts = entry.fontFamilies.filter((rf) =>
        obsFonts.some((of) => of.includes(rf.toLowerCase()) || rf.toLowerCase().includes(of)),
      );
      if (sharedFonts.length > 0) {
        score += 25;
        similarities.push(`Typography overlap: ${sharedFonts.join(', ')}`);
      } else if (entry.fontFamilies.length > 0) {
        differences.push(
          `Reference uses ${entry.fontFamilies.slice(0, 2).join('/')} vs observed ${evidence.fonts.slice(0, 2).join('/') || 'system default'}`,
        );
      }

      if (evidence.hasGrid && entry.layoutTraits.includes('grid')) {
        score += 15;
        similarities.push('Both use CSS Grid structural layout');
      }
      if (evidence.hasFlex && entry.layoutTraits.includes('flex')) {
        score += 10;
        similarities.push('Both use Flexbox alignment patterns');
      }

      const sharedColorCount = entry.primaryColors.filter((rc) =>
        obsColors.includes(rc.toLowerCase()),
      ).length;
      if (sharedColorCount > 0) {
        score += Math.min(20, sharedColorCount * 10);
        similarities.push(
          `Direct hex color match (${sharedColorCount} token${sharedColorCount > 1 ? 's' : ''})`,
        );
      }

      if (
        evidence.categoryHint &&
        entry.category.toLowerCase().includes(evidence.categoryHint.toLowerCase())
      ) {
        score += 15;
        similarities.push(`Category alignment (${entry.category})`);
      }

      const confidence: 'high' | 'medium' | 'low' =
        score >= 60 ? 'high' : score >= 35 ? 'medium' : 'low';

      const explanation =
        similarities.length > 0
          ? `Matched ${entry.brand} (${score}/100) based on: ${similarities.join('; ')}.`
          : `Low-confidence structural reference (${score}/100) for comparative contrast.`;

      return {
        reference: entry,
        score: Math.min(100, score),
        confidence,
        explanation,
        similarities,
        differences,
        attribution: buildDesignMdAttribution(entry, 'bundled-offline-index'),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  return scored;
}

export function buildAttributionMarkdown(matches: readonly DesignMdMatchResult[]): string {
  const lines: string[] = [
    `# Attribution & License Notice`,
    ``,
    `This package includes optional design-reference comparisons derived from the open-source **design-md** library:`,
    ``,
    `- **Source Repository:** ${DESIGN_MD_REPO}`,
    `- **License:** ${DESIGN_MD_LICENSE} (${DESIGN_MD_LICENSE_URL})`,
    `- **Scope:** Reference matches are strictly labeled \`[Reference-derived]\` and never override browser-observed DOM, CSS, or token measurements.`,
    ``,
    `## Referenced Entries`,
  ];

  if (matches.length === 0) {
    lines.push(`- No external design-md references were included in this export.`);
  } else {
    for (const m of matches) {
      lines.push(
        `- **${m.reference.brand}** (\`${m.reference.domain}\`) — Source: ${m.attribution.sourceUrl} (Retrieved: ${m.attribution.retrievedAt}, Mode: \`${m.attribution.sourceMode}\`)`,
      );
    }
  }

  return lines.join('\n');
}

export function buildEnhancedDesignMarkdown(params: {
  readonly baseDesignMarkdown: string;
  readonly snapshot?: DesignSystemSnapshot | null;
  readonly aiInterpretation?: AiInterpretationResult | null;
  readonly referenceMatches?: readonly DesignMdMatchResult[];
}): string {
  const sections: string[] = [
    params.baseDesignMarkdown.trimEnd(),
    ``,
    `---`,
    ``,
    `## Evidence Priority & Classification Legend`,
    `1. **[Observed]** Direct & repeated browser DOM/CSS/token measurements (authoritative).`,
    `2. **[Inferred]** Optional AI visual/design interpretation (non-authoritative).`,
    `3. **[Reference-derived]** Comparative patterns from \`Josephbadigar/design-md\` (CC BY 4.0 — never overrides observed values).`,
    `4. **[Unknown]** Unestablished properties or cross-origin restricted rules.`,
    ``,
    `> Motion timelines and interaction triggers are stored separately in \`motion.json\` and \`interactions.json\`.`,
  ];

  if (params.aiInterpretation) {
    sections.push(
      ``,
      `## AI Visual Interpretation [Inferred]`,
      `- **Provider:** \`${params.aiInterpretation.provider}\` (\`${params.aiInterpretation.model}\`) · Task: \`${params.aiInterpretation.task}\``,
      ``,
      params.aiInterpretation.summaryMarkdown.trim(),
    );
    if (params.aiInterpretation.unknowns.length > 0) {
      sections.push(
        ``,
        `### Unestablished Items [Unknown]`,
        ...params.aiInterpretation.unknowns.map((u) => `- ${u}`),
      );
    }
  }

  const matches = params.referenceMatches ?? [];
  if (matches.length > 0) {
    sections.push(
      ``,
      `## Matching Design References [Reference-derived · CC BY 4.0]`,
      `Source: ${DESIGN_MD_REPO} (${DESIGN_MD_LICENSE})`,
      ``,
    );
    for (const m of matches) {
      sections.push(
        `### ${m.reference.brand} (\`${m.reference.domain}\`) — Confidence: ${m.confidence} (${m.score}/100)`,
        `- **Why matched:** ${m.explanation}`,
        ...(m.similarities.length > 0 ? [`- **Similarities:** ${m.similarities.join('; ')}`] : []),
        ...(m.differences.length > 0
          ? [`- **Differences vs observed site:** ${m.differences.join('; ')}`]
          : []),
        `- **Source:** ${m.attribution.sourceUrl}`,
        ``,
      );
    }
  }

  return sections.join('\n').trimEnd() + '\n';
}
