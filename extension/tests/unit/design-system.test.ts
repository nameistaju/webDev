import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCssVariablesExport,
  buildW3cDtcgJsonExport,
  generateDesignMarkdown,
  scanDesignSystem,
} from '../../src/modules/design-system-engine/index.js';
import { DomNodeRegistry } from '../../src/modules/dom-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';

describe('Phase 5 Design System Intelligence Engine', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('extracts CSS vars, colors (alpha + gradients), typography hierarchy, spacing, components, breakpoints, and exports with provenance', async () => {
    document.head.innerHTML = `
      <title>Acme Studio | Design Spec</title>
      <style>
        :root {
          --brand-primary: #7c3aed;
          --surface-bg: #111827;
          --space-md: 16px;
          --unsafe-var: rgb(1, 2, 3); /* comment */ } body { color: red;
        }
        @font-face {
          font-family: "DeclaredDisplay";
          src: url("/fonts/declared-display.woff2") format("woff2");
          font-weight: 700;
        }
        .card {
          background-color: #1f2937;
          border-radius: 12px;
          padding: 16px;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
          border: 1px solid #374151;
        }
        .cta-btn {
          background-color: #7c3aed;
          color: #ffffff;
          padding: 8px 16px;
          border-radius: 8px;
        }
        .badge-pill {
          display: inline-block;
          font-size: 11px;
          border-radius: 9999px;
          background-color: rgba(124, 58, 237, 0.45);
          color: #ede9fe;
        }
        @media (min-width: 768px) {
          .grid-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
        }
        @media (max-width: 60rem) {
          .container { max-width: 960px; }
        }
      </style>
    `;

    document.body.innerHTML = `
      <header style="display: flex; justify-content: space-between; align-items: center; padding: 16px; background-color: #111827; color: #f9fafb;">
        <nav><a href="#docs">Docs</a></nav>
      </header>
      <main class="container" style="max-width: 1120px; margin: 24px auto; padding: 24px; background-image: linear-gradient(135deg, #7c3aed, #2563eb);">
        <h1 style="font-family: 'DeclaredDisplay', sans-serif; font-size: 32px; font-weight: 700; line-height: 1.2; letter-spacing: -0.02em; text-transform: uppercase; color: #ffffff;">Hero Heading</h1>
        <p style="font-family: Inter, sans-serif; font-size: 16px; font-weight: 400; line-height: 24px; color: #d1d5db;">Body description text</p>
        <small style="font-size: 12px; color: #9ca3af;">Caption copy</small>
        <div class="grid-cards" style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px;">
          <article class="card" style="background-color: #1f2937; border-radius: 12px; padding: 16px; border: 1px solid #374151; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);">
            <h2>Card One</h2>
            <p>Inside card</p>
            <span class="badge badge-pill" style="display: inline-block; font-size: 11px; border-radius: 9999px; background-color: rgba(124, 58, 237, 0.45); color: #ede9fe;">Beta</span>
            <button type="button" class="cta-btn" style="background-color: #7c3aed; color: #ffffff; padding: 8px 16px; border-radius: 8px; border: none;">Save</button>
          </article>
          <article class="card" style="background-color: #1f2937; border-radius: 12px; padding: 16px; border: 1px solid #374151; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);">
            <h2>Card Two</h2>
            <p>Second card</p>
            <button type="button" class="cta-btn" style="background-color: #7c3aed; color: #ffffff; padding: 8px 16px; border-radius: 8px; border: none;">Publish</button>
          </article>
        </div>
        <form style="display: flex; gap: 8px;">
          <input type="email" placeholder="name@example.com" style="padding: 8px; border-radius: 8px; border: 1px solid #4b5563;" />
        </form>
      </main>
      <footer style="padding: 16px; color: #9ca3af;">Footer text</footer>
      <web-inspector-studio-host data-wis-ui="true">
        <button style="background-color: #ec4899;">Extension Own Button</button>
      </web-inspector-studio-host>
    `;

    const domSnapshotBefore = document.body.innerHTML;
    const registry = new DomNodeRegistry();
    const snapshot = await scanDesignSystem(document, registry);

    // Host DOM must never be modified and extension Shadow DOM host must be excluded
    expect(document.body.innerHTML).toBe(domSnapshotBefore);
    expect(snapshot.colors.tokens.some((c) => c.hex === '#EC4899')).toBe(false);

    // Custom properties + provenance
    const brandVar = snapshot.customProperties.find((p) => p.name === '--brand-primary');
    expect(brandVar?.resolvedHex).toBe('#7C3AED');
    expect(brandVar?.provenance.kind).toBe('custom-property');
    expect(brandVar?.provenance.confirmed).toBe(true);

    // Colors: brand var linked, alpha preserved, gradient separated, inferred role flagged
    const brandColor = snapshot.colors.tokens.find((c) => c.hex === '#7C3AED');
    expect(brandColor?.cssVarNames).toContain('--brand-primary');
    expect(brandColor?.extractionProvenance.kind).toBe('custom-property');
    expect(brandColor?.semanticProvenance.kind).toBe('inferred');
    expect(brandColor?.semanticProvenance.confirmed).toBe(false);

    const alphaBadgeColor = snapshot.colors.tokens.find((c) => c.alpha < 1);
    expect(alphaBadgeColor).toBeTruthy();
    expect(alphaBadgeColor?.rgb).toContain('rgba(');
    expect(snapshot.colors.gradients.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.colors.clusters.length).toBeGreaterThanOrEqual(1);

    // Typography: declared font must not falsely report loaded when unconfirmed in JSDOM
    const declaredFam = snapshot.typography.families.find((f) => f.family === 'DeclaredDisplay');
    expect(declaredFam?.declaredInStylesheet).toBe(true);
    expect(declaredFam?.observedInComputed).toBe(true);
    expect(declaredFam?.documentFontStatus).toBe('unconfirmed');
    expect(snapshot.typography.hierarchy.some((h) => h.role === 'h1')).toBe(true);
    expect(snapshot.typography.hierarchy.some((h) => h.role === 'body')).toBe(true);

    // Spacing / Radii / Shadows / Flex & Grid + consistent 8px grid observation
    expect(snapshot.spacingLayout.padding.some((p) => p.value === '16px')).toBe(true);
    expect(snapshot.spacingLayout.gaps.some((g) => g.value === '24px')).toBe(true);
    expect(snapshot.spacingLayout.borderRadii.some((r) => r.value === '12px')).toBe(true);
    expect(snapshot.spacingLayout.shadows.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.spacingLayout.flexPatterns.length).toBeGreaterThanOrEqual(1);
    expect(snapshot.spacingLayout.gridPatterns.length).toBeGreaterThanOrEqual(1);

    // Component patterns with inspectable examples and honest disclaimer
    const btnPattern = snapshot.components.find((c) => c.kind === 'button');
    const cardPattern = snapshot.components.find((c) => c.kind === 'card');
    expect(btnPattern?.count).toBeGreaterThanOrEqual(2);
    expect(btnPattern?.examples[0]?.nodeId).toBeTruthy();
    expect(btnPattern?.provenance.kind).toBe('inferred');
    expect(btnPattern?.implementationDisclaimer).toContain('does not imply shared');
    expect(cardPattern?.count).toBeGreaterThanOrEqual(2);
    expect(snapshot.components.some((c) => c.kind === 'navigation')).toBe(true);
    expect(snapshot.components.some((c) => c.kind === 'form-control')).toBe(true);
    expect(snapshot.components.some((c) => c.kind === 'badge')).toBe(true);
    expect(snapshot.components.some((c) => c.kind === 'header')).toBe(true);
    expect(snapshot.components.some((c) => c.kind === 'footer')).toBe(true);

    // Breakpoints (@media)
    expect(snapshot.breakpoints.some((b) => b.minWidthPx === 768)).toBe(true);
    expect(snapshot.breakpoints.some((b) => b.maxWidthPx === 960)).toBe(true);

    // Markdown output: all 10 required sections + escaped pipe title
    const md = generateDesignMarkdown(snapshot);
    expect(md).toContain('# Design System Documentation — Acme Studio \\| Design Spec');
    for (let i = 1; i <= 10; i += 1) {
      expect(md).toContain(`## ${i}. `);
    }

    // CSS export strips dangerous breakout/brace injection safely
    const css = buildCssVariablesExport(snapshot);
    expect(css).toContain(':root {');
    expect(css).toContain('--brand-primary: #7c3aed;');
    expect(css).not.toContain('body { color: red');

    // W3C DTCG JSON export valid & includes provenance extensions
    const dtcg = JSON.parse(buildW3cDtcgJsonExport(snapshot)) as {
      schemaVersion: string;
      $schema: string;
      color: Record<
        string,
        { $value: string; $type: string; $extensions: Record<string, { kind: string }> }
      >;
    };
    expect(dtcg.$schema).toBe('https://tr.designtokens.org/format/');
    expect(dtcg.schemaVersion).toBe('1.0.0');
    const firstColorToken = Object.values(dtcg.color)[0]!;
    expect(firstColorToken.$type).toBe('color');
    expect(firstColorToken.$extensions['com.webinspectorstudio.provenance']?.kind).toBeTruthy();
  });

  it('refuses to invent a spacing scale on irregular values, handles CORS stylesheet failures, and enforces the 2500-node cap', async () => {
    // Irregular non-grid spacing values (7px, 11px, 19px, 23px)
    document.head.innerHTML = `
      <title>Bad \`Title\`</title>
      <link rel="stylesheet" href="/missing-404.css" />
    `;
    document.body.innerHTML = `
      <div style="padding: 7px;">A</div>
      <div style="padding: 11px;">B</div>
      <div style="padding: 19px;">C</div>
      <div style="margin-top: 23px;">D</div>
    `;

    // Simulate a restricted cross-origin stylesheet throwing SecurityError on cssRules access
    const styleEl = document.createElement('style');
    document.head.appendChild(styleEl);
    const sheet = document.styleSheets[0]!;
    Object.defineProperty(sheet, 'href', { value: 'https://cdn.example.com/blocked.css' });
    Object.defineProperty(sheet, 'cssRules', {
      get() {
        throw new DOMException('Blocked cross-origin stylesheet', 'SecurityError');
      },
    });

    // Add 2550 nodes to trigger 2,500-node cap
    const container = document.createElement('div');
    for (let i = 0; i < 2550; i += 1) {
      const span = document.createElement('span');
      container.appendChild(span);
    }
    document.body.appendChild(container);

    const registry = new DomNodeRegistry();
    const res = await scanDesignSystem(document, registry, { maxNodes: 2500 });
    expect(res.scannedNodes).toBe(2500);
    expect(res.isIncomplete).toBe(true);
    expect(res.inaccessibleStylesheets).toContain('https://cdn.example.com/blocked.css');
    expect(res.inaccessibleStylesheets.some((s) => s.includes('missing-404.css'))).toBe(true);
    expect(res.limitations.some((l) => l.includes('2500'))).toBe(true);
    expect(res.limitations.some((l) => l.includes('cross-origin'))).toBe(true);
    expect(res.spacingLayout.hasFormalSpacingScale).toBe(false);
    expect(res.spacingLayout.scaleAssessmentNote).toContain('without inventing a scale');
    expect(generateDesignMarkdown(res)).not.toContain('`Title`');
  });

  it('invalidates cached design system snapshot automatically on SPA navigation', async () => {
    document.body.innerHTML = `<main><button style="background-color: #2563eb;">Go</button></main>`;
    const facade = createInspectionService(document, window);
    try {
      await facade.scanDesignSystem();
      expect(facade.getCachedDesignSystem()).not.toBeNull();
      window.history.pushState({}, '', '/spa-next-route');
      expect(facade.getCachedDesignSystem()).toBeNull();
    } finally {
      facade.destroy();
      window.history.pushState({}, '', '/');
    }
  });
});
