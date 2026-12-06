import { afterEach, describe, expect, it } from 'vitest';
import {
  extractColorTokens,
  extractGradients,
  parseCssColor,
} from '../../src/modules/css-engine/index.js';
import {
  DomNodeRegistry,
  VisibilityManager,
  buildBreadcrumbs,
  buildCssSelector,
  buildXPath,
  scanAccessibleDom,
} from '../../src/modules/dom-engine/index.js';
import {
  buildDomTreeSnapshot,
  computeRectDistance,
  extractPageColors,
  extractPageTypography,
  scanLayoutContainers,
  searchDomTree,
} from '../../src/modules/inspection-engine/index.js';

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});

describe('css-engine color utilities', () => {
  it('parses hex, rgb/rgba, hsl/hsla, and named colors accurately', () => {
    expect(parseCssColor('#3b82f6')).toMatchObject({
      r: 59,
      g: 130,
      b: 246,
      a: 1,
      hex: '#3B82F6',
      rgb: 'rgb(59, 130, 246)',
    });

    expect(parseCssColor('rgba(139, 92, 246, 0.5)')).toMatchObject({
      r: 139,
      g: 92,
      b: 246,
      a: 0.5,
      rgb: 'rgba(139, 92, 246, 0.5)',
    });

    expect(parseCssColor('hsl(0, 100%, 50%)')).toMatchObject({
      hex: '#FF0000',
      rgb: 'rgb(255, 0, 0)',
    });

    expect(parseCssColor('rebeccapurple')).toMatchObject({
      hex: '#663399',
    });
    expect(parseCssColor('transparent')?.a).toBe(0);
  });

  it('extracts gradients and embedded color tokens', () => {
    const bg = 'linear-gradient(90deg, rgb(255, 0, 0) 0%, #00ff00 100%)';
    expect(extractGradients(bg)).toEqual([bg]);
    expect(extractColorTokens(bg).map((c) => c.hex)).toEqual(['#FF0000', '#00FF00']);
  });
});

describe('dom-engine traversal, selectors, shadow DOM, and visibility', () => {
  it('builds unique selectors, XPath, and crosses open Shadow DOM boundaries', () => {
    const host = document.createElement('div');
    host.id = 'card-host';
    const shadow = host.attachShadow({ mode: 'open' });
    const btn = document.createElement('button');
    btn.className = 'primary cta';
    btn.textContent = 'Go';
    shadow.appendChild(btn);
    document.body.appendChild(host);

    const registry = new DomNodeRegistry();
    const crumbs = buildBreadcrumbs(btn, registry, document);
    expect(crumbs.some((c) => c.inShadowDom && c.label.startsWith('button.primary.cta'))).toBe(
      true,
    );
    expect(crumbs.some((c) => c.label === 'div#card-host')).toBe(true);
    expect(buildCssSelector(btn)).toContain('button.primary.cta');
    expect(buildXPath(host)).toBe('//*[@id="card-host"]');
    expect(buildXPath(btn)).toContain('/*[shadow-dom]/');
  });

  it('toggles visibility non-destructively and restores exact original inline style', () => {
    const el = document.createElement('div');
    el.style.visibility = 'visible';
    document.body.appendChild(el);

    const vis = new VisibilityManager();
    expect(vis.toggle(el)).toBe(true);
    expect(el.style.visibility).toBe('hidden');
    vis.restoreAll();
    expect(el.style.visibility).toBe('visible');
  });

  it('excludes extension host element and reports canvas and custom element limitations', () => {
    const extHost = document.createElement('web-inspector-studio-host');
    extHost.innerHTML = '<span>internal</span>';
    const canvas = document.createElement('canvas');
    const customClosed = document.createElement('x-widget');
    document.body.append(extHost, canvas, customClosed);

    const result = scanAccessibleDom(document);
    expect(
      result.nodes.some((n) => n.element.tagName.toLowerCase() === 'web-inspector-studio-host'),
    ).toBe(false);
    expect(result.limitations.some((l) => l.includes('<canvas>'))).toBe(true);
    expect(result.limitations.some((l) => l.includes('closed Shadow DOM'))).toBe(true);
  });
});

describe('inspection-engine extraction services', () => {
  it('groups identical colors, gradients, and CSS custom properties', () => {
    const style = document.createElement('style');
    style.textContent = ':root { --brand: #8b5cf6; }';
    document.head.appendChild(style);

    document.body.innerHTML = `
      <p style="color: rgb(17, 24, 39); background-color: rgb(255, 255, 255);">One</p>
      <p style="color: #111827; border: 1px solid #8b5cf6;">Two</p>
      <svg width="20" height="20"><circle fill="#8b5cf6" /></svg>
    `;

    const res = extractPageColors(document);
    const darkText = res.colors.find((c) => c.hex === '#111827');
    expect(darkText).toBeDefined();
    expect(darkText?.count).toBe(2);
    expect(darkText?.roles).toContain('text');
    expect(res.customProperties).toContainEqual({
      name: '--brand',
      value: '#8b5cf6',
      resolvedHex: '#8B5CF6',
      scope: ':root',
    });
  });

  it('extracts unique typography combinations with usage counts', () => {
    document.body.innerHTML = `
      <h1 style="font-family: Georgia; font-size: 32px; font-weight: 700; color: #111111;">Heading</h1>
      <p style="font-family: Arial; font-size: 14px; font-weight: 400; color: #222222;">Para 1</p>
      <p style="font-family: Arial; font-size: 14px; font-weight: 400; color: #222222;">Para 2</p>
    `;
    const typo = extractPageTypography(document);
    expect(typo.combinations.length).toBeGreaterThanOrEqual(2);
    const paraCombo = typo.combinations.find((c) => c.fontSize === '14px');
    expect(paraCombo?.count).toBe(2);
  });

  it('computes accurate gaps between non-overlapping and overlapping rects', () => {
    const a = { x: 10, y: 20, width: 100, height: 50 };
    const b = { x: 140, y: 90, width: 80, height: 40 };
    expect(computeRectDistance(a, b)).toMatchObject({
      horizontalGap: 30,
      verticalGap: 20,
      leftDelta: 130,
      topDelta: 70,
    });

    const overlap = { x: 50, y: 30, width: 40, height: 40 };
    expect(computeRectDistance(a, overlap)).toMatchObject({
      horizontalGap: 0,
      verticalGap: 0,
    });
  });

  it('builds DOM tree snapshot, searches by tag/id/class, and scans flex/grid containers', () => {
    document.body.innerHTML = `
      <section id="shell" class="layout-wrap" style="display: flex; flex-direction: row; gap: 12px;">
        <div class="grid-box" style="display: grid; grid-template-columns: 1fr 1fr;">
          <span class="badge">Item</span>
        </div>
      </section>
    `;

    const registry = new DomNodeRegistry();
    const vis = new VisibilityManager();
    const tree = buildDomTreeSnapshot(document, registry, vis);
    expect(tree.totalNodes).toBeGreaterThanOrEqual(5);

    const badgeSearch = searchDomTree(tree, '.badge');
    expect(badgeSearch.matchedIds.size).toBe(1);
    expect(badgeSearch.expandedIds.size).toBeGreaterThanOrEqual(2);

    const idSearch = searchDomTree(tree, '#shell');
    expect(idSearch.matchedIds.size).toBe(1);

    // Verify flex/grid detection when rect > 0 (mock bounding rects in jsdom)
    const section = document.getElementById('shell')!;
    section.getBoundingClientRect = () => new DOMRect(0, 0, 400, 100);
    const gridEl = section.querySelector('.grid-box')!;
    gridEl.getBoundingClientRect = () => new DOMRect(0, 0, 200, 80);
    const layouts = scanLayoutContainers(document, window, registry);
    expect(layouts.containers.map((c) => c.kind)).toEqual(['flex', 'grid']);
  });
});
