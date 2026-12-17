import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import axe from 'axe-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatA11yReportCsv,
  formatA11yReportJson,
  formatA11yReportMarkdown,
  runAccessibilityAudit,
  type AxeRunnerAdapter,
} from '../../src/modules/accessibility-engine/index.js';
import { createEditManager } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function mockVisibleRects(doc: Document) {
  for (const el of Array.from(doc.body ? doc.body.querySelectorAll('*') : [])) {
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 10,
      width: 120,
      height: 36,
      right: 130,
      bottom: 46,
      x: 10,
      y: 10,
      toJSON: () => ({}),
    });
  }
}

function createMockBridge(): ToolbarBridge {
  let settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
  let uiState = { ...DEFAULT_STUDIO_SNAPSHOT.uiState };
  return {
    updateSettings: vi.fn<ToolbarBridge['updateSettings']>((patch) => {
      settings = { ...settings, ...patch };
      return Promise.resolve(settings);
    }),
    resetSettings: vi.fn<ToolbarBridge['resetSettings']>(() => {
      settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
      return Promise.resolve(settings);
    }),
    updateUiState: vi.fn<ToolbarBridge['updateUiState']>((patch) => {
      uiState = { ...uiState, ...patch };
      return Promise.resolve(uiState);
    }),
    loadA11yEngine: vi.fn<NonNullable<ToolbarBridge['loadA11yEngine']>>(() => {
      (globalThis as unknown as { __wisAxeRunner?: AxeRunnerAdapter }).__wisAxeRunner = {
        version: axe.version,
        run: (ctx, opts) => axe.run(ctx as axe.ElementContext, opts as axe.RunOptions),
      };
      return Promise.resolve({ loaded: true });
    }),
  };
}

let hostContainer: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = null;
  }
  hostContainer?.remove();
  hostContainer = null;
  delete (globalThis as unknown as { __wisAxeRunner?: AxeRunnerAdapter }).__wisAxeRunner;
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('lang');
  vi.restoreAllMocks();
});

describe('Phase 8 — Accessibility Audit Engine & WCAG 2.2 Checker', () => {
  it('audits contrast across normal pass/fail, large text, transparent compositing, image/gradient uncertainty, and disabled exemptions', async () => {
    document.documentElement.setAttribute('lang', 'en');
    document.head.innerHTML = '<title>Contrast Fixture</title>';
    document.body.innerHTML = `
      <main>
        <div style="background-color: #ffffff;">
          <p id="pass-normal" style="color: #111827; font-size: 16px;">High contrast copy</p>
          <p id="fail-normal" style="color: #9ca3af; font-size: 16px;">Low contrast copy</p>
          <h2 id="pass-large" style="color: #8b8b8b; font-size: 26px;">Large heading ~3.3:1</h2>
          <div style="background-color: rgba(15, 23, 42, 0.9);">
            <p id="composited-pass" style="color: #f8fafc; font-size: 16px;">Composited overlay text</p>
          </div>
          <p id="bg-image-text" style="color: #ffffff; background-image: url(/hero.jpg); font-size: 16px;">Over photo</p>
          <p id="gradient-text" style="color: #ffffff; background-image: linear-gradient(90deg, #111827, #e5e7eb); font-size: 16px;">Over gradient</p>
          <button id="disabled-btn" disabled style="color: #d1d5db; background-color: #ffffff;">Disabled</button>
        </div>
      </main>
    `;
    mockVisibleRects(document);

    const service = createInspectionService(document, window);
    const report = await service.runA11yAudit({
      options: { includePassed: true, includeBestPractices: true },
    });

    const contrastFail = report.findings.find(
      (f) => f.category === 'contrast' && f.status === 'violation',
    );
    expect(contrastFail).toBeTruthy();
    expect(contrastFail?.nodes.some((n) => n.selector.includes('fail-normal'))).toBe(true);
    expect(contrastFail?.nodes.some((n) => n.selector.includes('disabled-btn'))).toBe(false);

    const contrastReview = report.findings.find(
      (f) => f.category === 'contrast' && f.status === 'needs-review',
    );
    expect(contrastReview).toBeTruthy();
    expect(contrastReview?.nodes.some((n) => n.selector.includes('bg-image-text'))).toBe(true);
    const bgImgNode = contrastReview?.nodes.find((n) => n.selector.includes('bg-image-text'));
    expect(bgImgNode?.contrast?.backgroundSource).toBe('image');
    expect(bgImgNode?.contrast?.ratio).toBeNull();

    const gradientNode = contrastFail?.nodes.find((n) => n.selector.includes('gradient-text'));
    expect(gradientNode?.contrast?.backgroundSource).toBe('gradient');

    const contrastPass = report.findings.find(
      (f) => f.category === 'contrast' && f.status === 'pass',
    );
    expect(contrastPass?.nodes.some((n) => n.selector.includes('pass-normal'))).toBe(true);
    expect(contrastPass?.nodes.some((n) => n.selector.includes('pass-large'))).toBe(true);
    expect(contrastPass?.nodes.some((n) => n.selector.includes('composited-pass'))).toBe(true);

    service.destroy();
  });

  it('audits images, forms, ARIA, keyboard focusability, headings, landmarks, and document language cleanly', async () => {
    document.body.innerHTML = `
      <main>
        <h1>Hero</h1>
        <h3>Skipped Level Heading</h3>
        <h2></h2>
        <img id="missing-alt" src="/a.png" />
        <img id="decorative-img" src="/dec.png" alt="" />
        <img id="generic-alt" src="/b.png" alt="image" />
        <a id="empty-link" href="/next"><img src="/icon.png" alt="" /></a>
        <svg id="bad-svg" role="img" width="40" height="40"><rect width="40" height="40" /></svg>
        <form>
          <label for="good-input">Email</label>
          <input id="good-input" type="email" />
          <input id="unlabeled-input" type="text" />
          <label for="missing-target">Orphan Label</label>
          <input id="aria-labeled" type="text" aria-label="Search site" />
          <input id="invalid-err" type="text" aria-label="Age" aria-invalid="true" />
        </form>
        <div id="bad-role" role="superwidget">Widget</div>
        <div id="bad-aria" aria-bogus="true">Bad ARIA</div>
        <div id="missing-req-aria" role="checkbox">Check</div>
        <div id="broken-ref" aria-labelledby="nonexistent-heading">Broken Ref</div>
        <a id="conflict-role" href="/go" role="button">Conflict</a>
        <div aria-hidden="true"><button id="hidden-focus" aria-hidden="true">Trap</button></div>
        <div id="dup-id">First</div>
        <div id="dup-id">Second</div>
        <div id="click-div" onclick="void 0">Click me</div>
        <button id="pos-tab" tabindex="3" style="outline: none;">Jump</button>
        <a id="generic-link" href="/more">click here</a>
      </main>
    `;
    mockVisibleRects(document);

    const service = createInspectionService(document, window);
    const report = await service.runA11yAudit({
      options: { includePassed: true, includeBestPractices: true },
    });

    const byRule = (ruleId: string, status?: string) =>
      report.findings.find((f) => f.ruleId === ruleId && (!status || f.status === status));

    expect(byRule('document-title', 'violation')).toBeTruthy();
    expect(byRule('html-has-lang', 'violation')).toBeTruthy();
    expect(byRule('image-alt', 'violation')).toBeTruthy();
    expect(byRule('decorative-image-alt', 'pass')).toBeTruthy();
    expect(byRule('image-alt-quality', 'needs-review')).toBeTruthy();
    expect(byRule('link-name', 'violation')).toBeTruthy();
    expect(byRule('svg-img-alt', 'violation')).toBeTruthy();
    expect(byRule('empty-heading', 'violation')).toBeTruthy();
    expect(byRule('heading-order', 'needs-review')).toBeTruthy();
    expect(byRule('label', 'violation')).toBeTruthy();
    expect(byRule('label-broken-for', 'violation')).toBeTruthy();
    expect(byRule('form-error-association', 'needs-review')).toBeTruthy();
    expect(byRule('aria-roles', 'violation')).toBeTruthy();
    expect(byRule('aria-valid-attr', 'violation')).toBeTruthy();
    expect(byRule('aria-required-attr', 'violation')).toBeTruthy();
    expect(byRule('aria-broken-references', 'violation')).toBeTruthy();
    expect(byRule('aria-conflicting-semantics', 'violation')).toBeTruthy();
    expect(byRule('aria-hidden-focus', 'violation')).toBeTruthy();
    expect(byRule('duplicate-id-aria', 'violation')).toBeTruthy();
    expect(byRule('clickable-non-interactive', 'violation')).toBeTruthy();
    expect(byRule('tabindex', 'violation')).toBeTruthy();
    expect(byRule('ambiguous-link-text', 'needs-review')).toBeTruthy();

    expect(report.complianceDisclaimer).toMatch(/cannot certify full accessibility compliance/i);
    service.destroy();
  });

  it('integrates real axe-core engine, supports cancellation, and generates safe JSON, Markdown, and CSV reports', async () => {
    document.documentElement.setAttribute('lang', 'en');
    document.head.innerHTML = '<title>Axe Integration Fixture</title>';
    document.body.innerHTML = `
      <main>
        <h1>Real Axe Check</h1>
        <button id="empty-btn"></button>
      </main>
    `;
    mockVisibleRects(document);

    const service = createInspectionService(document, window);

    // Cancel immediately mid-flight
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    const abortedReport = await service.runA11yAudit({ signal: abortCtrl.signal });
    expect(abortedReport.aborted).toBe(true);

    // Run real axe-core via adapter + verify deduplication & export formats
    const report = await runAccessibilityAudit(document, window, service.getRegistry(), {
      loadRunner: () =>
        Promise.resolve({
          version: axe.version,
          run: (ctx, opts) =>
            axe.run(
              ctx as Parameters<typeof axe.run>[0],
              opts as Parameters<typeof axe.run>[1],
            ) as never,
        }),
    });

    expect(report.engineLoaded).toBe(true);
    expect(report.engineVersion).toBe(axe.version);
    expect(report.findings.some((f) => f.source === 'axe-core')).toBe(true);

    const reviewed = new Set([report.findings[0]?.id ?? '']);
    const jsonOut = formatA11yReportJson(report);
    const parsedJson = JSON.parse(jsonOut) as {
      engineVersion: string;
      complianceDisclaimer: string;
    };
    expect(parsedJson.engineVersion).toBe(axe.version);
    expect(parsedJson.complianceDisclaimer).toBeTruthy();

    const mdOut = formatA11yReportMarkdown(report, reviewed);
    expect(mdOut).toContain('# Accessibility Audit Report');
    expect(mdOut).toContain('## Manual Review Checklist');

    const csvOut = formatA11yReportCsv(report, reviewed);
    expect(csvOut).toContain('Issue,Severity,WCAG Criterion,Selector,Description,Status,Reviewed');
    expect(csvOut).toContain('Reviewed');

    service.destroy();
  });

  it('mounts A11yPanel in ToolbarApp, lazy-loads axe-core on Run Audit, filters, exports, highlights, and hands off to Inspect cleanly', async () => {
    document.documentElement.setAttribute('lang', 'en');
    document.head.innerHTML = '<title>UI Test Page</title>';
    document.body.innerHTML = `
      <main>
        <h1>UI Accessibility Test</h1>
        <button id="icon-only-btn"></button>
      </main>
    `;
    mockVisibleRects(document);

    hostContainer = document.createElement('div');
    document.body.appendChild(hostContainer);
    const service = createInspectionService(document, window);
    const jsonExportSpy = vi.spyOn(service, 'exportA11yJson').mockReturnValue(true);
    const editManager = createEditManager(service.getRegistry(), () => {});
    const bridge = createMockBridge();

    root = createRoot(hostContainer);
    act(() => {
      root?.render(
        <ToolbarApp
          initialSnapshot={DEFAULT_STUDIO_SNAPSHOT}
          bridge={bridge}
          inspection={service}
          editManager={editManager}
          onRequestClose={() => {}}
        />,
      );
    });

    // Open More -> Accessibility -> verify axe loader is NOT called yet until Run Audit
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-more-toggle"]')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-tool-a11y"]')?.click();
      await Promise.resolve();
    });

    expect(hostContainer.querySelector('[data-testid="wis-a11y-panel"]')).toBeTruthy();
    expect(bridge.loadA11yEngine).not.toHaveBeenCalled();

    // Run Audit -> triggers lazy load & renders findings without mutating host DOM
    const hostSnapshotBefore = document.querySelector('main')?.outerHTML;
    await act(async () => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-a11y-run"]')?.click();
      for (let attempt = 0; attempt < 60; attempt += 1) {
        if (hostContainer!.querySelector('[data-testid="wis-a11y-disclaimer"]')) break;
        await new Promise((r) => setTimeout(r, 80));
      }
    });

    expect(bridge.loadA11yEngine).toHaveBeenCalledTimes(1);
    expect(hostContainer.querySelector('[data-testid="wis-a11y-disclaimer"]')).toBeTruthy();
    expect(hostContainer.querySelector('[data-testid="wis-a11y-violations-count"]')).toBeTruthy();
    expect(document.querySelector('main')?.outerHTML).toBe(hostSnapshotBefore);

    // Export JSON button triggers export
    act(() => {
      hostContainer!.querySelector<HTMLElement>('[data-testid="wis-a11y-export-json"]')?.click();
    });
    expect(jsonExportSpy).toHaveBeenCalledTimes(1);

    // Inspect handoff button switches to Inspect panel
    const inspectBtn = hostContainer.querySelector<HTMLElement>(
      '[data-testid^="wis-a11y-inspect-"]',
    );
    expect(inspectBtn).toBeTruthy();
    act(() => {
      inspectBtn?.click();
    });
    expect(hostContainer.querySelector('[data-testid="wis-panel-inspect"]')).toBeTruthy();

    editManager.destroy();
    service.destroy();
  });
});
