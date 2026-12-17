// @vitest-environment node
import type { DesignSystemSnapshot, ElementInspection } from '@wis/shared-types';
import { describe, expect, it } from 'vitest';
import { generateRebuildPrompt } from '../../src/modules/design-system-engine/index.js';
import {
  detectElementVocabulary,
  detectPageSemanticAnchors,
  searchVocabulary,
  translatePlainEnglishToPrompt,
} from '../../src/modules/semantic-vocabulary/index.js';

function makeInspection(overrides?: Partial<ElementInspection>): ElementInspection {
  return {
    nodeId: 'n1',
    tagName: 'div',
    elementId: null,
    classes: [],
    selector: 'div.box',
    xpath: '/html/body/div',
    outerHTML: '<div class="box"></div>',
    outerHTMLPreview: '<div class="box"></div>',
    rect: { x: 0, y: 0, width: 200, height: 100 },
    boxModel: {
      boxSizing: 'border-box',
      content: { x: 0, y: 0, width: 200, height: 100 },
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      border: { top: 0, right: 0, bottom: 0, left: 0 },
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    },
    breadcrumbs: [],
    parent: null,
    children: [],
    isHidden: false,
    inShadowDom: false,
    inIframe: false,
    limitations: [],
    css: {
      layout: { display: 'block', position: 'static', overflow: 'visible', 'z-index': 'auto' },
      box: { 'border-radius': '0px' },
      visual: {},
      flexGrid: {},
      motion: {},
      allComputed: {},
      declaredRules: [],
      inaccessibleStylesheets: [],
    },
    ...overrides,
  };
}

describe('Semantic Vocabulary & Prompt Translator', () => {
  it('detects small interactive hit area, glassmorphism, and inset elevation without hallucinating on plain divs', () => {
    const plain = makeInspection();
    expect(detectElementVocabulary(plain)).toHaveLength(0);

    const smallGlassBtn = makeInspection({
      tagName: 'button',
      selector: 'button.slider-thumb',
      outerHTML: '<button class="slider-thumb" role="slider"></button>',
      rect: { x: 10, y: 10, width: 16, height: 16 },
      css: {
        layout: {
          display: 'inline-flex',
          position: 'relative',
          overflow: 'visible',
          'z-index': '2',
        },
        box: { 'border-radius': '999px' },
        visual: {
          'backdrop-filter': 'blur(16px)',
          'background-color': 'rgba(255, 255, 255, 0.08)',
          'box-shadow': 'inset 0 1px 0 rgba(255,255,255,0.12), 0 10px 24px rgba(0,0,0,0.4)',
          cursor: 'pointer',
        },
        flexGrid: {},
        motion: { 'transition-duration': '150ms', 'transition-property': 'transform' },
        allComputed: {},
        declaredRules: [],
        inaccessibleStylesheets: [],
      },
    });

    const detected = detectElementVocabulary(smallGlassBtn);
    const ids = detected.map((d) => d.entry.id);
    expect(ids).toContain('hit-area');
    expect(ids).toContain('glassmorphism');
    expect(ids).toContain('inner-rim-highlight');
    expect(ids).toContain('layered-elevation');
    expect(ids).toContain('pill-badge');

    const hitArea = detected.find((d) => d.entry.id === 'hit-area');
    expect(hitArea?.prompt).toContain('button.slider-thumb');
    expect(hitArea?.prompt).toContain('16×16px');
    expect(hitArea?.prompt).toContain('44×44px');
  });

  it('translates plain-English requests into precise semantic-anchor prompts grounded in context', () => {
    const tap = translatePlainEnglishToPrompt('make the thumb easier to click on mobile', {
      selector: '.slider-thumb',
      measuredSize: '16×16px',
    });
    expect(tap.matches[0]?.entry.id).toBe('hit-area');
    expect(tap.proPrompt).toContain('.slider-thumb');
    expect(tap.proPrompt).toContain('44×44px');

    const card = translatePlainEnglishToPrompt('make cards look less flat', {
      domain: 'openbot.run',
      colors: ['#1a1a1a', '#212121'],
      fonts: ['Inter'],
    });
    expect(
      card.matches.some(
        (m) => m.entry.id === 'inner-rim-highlight' || m.entry.id === 'layered-elevation',
      ),
    ).toBe(true);
    expect(card.proPrompt).toContain('#1a1a1a');
    expect(card.proPrompt).toContain('Inter');
  });

  it('searches glossary terms cleanly for command palette queries', () => {
    expect(searchVocabulary('make it glow')[0]?.entry.id).toBe('outer-glow-bloom');
    expect(searchVocabulary('loading state')[0]?.entry.id).toBe('skeleton-loader');
    expect(searchVocabulary('cut off text')[0]?.entry.id).toBe('line-clamp-truncation');
  });

  it('emits verified page semantic anchors inside generateRebuildPrompt', () => {
    const prov = { kind: 'computed-style' as const, confirmed: true, detail: '' };
    const snapshot: DesignSystemSnapshot = {
      pageTitle: 'Demo',
      pageUrl: 'https://demo.test/',
      pageDomain: 'demo.test',
      extractedAt: Date.now(),
      viewport: { width: 1440, height: 900 },
      status: 'completed',
      scannedNodes: 120,
      totalStylesheets: 2,
      inaccessibleStylesheets: [],
      isIncomplete: false,
      limitations: [],
      assessmentNote: '',
      colors: {
        tokens: [],
        clusters: [],
        gradients: [],
        bySemanticRole: {
          primary: [],
          secondary: [],
          accent: [],
          surfaceBackground: [
            {
              id: 'c1',
              hex: '#141414',
              rgb: 'rgb(20, 20, 20)',
              hsl: 'hsl(0, 0%, 8%)',
              alpha: 1,
              count: 10,
              roles: ['background'],
              semanticRole: 'surface-background',
              semanticProvenance: prov,
              extractionProvenance: prov,
              cssVarNames: [],
              similarGroupKey: 'neutral',
              sampleSelectors: ['body'],
            },
            {
              id: 'c2',
              hex: '#212121',
              rgb: 'rgb(33, 33, 33)',
              hsl: 'hsl(0, 0%, 13%)',
              alpha: 1,
              count: 8,
              roles: ['background'],
              semanticRole: 'surface-background',
              semanticProvenance: prov,
              extractionProvenance: prov,
              cssVarNames: [],
              similarGroupKey: 'neutral',
              sampleSelectors: ['.card'],
            },
          ],
          textMuted: [],
          borderStroke: [],
        },
      },
      typography: { families: [], hierarchy: [] },
      spacingLayout: {
        padding: [],
        margin: [],
        gaps: [],
        containerWidths: [],
        borderRadii: [
          {
            id: 'r1',
            value: '999px',
            normalizedPx: 999,
            count: 4,
            cssVarNames: [],
            sampleSelectors: ['button'],
            provenance: prov,
          },
        ],
        borders: [],
        shadows: [
          {
            id: 's1',
            value: 'inset 0 1px 0 #ffffff1f',
            normalizedPx: null,
            count: 3,
            cssVarNames: [],
            sampleSelectors: ['.card'],
            provenance: prov,
          },
        ],
        flexPatterns: [],
        gridPatterns: [
          {
            id: 'g1',
            kind: 'grid',
            signature: 'g',
            summary: '3 col',
            count: 2,
            sampleSelectors: [],
            provenance: prov,
          },
        ],
        hasFormalSpacingScale: true,
        spacingBaseUnitPx: 8,
        scaleAssessmentNote: '',
      },
      components: [],
      customProperties: Array.from({ length: 8 }, (_, i) => ({
        name: `--tok-${i}`,
        value: '#111',
        resolvedHex: '#111111',
        scope: ':root',
        category: 'color' as const,
        provenance: { kind: 'custom-property' as const, confirmed: true, detail: '' },
      })),
      breakpoints: [],
    };

    const anchors = detectPageSemanticAnchors(snapshot);
    expect(anchors.some((a) => a.term.includes('Semantic Design Tokens'))).toBe(true);
    expect(anchors.some((a) => a.term.includes('Inner Rim Highlight'))).toBe(true);
    expect(anchors.some((a) => a.term.includes('8pt Spacing Grid'))).toBe(true);

    const prompt = generateRebuildPrompt(snapshot);
    expect(prompt).toContain('SEMANTIC ANCHORS (verified from live DOM/CSS)');
    expect(prompt).toContain('8pt Spacing Grid');
  });
});
