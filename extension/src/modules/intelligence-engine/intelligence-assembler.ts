import type {
  A11yAuditReport,
  AiInterpretationResult,
  AiSlopAuditReport,
  AnimationScanResult,
  AssetScanResult,
  DesignMdMatchResult,
  DesignSystemSnapshot,
  EffectRecreationBrief,
  ElementInspection,
  InteractionObservation,
  MotionFrameReference,
  ResponsiveAuditResult,
  TechStackAuditReport,
  TechnologyObservation,
  WebsiteIntelligencePackage,
  WebsiteIntelligenceScreenshotRef,
} from '@wis/shared-types';
import {
  buildAttributionMarkdown,
  buildEnhancedDesignMarkdown,
  matchDesignMdReferences,
} from '@wis/shared-utils';
import { strToU8, zipSync } from 'fflate';
import { buildW3cDtcgJsonExport, generateDesignMarkdown } from '../design-system-engine/index.js';
import { buildCssSelector, isExtensionOwnElement } from '../dom-engine/index.js';
import { buildAssetsJsonExport } from '../inspection-engine/assets/index.js';
import { downloadBlob } from '../shared/download.js';

function createPackageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `intel-${crypto.randomUUID()}`;
  }
  return `intel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function extractTechnologyObservations(doc: Document): readonly TechnologyObservation[] {
  const results: TechnologyObservation[] = [];

  const root = doc.documentElement;
  const bodyHtml = doc.body;
  const scripts = Array.from(doc.querySelectorAll('script[src]')).map((s) =>
    (s.getAttribute('src') ?? '').toLowerCase(),
  );
  const links = Array.from(doc.querySelectorAll('link[href]')).map((l) =>
    (l.getAttribute('href') ?? '').toLowerCase(),
  );
  const metaGen = doc.querySelector('meta[name="generator"]')?.getAttribute('content') ?? '';

  if (doc.querySelector('#__next') || scripts.some((s) => s.includes('/_next/'))) {
    results.push({
      name: 'Next.js',
      category: 'framework',
      confidence: 'high',
      evidence: ['Found #__next root or /_next/ script bundle paths in DOM'],
    });
  } else if (doc.querySelector('[data-reactroot], #root, #app')) {
    const hasReactKey =
      bodyHtml &&
      Object.keys(bodyHtml).some((k) => k.startsWith('__react') || k.startsWith('_react'));
    if (hasReactKey || scripts.some((s) => s.includes('react'))) {
      results.push({
        name: 'React',
        category: 'framework',
        confidence: hasReactKey ? 'high' : 'medium',
        evidence: [
          hasReactKey ? 'React DOM fiber key observed' : 'React-named root/script detected',
        ],
      });
    }
  }

  if (doc.querySelector('#__nuxt') || scripts.some((s) => s.includes('/_nuxt/'))) {
    results.push({
      name: 'Nuxt',
      category: 'framework',
      confidence: 'high',
      evidence: ['Found #__nuxt container or /_nuxt/ script path'],
    });
  }

  if (metaGen) {
    results.push({
      name: metaGen.slice(0, 64),
      category: 'other',
      confidence: 'high',
      evidence: [`<meta name="generator" content="${metaGen.slice(0, 64)}">`],
    });
  }

  const allClasses = Array.from(doc.querySelectorAll('[class]'))
    .slice(0, 120)
    .map((el) => (typeof el.className === 'string' ? el.className : ''))
    .join(' ');
  const twMatches = allClasses.match(
    /\b(?:flex|grid|gap-\d+|px-\d+|py-\d+|rounded-\w+|text-\w+)\b/g,
  );
  if (twMatches && twMatches.length >= 6) {
    results.push({
      name: 'Tailwind CSS (utility pattern)',
      category: 'styling',
      confidence: 'medium',
      evidence: [`Repeated utility class patterns observed (${twMatches.slice(0, 5).join(', ')})`],
    });
  }

  const cssVarCount = root
    ? Array.from(doc.defaultView?.getComputedStyle(root) ?? []).filter((p) => p.startsWith('--'))
        .length
    : 0;
  if (cssVarCount > 0) {
    results.push({
      name: 'CSS Custom Properties',
      category: 'styling',
      confidence: 'high',
      evidence: [`${cssVarCount} custom properties visible on :root computed style`],
    });
  }

  const canvases = doc.querySelectorAll('canvas').length;
  if (canvases > 0 || scripts.some((s) => s.includes('three'))) {
    results.push({
      name: scripts.some((s) => s.includes('three')) ? 'Three.js / Canvas' : 'HTML5 Canvas',
      category: '3d-graphics',
      confidence: scripts.some((s) => s.includes('three')) ? 'medium' : 'high',
      evidence: [`${canvases} <canvas> element(s) detected in document`],
    });
  }

  if (scripts.some((s) => s.includes('gsap')) || links.some((l) => l.includes('animate'))) {
    results.push({
      name: 'External Motion Library (script/link cue)',
      category: 'motion',
      confidence: 'low',
      evidence: ['Script or stylesheet reference matching animation library naming'],
    });
  }

  return results;
}

export function extractInteractionObservations(
  doc: Document,
  motionResult: AnimationScanResult | null,
): {
  readonly observations: readonly InteractionObservation[];
  readonly limitations: readonly string[];
} {
  const limitations: string[] = [];
  const win = doc.defaultView;
  const hoverSelectors = new Set<string>();
  const focusSelectors = new Set<string>();

  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      for (const rule of Array.from(rules)) {
        if (typeof CSSStyleRule !== 'undefined' && rule instanceof CSSStyleRule) {
          const sel = rule.selectorText;
          if (sel.includes(':hover')) hoverSelectors.add(sel.split(':')[0] ?? sel);
          if (sel.includes(':focus')) focusSelectors.add(sel.split(':')[0] ?? sel);
        }
      }
    } catch {
      limitations.push(
        `Stylesheet ${sheet.href || '(inline/restricted)'} blocked cssRules inspection (CORS SecurityError).`,
      );
    }
  }

  const map = new Map<
    string,
    {
      tagName: string;
      triggers: Set<InteractionObservation['triggers'][number]>;
      transitions: Set<string>;
      animations: Set<string>;
      stickyOrFixed: boolean;
    }
  >();

  const ensureEntry = (selector: string, tagName: string) => {
    let rec = map.get(selector);
    if (!rec) {
      rec = {
        tagName,
        triggers: new Set(),
        transitions: new Set(),
        animations: new Set(),
        stickyOrFixed: false,
      };
      map.set(selector, rec);
    }
    return rec;
  };

  if (motionResult) {
    for (const entry of motionResult.entries.slice(0, 120)) {
      const rec = ensureEntry(entry.selector, entry.elementTag ?? 'unknown');
      if (entry.kind === 'css-transition') {
        rec.triggers.add('hover');
        for (const prop of entry.transitionDetails?.properties ?? []) {
          rec.transitions.add(prop);
        }
      } else {
        rec.triggers.add('load');
        rec.animations.add(entry.name);
      }
    }
  }

  const interactiveEls = Array.from(
    doc.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [tabindex]'),
  ).slice(0, 80);

  for (const el of interactiveEls) {
    if (isExtensionOwnElement(el)) continue;
    const selector = buildCssSelector(el);
    const rec = ensureEntry(selector, el.tagName.toLowerCase());
    if (win) {
      const cs = win.getComputedStyle(el);
      if (cs.position === 'sticky' || cs.position === 'fixed') {
        rec.stickyOrFixed = true;
        rec.triggers.add('scroll');
      }
      if (
        cs.transitionProperty &&
        cs.transitionProperty !== 'none' &&
        cs.transitionDuration !== '0s'
      ) {
        rec.transitions.add(cs.transitionProperty);
      }
    }
    for (const hSel of hoverSelectors) {
      try {
        if (hSel && el.matches(hSel)) rec.triggers.add('hover');
      } catch {
        // Ignore complex selectors
      }
    }
    for (const fSel of focusSelectors) {
      try {
        if (fSel && el.matches(fSel)) rec.triggers.add('focus');
      } catch {
        // Ignore complex selectors
      }
    }
    if (rec.triggers.size === 0) rec.triggers.add('click');
  }

  const observations: InteractionObservation[] = Array.from(map.entries())
    .slice(0, 100)
    .map(([selector, rec]) => ({
      selector,
      tagName: rec.tagName,
      triggers: Array.from(rec.triggers),
      observedTransitionProperties: Array.from(rec.transitions),
      observedAnimationNames: Array.from(rec.animations),
      hasStickyOrFixed: rec.stickyOrFixed,
      provenance: {
        source: 'DOM + CSSOM + Web Animations API',
        confidence: 'observed',
        limitations: [
          'JavaScript event handlers (e.g., scroll/pointer listeners) cannot be enumerated cleanly from CSS/DOM alone.',
        ],
      },
    }));

  return {
    observations,
    limitations: Array.from(new Set(limitations)),
  };
}

export function buildEffectRecreationBrief(params: {
  readonly doc: Document;
  readonly inspection: ElementInspection;
  readonly motionResult: AnimationScanResult | null;
  readonly frames?: readonly MotionFrameReference[];
  readonly targetUrl?: string;
}): EffectRecreationBrief {
  const { doc, inspection, motionResult, frames = [] } = params;
  const pageUrl = params.targetUrl ?? (doc.location?.href || '');
  const matchingAnimations =
    motionResult?.entries.filter(
      (e) =>
        e.selector === inspection.selector ||
        e.nodeId === inspection.nodeId ||
        e.selector.includes(inspection.tagName),
    ) ?? [];

  const relevantCssKeys = [
    'display',
    'position',
    'transform',
    'opacity',
    'transition',
    'transition-property',
    'transition-duration',
    'transition-timing-function',
    'animation',
    'animation-name',
    'animation-duration',
    'clip-path',
    'filter',
    'backdrop-filter',
    'background',
    'background-image',
    'box-shadow',
    'border-radius',
    'will-change',
  ];

  const cssEvidence: Record<string, string> = {};
  for (const prop of relevantCssKeys) {
    const val = inspection.css.allComputed[prop];
    if (val && val !== 'none' && val !== 'normal' && val !== 'auto') {
      cssEvidence[prop] = val;
    }
  }

  const triggers: string[] = [];
  if (matchingAnimations.some((a) => a.kind === 'css-transition')) {
    triggers.push(
      'CSS transition detected (commonly triggered by :hover, :focus, or state class toggle)',
    );
  }
  if (matchingAnimations.some((a) => a.kind === 'css-animation')) {
    triggers.push('CSS keyframe animation detected (runs on mount/class application)');
  }
  if (matchingAnimations.some((a) => a.kind === 'web-animation')) {
    triggers.push('Web Animations API instance observed via document.getAnimations()');
  }
  if (cssEvidence['position'] === 'sticky' || cssEvidence['position'] === 'fixed') {
    triggers.push(`Scroll-linked layout behavior (position: ${cssEvidence['position']})`);
  }
  if (triggers.length === 0) {
    triggers.push(
      'No active CSS keyframe/WAAPI runtime observed at idle; interaction may rely on JS/hover triggers',
    );
  }

  const timingAndEasing = matchingAnimations
    .slice(0, 6)
    .map(
      (a) =>
        `${a.name} (${a.kind}): duration=${a.durationMs ?? 'unknown'}ms, delay=${a.delayMs}ms, easing=${a.easing}, iterations=${a.iterations}`,
    );

  const hierarchy = inspection.breadcrumbs.map((b) => b.label);

  const suggestedLibraries: string[] = [];
  if (cssEvidence['transform'] || matchingAnimations.length > 0) {
    suggestedLibraries.push(
      'Pure CSS / @keyframes (sufficient if effect uses transform/opacity only)',
    );
  }
  if (inspection.tagName === 'canvas') {
    suggestedLibraries.push(
      'Three.js or WebGL shader runtime (when replicating custom 3D canvas geometry)',
    );
  }

  const antigravityPrompt = [
    `# Recreate Effect Brief — ${inspection.tagName} (${inspection.selector})`,
    `Reference URL: ${pageUrl}`,
    ``,
    `## Observed Facts`,
    `- Target Element: \`${inspection.selector}\` (${Math.round(inspection.rect.width)}×${Math.round(inspection.rect.height)}px)`,
    `- DOM Path: ${hierarchy.join(' > ') || inspection.tagName}`,
    `- Key Styles: ${
      Object.entries(cssEvidence)
        .map(([k, v]) => `\`${k}: ${v}\``)
        .join('; ') || 'No non-default visual/transform properties recorded'
    }`,
    `- Motion Evidence: ${timingAndEasing.join(' | ') || 'None actively running at scan time'}`,
    `- Captured States: ${frames.length} frame(s)`,
    ``,
    `## Implementation Instructions for Antigravity`,
    `1. Recreate the visual composition and layout using semantic React + TypeScript + Tailwind/CSS variables.`,
    `2. Implement smooth GPU-composited motion (\`transform\`, \`opacity\`) matching the observed timing/easing above.`,
    `3. Honor \`@media (prefers-reduced-motion: reduce)\` by disabling non-essential motion.`,
    `4. Do NOT fabricate proprietary JS event logic that was not observed; note any unknown triggers clearly.`,
  ].join('\n');

  return {
    id: `eff-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    pageUrl,
    title: `${inspection.tagName} Effect Brief`,
    selector: inspection.selector,
    effectSummary:
      matchingAnimations.length > 0
        ? `Observed ${matchingAnimations.length} CSS/WAAPI motion entry(s) on ${inspection.selector}`
        : `Static/CSS-state inspection of ${inspection.selector} (${Object.keys(cssEvidence).length} active properties)`,
    elementHierarchy: hierarchy,
    cssEvidence,
    animationEvidence: matchingAnimations,
    triggerInfo: triggers,
    timingAndEasing,
    requiredAssets: [],
    frames,
    implementationApproach:
      matchingAnimations.length > 0
        ? 'Reproduce using CSS @keyframes/transitions or WAAPI matching observed timing curves and transform/opacity states.'
        : 'Capture hover/scroll interaction frames before implementation if this element animates via JavaScript.',
    suggestedLibraries,
    reactGuidance:
      'Isolate effect inside a dedicated React component using CSS Modules or Tailwind utilities and clean up any IntersectionObserver/rAF listeners on unmount.',
    accessibilityConsiderations: [
      'Wrap animations inside `@media (prefers-reduced-motion: reduce)` fallback.',
      'Ensure focus-visible outline and sufficient contrast are preserved across states.',
    ],
    responsiveNotes: [
      `Captured at ${Math.round(inspection.rect.width)}×${Math.round(inspection.rect.height)}px; verify wrapping and transform overflow on 375px viewports.`,
    ],
    validationChecklist: [
      'Visual layout and typography match captured reference screenshot.',
      'Timing and easing feel consistent without blocking main-thread rendering.',
      'Reduced-motion preference disables distracting motion.',
    ],
    antigravityPrompt,
    limitations: [
      'JavaScript event listeners attached via frameworks (GSAP/Framer Motion closures) are not directly readable from DOM/CSSOM.',
    ],
  };
}

export function buildWebsiteRecreationPrompt(params: {
  readonly pageUrl: string;
  readonly pageTitle: string;
  readonly designMarkdown: string;
  readonly designSystem: DesignSystemSnapshot | null;
  readonly motion: AnimationScanResult | null;
  readonly responsive: ResponsiveAuditResult | null;
  readonly assets: AssetScanResult | null;
  readonly technologies: readonly TechnologyObservation[];
  readonly missingData: readonly string[];
}): string {
  const topColors =
    params.designSystem?.colors.tokens
      .slice(0, 8)
      .map((c) => `\`${c.hex}\` (${c.roles.join('/')})`)
      .join(', ') ?? 'Not extracted';
  const topFonts =
    params.designSystem?.typography.families
      .slice(0, 4)
      .map((f) => `\`${f.family}\``)
      .join(', ') ?? 'Not extracted';
  const techList =
    params.technologies.map((t) => `${t.name} [${t.confidence}]`).join(', ') || 'None confirmed';

  return [
    `# Recreate Website Implementation Brief`,
    `**Target Reference:** ${params.pageTitle || params.pageUrl} (${params.pageUrl})`,
    ``,
    `## 1. Confirmed Observed Evidence`,
    `- **Color Tokens:** ${topColors}`,
    `- **Typography Families:** ${topFonts}`,
    `- **Detected Stack Cues:** ${techList}`,
    `- **Motion & Transitions:** ${params.motion ? `${params.motion.summary.cssAnimations} CSS anim, ${params.motion.summary.webAnimations} WAAPI, ${params.motion.summary.activeCssTransitions} active transitions` : 'Not scanned'}`,
    `- **Assets Discovered:** ${params.assets ? `${params.assets.assets.length} assets across accessible DOM/CSS` : 'Not scanned'}`,
    `- **Responsive Observations:** ${params.responsive ? `Tested ${params.responsive.preset.name} (${params.responsive.measuredWidth}×${params.responsive.measuredHeight}px), ${params.responsive.issues.length} issue(s)` : 'Not audited'}`,
    ``,
    `## 2. Architecture & Build Instructions for Antigravity`,
    `1. Create a clean React + TypeScript + Vite project with CSS custom properties matching \`design-tokens.json\`.`,
    `2. Follow the detailed visual and layout notes in \`DESIGN.md\`.`,
    `3. Use downloaded local assets from \`assets.json\` rather than fragile hotlinks where permitted.`,
    `4. Replicate motion and interaction transitions in \`motion.json\` and \`interactions.json\` with reduced-motion fallbacks.`,
    `5. Validate visually against screenshots in \`screenshots/\`.`,
    ``,
    `## 3. Known Gaps & Unknowns (Do Not Fabricate)`,
    params.missingData.length > 0
      ? params.missingData.map((m) => `- ${m}`).join('\n')
      : '- All requested core sections populated cleanly from browser evidence.',
  ].join('\n');
}

export function assembleWebsiteIntelligencePackage(input: {
  readonly doc: Document;
  readonly win: Window;
  readonly designSystem: DesignSystemSnapshot | null;
  readonly motion: AnimationScanResult | null;
  readonly assets: AssetScanResult | null;
  readonly responsive: ResponsiveAuditResult | null;
  readonly accessibility: A11yAuditReport | null;
  readonly selectedElement: ElementInspection | null;
  readonly screenshots?: readonly WebsiteIntelligenceScreenshotRef[];
  readonly motionFrames?: readonly MotionFrameReference[];
  readonly effectBriefs?: readonly EffectRecreationBrief[];
  readonly referenceMatches?: readonly DesignMdMatchResult[];
  readonly aiInterpretation?: AiInterpretationResult | null;
  readonly techStackReport?: TechStackAuditReport | null;
  readonly aiSlopReport?: AiSlopAuditReport | null;
}): WebsiteIntelligencePackage {
  const pageUrl = input.win.location?.href || input.doc.URL || '';
  const pageTitle = input.doc.title || pageUrl;
  const baseDesignMarkdown = input.designSystem
    ? generateDesignMarkdown(input.designSystem)
    : `# Design System\n\nNo Design System scan was attached for ${pageUrl}.\n`;

  const observedColors = input.designSystem?.colors.tokens.slice(0, 12).map((c) => c.hex) ?? [];
  const observedFonts = input.designSystem?.typography.families.map((f) => f.family) ?? [];
  const referenceMatches =
    input.referenceMatches ??
    (input.designSystem
      ? matchDesignMdReferences({
          colors: observedColors,
          fonts: observedFonts,
          hasGrid: input.designSystem.spacingLayout.gridPatterns.length > 0,
          hasFlex: input.designSystem.spacingLayout.flexPatterns.length > 0,
          isDarkSurface: observedColors.some((c) => /^#0[0-9a-f]|^#1[0-9a-f]/i.test(c)),
        })
      : []);

  const designMarkdown = buildEnhancedDesignMarkdown({
    baseDesignMarkdown,
    snapshot: input.designSystem,
    aiInterpretation: input.aiInterpretation ?? null,
    referenceMatches,
  });

  const technologies = extractTechnologyObservations(input.doc);
  const { observations: interactions, limitations: interactionLimitations } =
    extractInteractionObservations(input.doc, input.motion);

  const missingData: string[] = [];
  if (!input.designSystem) missingData.push('Design system tokens were not extracted.');
  if (!input.motion) missingData.push('Animation & motion scan was not executed.');
  if (!input.responsive) missingData.push('Responsive audit was not executed.');
  if (!input.assets) missingData.push('Asset inventory was not scanned.');
  if (!input.accessibility) missingData.push('Accessibility audit was not executed.');
  if (!input.screenshots || input.screenshots.length === 0) {
    missingData.push('No reference screenshot captured yet.');
  }

  const limitations = Array.from(
    new Set([
      ...interactionLimitations,
      ...(input.designSystem?.limitations ?? []),
      ...(input.motion?.limitations ?? []),
      ...(input.assets?.limitations ?? []),
    ]),
  );

  const recreationPrompt = buildWebsiteRecreationPrompt({
    pageUrl,
    pageTitle,
    designMarkdown,
    designSystem: input.designSystem,
    motion: input.motion,
    responsive: input.responsive,
    assets: input.assets,
    technologies,
    missingData,
  });

  return {
    schemaVersion: '1.0.0',
    id: createPackageId(),
    createdAt: new Date().toISOString(),
    pageUrl,
    pageTitle,
    viewport: {
      width: Math.max(1, Math.round(input.win.innerWidth || 1280)),
      height: Math.max(1, Math.round(input.win.innerHeight || 800)),
      devicePixelRatio: Number((input.win.devicePixelRatio || 1).toFixed(2)),
    },
    designMarkdown,
    designSystem: input.designSystem,
    motion: input.motion,
    interactions,
    responsive: input.responsive,
    assets: input.assets,
    accessibility: input.accessibility,
    selectedElement: input.selectedElement,
    technologies,
    screenshots: input.screenshots ?? [],
    motionFrames: input.motionFrames ?? [],
    effectBriefs: input.effectBriefs ?? [],
    recreationPrompt,
    ...(input.aiInterpretation ? { aiInterpretation: input.aiInterpretation } : {}),
    ...(referenceMatches.length > 0 ? { referenceMatches } : {}),
    ...(input.techStackReport ? { techStackReport: input.techStackReport } : {}),
    ...(input.aiSlopReport ? { aiSlopReport: input.aiSlopReport } : {}),
    missingData,
    limitations,
  };
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const data = dataUrl.slice(commaIdx + 1);
  try {
    if (meta.includes(';base64')) {
      const bin = atob(data);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    }
    return strToU8(decodeURIComponent(data));
  } catch {
    return null;
  }
}

export function packageWebsiteIntelligenceFiles(
  pkg: WebsiteIntelligencePackage,
): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const prefix = 'website-intelligence';

  files[`${prefix}/DESIGN.md`] = strToU8(pkg.designMarkdown);
  files[`${prefix}/design-tokens.json`] = strToU8(
    pkg.designSystem
      ? buildW3cDtcgJsonExport(pkg.designSystem)
      : JSON.stringify(
          { note: 'Design system not scanned', limitations: pkg.limitations },
          null,
          2,
        ),
  );
  files[`${prefix}/motion.json`] = strToU8(
    JSON.stringify(pkg.motion ?? { note: 'Motion not scanned' }, null, 2),
  );
  files[`${prefix}/interactions.json`] = strToU8(JSON.stringify(pkg.interactions, null, 2));
  files[`${prefix}/responsive.json`] = strToU8(
    JSON.stringify(pkg.responsive ?? { note: 'Responsive audit not run' }, null, 2),
  );
  files[`${prefix}/assets.json`] = strToU8(
    pkg.assets
      ? buildAssetsJsonExport(pkg.assets)
      : JSON.stringify({ note: 'Assets not scanned' }, null, 2),
  );
  files[`${prefix}/technology-report.json`] = strToU8(
    JSON.stringify(pkg.techStackReport ?? pkg.technologies, null, 2),
  );
  files[`${prefix}/accessibility-report.json`] = strToU8(
    JSON.stringify(pkg.accessibility ?? { note: 'Accessibility audit not run' }, null, 2),
  );
  if (pkg.referenceMatches && pkg.referenceMatches.length > 0) {
    files[`${prefix}/reference-matches.json`] = strToU8(
      JSON.stringify(pkg.referenceMatches, null, 2),
    );
    files[`${prefix}/ATTRIBUTION.md`] = strToU8(buildAttributionMarkdown(pkg.referenceMatches));
  }
  if (pkg.aiSlopReport) {
    files[`${prefix}/evidence/ai-slop-report.json`] = strToU8(
      JSON.stringify(pkg.aiSlopReport, null, 2),
    );
  }
  files[`${prefix}/recreation-prompt.md`] = strToU8(pkg.recreationPrompt);
  files[`${prefix}/evidence/element-inspection.json`] = strToU8(
    JSON.stringify(pkg.selectedElement ?? { note: 'No element inspected' }, null, 2),
  );
  files[`${prefix}/evidence/effect-briefs.json`] = strToU8(
    JSON.stringify(pkg.effectBriefs, null, 2),
  );
  files[`${prefix}/evidence/package-meta.json`] = strToU8(
    JSON.stringify(
      {
        schemaVersion: pkg.schemaVersion,
        id: pkg.id,
        createdAt: pkg.createdAt,
        pageUrl: pkg.pageUrl,
        pageTitle: pkg.pageTitle,
        viewport: pkg.viewport,
        missingData: pkg.missingData,
        limitations: pkg.limitations,
      },
      null,
      2,
    ),
  );

  for (const shot of pkg.screenshots) {
    if (shot.dataUrl) {
      const bytes = dataUrlToUint8Array(shot.dataUrl);
      if (bytes) {
        const cleanRel = shot.relativePath.replace(/^\/+/, '');
        files[`${prefix}/${cleanRel}`] = bytes;
      }
    }
  }
  files[`${prefix}/screenshots/index.json`] = strToU8(
    JSON.stringify(
      pkg.screenshots.map(({ dataUrl: _omit, ...rest }) => rest),
      null,
      2,
    ),
  );

  for (const frame of pkg.motionFrames) {
    if (frame.dataUrl) {
      const bytes = dataUrlToUint8Array(frame.dataUrl);
      if (bytes) {
        files[`${prefix}/motion-frames/${frame.id}.png`] = bytes;
      }
    }
  }
  files[`${prefix}/motion-frames/index.json`] = strToU8(
    JSON.stringify(
      pkg.motionFrames.map(({ dataUrl: _omit, ...rest }) => rest),
      null,
      2,
    ),
  );

  files[`${prefix}/README.md`] = strToU8(
    [
      `# Website Intelligence Package`,
      ``,
      `- **Page:** ${pkg.pageTitle} (${pkg.pageUrl})`,
      `- **Captured:** ${pkg.createdAt}`,
      `- **Viewport:** ${pkg.viewport.width}×${pkg.viewport.height} @ ${pkg.viewport.devicePixelRatio}x`,
      `- **Schema:** ${pkg.schemaVersion}`,
      ``,
      `Use via Antigravity MCP tools or inspect \`DESIGN.md\`, \`design-tokens.json\`, \`motion.json\`, and \`recreation-prompt.md\`.`,
    ].join('\n'),
  );

  return files;
}

export function downloadWebsiteIntelligenceZip(
  doc: Document,
  pkg: WebsiteIntelligencePackage,
  zipFilename = 'website-intelligence.zip',
): boolean {
  const entries = packageWebsiteIntelligenceFiles(pkg);
  const zipped = zipSync(entries, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  return downloadBlob(doc, zipFilename, blob, { fallbackName: 'website-intelligence.zip' });
}
