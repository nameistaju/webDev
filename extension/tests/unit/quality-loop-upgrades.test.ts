import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAntiSlopRefactorPrompt,
  runAiSlopAudit,
} from '../../src/modules/ai-slop-engine/index.js';
import {
  extractMotionSystem,
  formatMotionSystemSpec,
  parseCubicBezier,
} from '../../src/modules/animation-engine/index.js';
import {
  generateDesignMarkdown,
  generateSectionRecreationPrompt,
  scanDesignSystem,
} from '../../src/modules/design-system-engine/index.js';
import { DomNodeRegistry } from '../../src/modules/dom-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';

afterEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('Quality Loop Upgrades — Motion, Section Prompt, and AI Slop', () => {
  it('extracts :hover deltas, bezier curves, scroll-driven cues, and GPU layout-thrash warnings', () => {
    const style = document.createElement('style');
    style.textContent = `
      .cta { transition: transform 180ms cubic-bezier(0.16, 1, 0.3, 1); }
      .cta:hover { transform: translateY(-2px); border-color: #a78bfa; }
      .bad-anim { transition-property: width, top; transition-duration: 300ms; }
    `;
    document.head.appendChild(style);
    document.body.innerHTML = `<section data-aos="fade-up"><button class="cta">Start</button></section>`;

    expect(parseCubicBezier('cubic-bezier(0.16, 1, 0.3, 1)')).toEqual([0.16, 1, 0.3, 1]);

    const summary = extractMotionSystem(document);
    expect(summary.hoverDeltas.some((d) => d.selector.includes('.cta:hover'))).toBe(true);
    expect(summary.layoutThrashWarnings.some((w) => w.properties.includes('width'))).toBe(true);
    expect(summary.scrollDriven.length).toBeGreaterThan(0);

    const spec = formatMotionSystemSpec(summary);
    expect(spec).toContain('INTERACTIVE STATE DELTAS');
    expect(spec).toContain('.cta:hover');
    expect(spec).toContain('MOTION PERFORMANCE WARNINGS');
  });

  it('builds a focused single-section recreation prompt with container CSS, copy, CTAs, and DO NOT rules', () => {
    document.body.innerHTML = `
      <section id="hero" style="display: grid; gap: 24px; padding: 64px; background-color: rgb(20, 20, 20);">
        <h1>Build Faster</h1>
        <p>Measured design systems in seconds.</p>
        <button>Get Started</button>
      </section>
    `;
    const service = createInspectionService(document, window);
    const hero = document.getElementById('hero') as HTMLElement;
    const nodeId = service.getRegistry().getOrAssignId(hero);
    const inspection = service.inspectNode(nodeId)!;

    const prompt = generateSectionRecreationPrompt(inspection, document);
    expect(prompt).toContain('Recreate ONLY this specific UI section');
    expect(prompt).toContain('SECTION CONTAINER CSS');
    expect(prompt).toContain('Build Faster');
    expect(prompt).toContain('Get Started');
    expect(prompt).toContain('DO NOT');
    service.destroy();
  });

  it('detects copy cliches, emoji icons, centered long copy, and exports a clean Anti-Slop Refactor Prompt without false-flagging 1px inset rim highlights', () => {
    document.body.innerHTML = `
      <main>
        <div class="rim-card" style="box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 12px rgba(0,0,0,0.3);">Clean Rim 1</div>
        <div class="rim-card" style="box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 12px rgba(0,0,0,0.3);">Clean Rim 2</div>
        <div class="rim-card" style="box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 12px rgba(0,0,0,0.3);">Clean Rim 3</div>
        <div class="rim-card" style="box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 4px 12px rgba(0,0,0,0.3);">Clean Rim 4</div>
        <h2>🚀 Unlock the power of seamless AI</h2>
        <h3>✨ Elevate your next-generation workflow</h3>
        <h3>🔥 Supercharge your team today</h3>
        <h3>⚡ Game-changing speed</h3>
        <p style="text-align: center;">This is a very long centered paragraph that stretches across multiple sentences and exceeds one hundred and forty characters so that our readability detector catches centered wall of text issues reliably.</p>
        <p style="text-align: center;">Here is a second centered multi-sentence paragraph with plenty of words exceeding one hundred and forty characters to confirm that repeated centered long body copy is reported accurately.</p>
      </main>
    `;

    const service = createInspectionService(document, window);
    const report = runAiSlopAudit(document, window, service.getRegistry());

    const ids = report.findings.map((f) => f.id);
    expect(ids).not.toContain('slop-heavy-shadows');
    expect(ids).toContain('slop-cliche-copy');
    expect(ids).toContain('slop-emoji-icons');
    expect(ids).toContain('slop-centered-wall');

    const fixPrompt = buildAntiSlopRefactorPrompt(report, new Set(['slop-centered-wall']));
    expect(fixPrompt).not.toContain('Centered Multi-Sentence Paragraphs');
    expect(fixPrompt).toContain('Generic Boilerplate Marketing Clichés');
    expect(fixPrompt).toContain('CONSTRAINTS');
    service.destroy();
  });

  it('emits Stitch-compatible YAML frontmatter, tonal naming, button variants, Motion, and measured Dos/Donts in DESIGN.md', async () => {
    const style = document.createElement('style');
    style.textContent = `
      .primary-btn { transition: transform 150ms cubic-bezier(0.25, 0.46, 0.45, 0.94); }
      .primary-btn:hover { transform: translateY(-1px); }
    `;
    document.head.appendChild(style);
    document.body.innerHTML = `
      <main style="background-color: #08090a; color: #f7f8f8; font-family: Inter, sans-serif; padding: 32px;">
        <h1 style="font-size: 44px; font-weight: 600; color: #f7f8f8;">Linear Demo</h1>
        <p style="font-size: 16px; color: #959597;">Tonal dark interface.</p>
        <div style="background-color: #1b1c1d; border-radius: 12px; padding: 16px; border: 1px solid #2d2d2f;">
          <button class="primary-btn" style="background-color: #7c3aed; color: #ffffff; border-radius: 9999px; padding: 6px 14px;">Sign up</button>
          <button style="background-color: transparent; color: #959597; border-radius: 9999px; padding: 6px 12px;">Docs</button>
        </div>
      </main>
    `;

    const registry = new DomNodeRegistry();
    const snapshot = await scanDesignSystem(document, registry);
    const md = generateDesignMarkdown(snapshot, document);

    expect(md.startsWith('---\nversion: alpha')).toBe(true);
    expect(md).toContain('theme: "dark"');
    expect(md).toContain('button-primary:');
    expect(md).toContain('button-ghost:');
    expect(md).toContain('“Sign up”');
    expect(md).toContain('“Docs”');
    expect(md).toContain('## 11. Motion & Interactive States');
    expect(md).toContain('.primary-btn:hover');
    expect(md).toContain("## 12. Do's and Don'ts");
    expect(md).toContain('#08090A');
  });
});
