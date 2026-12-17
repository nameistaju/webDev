import type { AiSlopAuditReport, AiSlopFinding } from '@wis/shared-types';
import {
  buildCssSelector,
  isExtensionOwnElement,
  type DomNodeRegistry,
} from '../dom-engine/index.js';

const MAX_SCAN_NODES = 1200;

const AI_COPY_CLICHES = [
  'unlock the power',
  'elevate your',
  'supercharge your',
  'revolutionize',
  'seamless',
  'next-generation',
  'game-changing',
  'empower your',
  'delve into',
  'transform your workflow',
] as const;

const LEADING_DECORATIVE_EMOJI_RE =
  /^[\s]*[\u{1F680}\u{2728}\u{1F525}\u{1F4A1}\u{26A1}\u{1F3AF}\u{1F48E}\u{1F916}\u{1F31F}\u{1F389}]/u;

function parsePx(raw: string): number {
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
}

function isHeavyMuddyShadow(shadow: string): boolean {
  if (!shadow || shadow === 'none') return false;
  // Exempt crisp 1px specular inner rim highlights combined with a single subtle shadow
  const layers = shadow.split(/\),\s*/);
  const outerLayers = layers.filter((layer) => !/\binset\b/i.test(layer));
  if (outerLayers.length >= 2) return true;
  // Check for oversized blur radii (>= 28px) on outer shadows
  return outerLayers.some((layer) => /\b(?:2[89]|[3-9]\d|\d{3,})px\b/.test(layer));
}

export function runAiSlopAudit(
  doc: Document,
  win: Window,
  registry: DomNodeRegistry,
): AiSlopAuditReport {
  const findings: AiSlopFinding[] = [];
  const allElements = Array.from(doc.body ? doc.body.querySelectorAll('*') : [])
    .filter((el): el is HTMLElement => el instanceof HTMLElement && !isExtensionOwnElement(el))
    .slice(0, MAX_SCAN_NODES);

  const gradientEls: HTMLElement[] = [];
  const pillEls: HTMLElement[] = [];
  const heavyShadowEls: HTMLElement[] = [];
  const oversizedSectionEls: HTMLElement[] = [];
  const buttonElements: HTMLElement[] = [];
  const fontSizes = new Set<string>();
  const fontFamilies = new Set<string>();
  const nonGridSpacings = new Set<number>();
  const buttonSignatures = new Set<string>();
  const cardParentCounts = new Map<HTMLElement, HTMLElement[]>();
  const clicheHits: { phrase: string; el: HTMLElement }[] = [];
  const emojiIconEls: HTMLElement[] = [];
  const centeredLongCopyEls: HTMLElement[] = [];
  const nestedBoxEls: HTMLElement[] = [];
  let gradientTextHeroEl: HTMLElement | null = null;

  const bodyCs = doc.body ? win.getComputedStyle(doc.body) : null;
  const bodyFontSizePx = bodyCs ? parsePx(bodyCs.fontSize) || 16 : 16;

  for (const el of allElements) {
    const cs = win.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;

    const tag = el.tagName.toLowerCase();
    const bgImg = cs.backgroundImage || '';
    if (/(?:linear|radial|conic)-gradient\(/i.test(bgImg)) {
      gradientEls.push(el);
      const bgClip =
        cs.getPropertyValue('background-clip') || cs.getPropertyValue('-webkit-background-clip');
      if ((tag === 'h1' || tag === 'h2' || tag === 'span') && bgClip.includes('text')) {
        gradientTextHeroEl = el;
      }
    }

    const radiusPx = parsePx(cs.borderRadius);
    if (radiusPx >= 999 && tag !== 'img' && tag !== 'svg') {
      pillEls.push(el);
    }

    const shadow = cs.boxShadow || 'none';
    if (isHeavyMuddyShadow(shadow)) {
      heavyShadowEls.push(el);
    }

    // Check cliché filler copy & emoji-as-icon bullets on headings/paragraphs/list items
    if (
      tag === 'h1' ||
      tag === 'h2' ||
      tag === 'h3' ||
      tag === 'p' ||
      tag === 'li' ||
      tag === 'span'
    ) {
      const ownText = (el.textContent ?? '').trim();
      if (ownText.length >= 6 && ownText.length <= 420 && el.children.length <= 2) {
        if (LEADING_DECORATIVE_EMOJI_RE.test(ownText)) {
          emojiIconEls.push(el);
        }
        const lowerText = ownText.toLowerCase();
        for (const phrase of AI_COPY_CLICHES) {
          if (lowerText.includes(phrase) && !clicheHits.some((h) => h.phrase === phrase)) {
            clicheHits.push({ phrase, el });
          }
        }
      }
      if (tag === 'p' && ownText.length >= 140 && cs.textAlign === 'center') {
        centeredLongCopyEls.push(el);
      }
    }

    // Detect nested boxitis (3+ nested bordered/rounded containers)
    if (
      (tag === 'div' || tag === 'article' || tag === 'section') &&
      radiusPx >= 8 &&
      parsePx(cs.borderTopWidth) >= 1 &&
      nestedBoxEls.length < 10
    ) {
      let ancestorBoxes = 0;
      let cursor = el.parentElement;
      for (let depth = 0; depth < 4 && cursor && cursor !== doc.body; depth += 1) {
        const pcs = win.getComputedStyle(cursor);
        if (parsePx(pcs.borderRadius) >= 8 && parsePx(pcs.borderTopWidth) >= 1) {
          ancestorBoxes += 1;
        }
        cursor = cursor.parentElement;
      }
      if (ancestorBoxes >= 2) {
        nestedBoxEls.push(el);
      }
    }

    const fsPx = Math.round(parsePx(cs.fontSize));
    if (fsPx >= 10 && fsPx <= 96 && el.textContent?.trim()) {
      fontSizes.add(`${fsPx}px`);
    }
    const primaryFont = (cs.fontFamily || '')
      .split(',')[0]
      ?.trim()
      .replace(/^["']|["']$/g, '');
    if (primaryFont) fontFamilies.add(primaryFont);

    const pt = Math.round(parsePx(cs.paddingTop));
    const pb = Math.round(parsePx(cs.paddingBottom));
    if (pt > 0 && pt % 4 !== 0 && pt < 160) nonGridSpacings.add(pt);
    if (pb > 0 && pb % 4 !== 0 && pb < 160) nonGridSpacings.add(pb);

    if (
      (tag === 'section' || tag === 'div') &&
      pt + pb >= 220 &&
      (el.textContent?.trim().length ?? 0) < 120
    ) {
      oversizedSectionEls.push(el);
    }

    if (tag === 'button' || el.getAttribute('role') === 'button') {
      buttonElements.push(el);
      buttonSignatures.add(`${cs.borderRadius}|${cs.paddingTop}|${cs.paddingLeft}`);
    }

    // Detect uniform sibling card repetition
    if (
      (tag === 'article' || tag === 'div' || tag === 'li') &&
      el.parentElement &&
      radiusPx >= 6 &&
      (shadow !== 'none' || parsePx(cs.borderTopWidth) >= 1) &&
      (el.textContent?.trim().length ?? 0) > 12
    ) {
      const list = cardParentCounts.get(el.parentElement) ?? [];
      list.push(el);
      cardParentCounts.set(el.parentElement, list);
    }
  }

  const pickMeta = (els: readonly HTMLElement[]) => {
    const sample = els.slice(0, 5);
    return {
      affectedSelectors: sample.map((e) => buildCssSelector(e)),
      affectedNodeIds: sample.map((e) => registry.getOrAssignId(e)),
    };
  };

  // 1. Objective: Weak visual hierarchy (H1 ratio vs body)
  const h1 = doc.querySelector('h1');
  if (h1 instanceof HTMLElement && !isExtensionOwnElement(h1)) {
    const h1Size = parsePx(win.getComputedStyle(h1).fontSize);
    if (h1Size > 0 && h1Size / bodyFontSizePx < 1.35) {
      findings.push({
        id: 'slop-weak-hierarchy',
        ruleId: 'weak-visual-hierarchy',
        title: 'Weak Heading-to-Body Scale Ratio',
        category: 'objective-usability',
        severity: 'medium',
        confidence: 'high',
        explanation: `Primary <h1> renders at ${Math.round(h1Size)}px versus ${Math.round(bodyFontSizePx)}px body text (${(h1Size / bodyFontSizePx).toFixed(2)}× ratio), reducing scannability.`,
        evidence: [
          `<h1> font-size: ${Math.round(h1Size)}px`,
          `<body> font-size: ${Math.round(bodyFontSizePx)}px`,
        ],
        ...pickMeta([h1]),
        suggestion:
          'Increase primary heading scale to at least 1.5×–2.2× body size or add stronger weight/spacing separation.',
      });
    }
  }

  // 2. Objective: Inconsistent typography scale / family sprawl
  if (fontSizes.size > 7 || fontFamilies.size > 3) {
    findings.push({
      id: 'slop-type-inconsistency',
      ruleId: 'inconsistent-typography',
      title: 'Fragmented Typography Scale',
      category: 'objective-usability',
      severity: 'medium',
      confidence: 'high',
      explanation: `Observed ${fontSizes.size} distinct font sizes and ${fontFamilies.size} primary font families across the scanned DOM.`,
      evidence: [
        `Font sizes (${fontSizes.size}): ${Array.from(fontSizes).slice(0, 8).join(', ')}`,
        `Families (${fontFamilies.size}): ${Array.from(fontFamilies).slice(0, 4).join(', ')}`,
      ],
      affectedSelectors: ['body'],
      affectedNodeIds: doc.body ? [registry.getOrAssignId(doc.body)] : [],
      suggestion: 'Consolidate into 1–2 font families and a 5–6 step modular type scale.',
    });
  }

  // 3. Objective: Inconsistent component styling (buttons)
  if (buttonElements.length >= 4 && buttonSignatures.size >= 4) {
    findings.push({
      id: 'slop-inconsistent-buttons',
      ruleId: 'inconsistent-component-styling',
      title: 'Inconsistent Button Radius & Padding Variants',
      category: 'objective-usability',
      severity: 'medium',
      confidence: 'high',
      explanation: `Detected ${buttonSignatures.size} different radius/padding combinations across ${buttonElements.length} button controls.`,
      evidence: Array.from(buttonSignatures)
        .slice(0, 4)
        .map((sig) => `Variant (radius|pt|pl): ${sig}`),
      ...pickMeta(buttonElements),
      suggestion:
        'Standardize buttons to 2–3 intentional size variants (sm/md/lg) with a single shared border-radius token.',
    });
  }

  // 4. Objective: Irregular spacing rhythm
  if (nonGridSpacings.size >= 6) {
    findings.push({
      id: 'slop-spacing-rhythm',
      ruleId: 'inconsistent-spacing',
      title: 'Irregular Non-Scale Vertical Spacing',
      category: 'objective-usability',
      severity: 'low',
      confidence: 'medium',
      explanation: `Observed ${nonGridSpacings.size} distinct vertical padding values off a 4px rhythm (${Array.from(nonGridSpacings).slice(0, 6).join('px, ')}px).`,
      evidence: [`Off-scale paddings: ${Array.from(nonGridSpacings).slice(0, 8).join('px, ')}px`],
      affectedSelectors: ['body'],
      affectedNodeIds: doc.body ? [registry.getOrAssignId(doc.body)] : [],
      suggestion: 'Snap section and card padding to a consistent 4px or 8px spacing token scale.',
    });
  }

  // 5. Objective: Poor information density / excessive whitespace
  if (oversizedSectionEls.length >= 2) {
    findings.push({
      id: 'slop-poor-density',
      ruleId: 'poor-information-density',
      title: 'Excessive Vertical Padding Around Sparse Copy',
      category: 'objective-usability',
      severity: 'low',
      confidence: 'medium',
      explanation: `${oversizedSectionEls.length} container(s) apply >=220px combined vertical padding around brief text, forcing unnecessary scrolling.`,
      evidence: oversizedSectionEls.slice(0, 3).map((el) => buildCssSelector(el)),
      ...pickMeta(oversizedSectionEls),
      suggestion:
        'Tighten section vertical rhythm so key actions and supporting evidence fit cleanly above the fold.',
    });
  }

  // 6. Subjective: Excessive gradients
  if (gradientEls.length >= 3) {
    findings.push({
      id: 'slop-excessive-gradients',
      ruleId: 'excessive-gradients',
      title: 'Heavy Decorative Gradient Usage',
      category: 'subjective-aesthetic',
      severity: gradientEls.length >= 6 ? 'high' : 'medium',
      confidence: 'high',
      explanation: `${gradientEls.length} visible elements use CSS gradients; overusing gradients often creates a generic AI-template aesthetic.`,
      evidence: [`${gradientEls.length} elements with CSS gradient backgrounds`],
      ...pickMeta(gradientEls),
      suggestion:
        'Reserve gradients for one focal accent or subtle surface sheen and use flat semantic surface tokens elsewhere.',
    });
  }

  // 7. Subjective: Unnecessary pill-shaped UI
  if (pillEls.length >= 6) {
    findings.push({
      id: 'slop-pill-overload',
      ruleId: 'unnecessary-pill-ui',
      title: 'Excessive Pill-Shaped Badges & Controls',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation: `${pillEls.length} elements use full pill rounding (border-radius >= 999px), which can flatten visual priority between tags and primary actions.`,
      evidence: [`${pillEls.length} pill-rounded elements detected`],
      ...pickMeta(pillEls),
      suggestion:
        'Use subtle rounded corners (6px–8px) for buttons/inputs and reserve pill shapes strictly for status chips.',
    });
  }

  // 8. Subjective: Heavy shadows
  if (heavyShadowEls.length >= 4) {
    findings.push({
      id: 'slop-heavy-shadows',
      ruleId: 'excessive-shadows',
      title: 'Heavy Multi-Layer or Oversized Box Shadows',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation: `${heavyShadowEls.length} elements apply deep or multi-layer box-shadows, creating visual muddiness.`,
      evidence: [`${heavyShadowEls.length} elements with heavy/multi-layer box-shadow`],
      ...pickMeta(heavyShadowEls),
      suggestion:
        'Prefer crisp 1px subtle borders and reserve elevation shadows for floating popovers and modals.',
    });
  }

  // 9. Subjective: Repetitive uniform card grid
  const repetitiveCardGroup = Array.from(cardParentCounts.values()).find(
    (list) => list.length >= 4,
  );
  if (repetitiveCardGroup) {
    findings.push({
      id: 'slop-repetitive-cards',
      ruleId: 'repetitive-card-layout',
      title: 'Repetitive Uniform Card Grid Pattern',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation: `Found a container with ${repetitiveCardGroup.length} identically styled sibling cards (border/shadow/radius). Uniform card grids can feel templated when content varies.`,
      evidence: [`${repetitiveCardGroup.length} sibling card elements under one container`],
      ...pickMeta(repetitiveCardGroup),
      suggestion:
        'Vary visual emphasis with a featured primary block, structured comparison table, or clean borderless editorial columns.',
    });
  }

  // 10. Subjective: Generic gradient-text hero treatment
  if (gradientTextHeroEl) {
    findings.push({
      id: 'slop-gradient-hero-text',
      ruleId: 'generic-template-hero',
      title: 'Gradient-Clipped Hero Headline Pattern',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation:
        'Detected a gradient background-clipped headline, a common boilerplate landing-page cliché that can also reduce contrast legibility.',
      evidence: [`Gradient text element: ${buildCssSelector(gradientTextHeroEl)}`],
      ...pickMeta([gradientTextHeroEl]),
      suggestion:
        'Use crisp high-contrast solid ink typography with intentional weight and tracking contrast.',
    });
  }

  // 11. Objective: Centered long-form paragraphs hurt scanline readability
  if (centeredLongCopyEls.length >= 2) {
    findings.push({
      id: 'slop-centered-wall',
      ruleId: 'poor-information-density',
      title: 'Centered Multi-Sentence Paragraphs',
      category: 'objective-usability',
      severity: 'low',
      confidence: 'high',
      explanation: `${centeredLongCopyEls.length} long paragraphs (>=140 chars) use text-align: center, forcing eyes to hunt for each new line start.`,
      evidence: centeredLongCopyEls.slice(0, 3).map((el) => buildCssSelector(el)),
      ...pickMeta(centeredLongCopyEls),
      suggestion:
        'Left-align multi-sentence body copy with a 55–70ch measure and reserve center alignment for short display headlines.',
    });
  }

  // 12. Subjective: Dense AI marketing cliché phrasing
  if (clicheHits.length >= 3) {
    findings.push({
      id: 'slop-cliche-copy',
      ruleId: 'generic-template-hero',
      title: 'Generic Boilerplate Marketing Clichés',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation: `Observed ${clicheHits.length} overused template marketing phrases (${clicheHits.map((h) => `"${h.phrase}"`).join(', ')}).`,
      evidence: clicheHits.slice(0, 4).map((h) => `Matched "${h.phrase}"`),
      ...pickMeta(clicheHits.map((h) => h.el)),
      suggestion:
        'Replace vague buzzwords with concrete product capabilities, real metrics, or specific workflow outcomes.',
    });
  }

  // 13. Subjective: Decorative emojis used as UI icons
  if (emojiIconEls.length >= 4) {
    findings.push({
      id: 'slop-emoji-icons',
      ruleId: 'generic-stock-visuals',
      title: 'Decorative Emojis Used as UI Icons',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'high',
      explanation: `Detected ${emojiIconEls.length} headings or items prefixed with decorative emojis instead of consistent vector icons.`,
      evidence: [`${emojiIconEls.length} elements prefixed with decorative emoji glyphs`],
      ...pickMeta(emojiIconEls),
      suggestion:
        'Replace raw emojis with a consistent 1.5px-stroke SVG icon set (e.g. Lucide) matching your typography weight.',
    });
  }

  // 14. Subjective: Nested bordered containers (card-in-card boxitis)
  if (nestedBoxEls.length >= 2) {
    findings.push({
      id: 'slop-nested-boxes',
      ruleId: 'excessive-borders',
      title: 'Nested Bordered Containers (Card-in-Card)',
      category: 'subjective-aesthetic',
      severity: 'low',
      confidence: 'medium',
      explanation: `${nestedBoxEls.length} containers sit 3+ levels deep inside bordered rounded cards, adding visual clutter without hierarchy.`,
      evidence: nestedBoxEls.slice(0, 3).map((el) => buildCssSelector(el)),
      ...pickMeta(nestedBoxEls),
      suggestion:
        'Flatten nested borders using stepped surface elevation or generous whitespace instead of stacking card frames.',
    });
  }

  const objectiveUsabilityCount = findings.filter(
    (f) => f.category === 'objective-usability',
  ).length;
  const subjectiveAestheticCount = findings.filter(
    (f) => f.category === 'subjective-aesthetic',
  ).length;

  return {
    url: win.location?.href || '',
    scannedAt: new Date().toISOString(),
    scannedNodes: allElements.length,
    findings,
    summary: {
      total: findings.length,
      objectiveUsabilityCount,
      subjectiveAestheticCount,
      highCount: findings.filter((f) => f.severity === 'high').length,
      mediumCount: findings.filter((f) => f.severity === 'medium').length,
      lowCount: findings.filter((f) => f.severity === 'low').length,
    },
    limitations: [
      'Heuristic audit measures observable DOM/CSS design-quality patterns — it does NOT classify whether a page was authored by a human or an AI.',
      'Subjective aesthetic findings reflect common template patterns and can be dismissed per item when intentional.',
    ],
  };
}

export function buildAntiSlopRefactorPrompt(
  report: AiSlopAuditReport,
  dismissedIds: ReadonlySet<string> = new Set(),
): string {
  const active = report.findings.filter((f) => !dismissedIds.has(f.id));
  if (active.length === 0) {
    return `No active design-quality findings on ${report.url || 'this page'}. Preserve the existing measured tokens and layout discipline.`;
  }

  const lines: string[] = [
    `Refactor the UI on ${report.url || 'this page'} to eliminate the following ${active.length} observed design-quality issues while preserving existing brand tokens and functionality:`,
    '',
  ];

  for (const [idx, finding] of active.entries()) {
    const selectors = finding.affectedSelectors.slice(0, 3).join(', ');
    lines.push(
      `${idx + 1}. **${finding.title}** [${finding.category === 'objective-usability' ? 'Objective Usability' : 'Aesthetic Craft'} · ${finding.severity}]`,
      `   - Observed: ${finding.explanation}`,
      ...(selectors ? [`   - Selectors: \`${selectors}\``] : []),
      `   - Refactor action: ${finding.suggestion}`,
    );
  }

  lines.push(
    '',
    'CONSTRAINTS',
    '- Use Semantic Design Tokens (CSS custom properties), an 8pt spacing grid, and WCAG AA color contrast (>= 4.5:1 body text).',
    '- Do NOT introduce new decorative gradients, heavy drop shadows, or emoji icons while fixing these issues.',
  );

  return lines.join('\n');
}
