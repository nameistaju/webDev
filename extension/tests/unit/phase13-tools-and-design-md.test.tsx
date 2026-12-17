import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { strFromU8 } from 'fflate';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAiSlopAudit } from '../../src/modules/ai-slop-engine/index.js';
import {
  createArrangePreviewController,
  inspectArrangeLayout,
} from '../../src/modules/arrange-engine/index.js';
import { createEditManager, type EditManagerPort } from '../../src/modules/editing-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import {
  assembleWebsiteIntelligencePackage,
  packageWebsiteIntelligenceFiles,
} from '../../src/modules/intelligence-engine/index.js';
import {
  checkFontAvailability,
  createSwapFontPreviewController,
  detectSwapFontCandidates,
  resolveSwapFontTargets,
} from '../../src/modules/swap-font-engine/index.js';
import { runTechStackAudit } from '../../src/modules/tech-stack-engine/index.js';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let activeService: ReturnType<typeof createInspectionService> | null = null;
let activeEditManager: EditManagerPort | null = null;

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  activeEditManager?.destroy();
  activeEditManager = null;
  activeService?.destroy();
  activeService = null;
  container?.remove();
  container = null;
  document.body.innerHTML = '';
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Phase 13 — Arrange Tool Engine (Alignment, Distribution, Preview, Apply, Undo/Redo)', () => {
  it('inspects conflicts, previews reversibly, applies flex/grid styles via EditManager, and supports Undo/Redo', () => {
    document.body.innerHTML = `
      <div id="box" style="display: block; position: static;">
        <span>A</span><span>B</span>
      </div>
    `;
    const box = document.getElementById('box') as HTMLElement;
    const service = createInspectionService(document, window);
    activeService = service;
    const editManager = createEditManager(service.getRegistry(), () => {});
    activeEditManager = editManager;
    const nodeId = service.getRegistry().getOrAssignId(box);

    const snap = inspectArrangeLayout(nodeId, service.getRegistry(), window);
    expect(snap).not.toBeNull();
    expect(snap?.conflicts.some((c) => c.code === 'non-flex-grid-container')).toBe(true);
    expect(snap?.conflicts.some((c) => c.code === 'static-position-offset')).toBe(true);

    const previewCtrl = createArrangePreviewController(service.getRegistry());
    expect(previewCtrl.previewPatch(nodeId, { display: 'flex', gap: '16px' })).toBe(true);
    expect(box.style.display).toBe('flex');
    expect(box.style.gap).toBe('16px');

    previewCtrl.clearPreview();
    expect(box.style.display).toBe('block');
    expect(box.style.gap).toBe('');

    const applied = previewCtrl.applyPatch(
      nodeId,
      { display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '20px' },
      editManager,
    );
    expect(applied.ok).toBe(true);
    expect(box.style.display).toBe('flex');
    expect(box.style.justifyContent).toBe('space-between');
    expect(box.style.gap).toBe('20px');

    // Undo and redo via EditManager
    expect(editManager.undo()).toBe(true);
    expect(box.style.display).toBe('block');
    expect(editManager.redo()).toBe(true);
    expect(box.style.display).toBe('flex');
  });
});

describe('Phase 13 — Swap Font Tool Engine (Detect, Availability, Preview, Apply, Preserve Metrics, Undo)', () => {
  it('detects fonts, flags unavailable custom fonts honestly, previews, applies preserving metrics, and undoes cleanly', () => {
    document.body.innerHTML = `
      <h1 id="heading" style="font-family: Arial, sans-serif; font-weight: 700; font-size: 32px; line-height: 1.2; letter-spacing: -0.02em;">Title</h1>
    `;
    const heading = document.getElementById('heading') as HTMLElement;
    const service = createInspectionService(document, window);
    activeService = service;
    const editManager = createEditManager(service.getRegistry(), () => {});
    activeEditManager = editManager;
    const nodeId = service.getRegistry().getOrAssignId(heading);

    const detected = detectSwapFontCandidates(document, window, nodeId, service.getRegistry());
    expect(detected.candidates.length).toBeGreaterThan(3);
    expect(detected.headingFontFamily).toContain('Arial');

    const unavailableCheck = checkFontAvailability(
      document,
      'NonExistentCustomFontXYZ',
      'custom-input',
    );
    expect(unavailableCheck.status).toBe('unavailable');

    const previewCtrl = createSwapFontPreviewController(service.getRegistry());
    const targets = resolveSwapFontTargets(document, 'selected', nodeId, service.getRegistry());
    expect(previewCtrl.previewFont(targets, 'Georgia, serif')).toBe(1);
    expect(heading.style.fontFamily).toContain('Georgia');

    previewCtrl.clearPreview();
    expect(heading.style.fontFamily).toContain('Arial');

    const applied = previewCtrl.applyFont(targets, 'Georgia, serif', editManager);
    expect(applied.ok).toBe(true);
    expect(heading.style.fontFamily).toContain('Georgia');
    // Preserves weight, size, line-height, letter-spacing untouched
    expect(heading.style.fontWeight).toBe('700');
    expect(heading.style.fontSize).toBe('32px');
    expect(heading.style.lineHeight).toBe('1.2');
    expect(heading.style.letterSpacing).toBe('-0.02em');

    expect(editManager.undo()).toBe(true);
    expect(heading.style.fontFamily).toContain('Arial');
  });
});

describe('Phase 13 — AI Slop Detector & Tech Stack Detector', () => {
  it('detects objective usability vs subjective aesthetic findings and supports dismissal & optional AI critique in UI', async () => {
    document.body.innerHTML = `
      <main>
        <h1 style="font-size: 16px;">Tiny Heading</h1>
        <div style="background-image: linear-gradient(90deg, #6d28d9, #ec4899);">G1</div>
        <div style="background-image: linear-gradient(90deg, #6d28d9, #ec4899);">G2</div>
        <div style="background-image: linear-gradient(90deg, #6d28d9, #ec4899);">G3</div>
        <span style="border-radius: 9999px;">P1</span>
        <span style="border-radius: 9999px;">P2</span>
        <span style="border-radius: 9999px;">P3</span>
        <span style="border-radius: 9999px;">P4</span>
        <span style="border-radius: 9999px;">P5</span>
        <span style="border-radius: 9999px;">P6</span>
      </main>
    `;
    const service = createInspectionService(document, window);
    activeService = service;
    const editManager = createEditManager(service.getRegistry(), () => {});
    activeEditManager = editManager;

    const report = runAiSlopAudit(document, window, service.getRegistry());
    expect(report.findings.some((f) => f.category === 'objective-usability')).toBe(true);
    expect(report.findings.some((f) => f.category === 'subjective-aesthetic')).toBe(true);

    const interpretMock = vi.fn().mockResolvedValue({
      ok: true,
      provider: 'offline-deterministic',
      model: 'deterministic-v1',
      task: 'reasoning',
      durationMs: 2,
      observedFacts: ['3 gradients'],
      aiInterpretations: ['Reduce decorative gradients'],
      inferences: [],
      unknowns: [],
      summaryMarkdown: '### Critique\nUse flat surface tokens.',
    });

    const bridge: ToolbarBridge = {
      updateSettings: vi.fn((p) => Promise.resolve({ ...DEFAULT_STUDIO_SNAPSHOT.settings, ...p })),
      resetSettings: vi.fn(() => Promise.resolve(DEFAULT_STUDIO_SNAPSHOT.settings)),
      updateUiState: vi.fn((p) => Promise.resolve({ ...DEFAULT_STUDIO_SNAPSHOT.uiState, ...p })),
      interpretWithAi: interpretMock,
    };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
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

    act(() => {
      (container?.querySelector('[data-testid="wis-tool-ai-slop"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="wis-panel-ai-slop"]')).not.toBeNull();
    expect(
      container.querySelector('[data-testid="wis-slop-finding-excessive-gradients"]'),
    ).not.toBeNull();

    // Dismiss false positive
    act(() => {
      (
        container?.querySelector(
          '[data-testid="wis-slop-dismiss-excessive-gradients"]',
        ) as HTMLButtonElement
      ).click();
    });
    expect(
      container.querySelector('[data-testid="wis-slop-finding-excessive-gradients"]'),
    ).toBeNull();

    // Optional AI Critique
    await act(async () => {
      (container?.querySelector('[data-testid="wis-slop-ai-btn"]') as HTMLButtonElement).click();
      await Promise.resolve();
    });
    expect(interpretMock).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="wis-slop-ai-output"]')?.textContent).toContain(
      'flat surface tokens',
    );
  });

  it('detects confirmed frameworks conservatively and reports Unknown without false Tailwind claims on generic CSS', () => {
    // 1. Plain static HTML with generic class names -> Unknown framework, no false Tailwind claim
    document.body.innerHTML = `<div class="flex grid gap-2 card"><p>Plain HTML</p></div>`;
    const plainReport = runTechStackAudit(document, window);
    expect(
      plainReport.detections.some((d) => d.id === 'fw-unknown' && d.confidence === 'unknown'),
    ).toBe(true);
    expect(plainReport.detections.some((d) => d.id === 'css-tailwind')).toBe(false);

    // 2. Confirmed Next.js + WordPress script + GSAP + Lucide
    document.head.innerHTML = `<meta name="generator" content="WordPress 6.5" /><script src="https://cdn.example.test/_next/static/chunk.js"></script><script src="https://cdn.example.test/gsap.min.js"></script>`;
    document.body.innerHTML = `<div id="__next"><svg class="lucide"></svg></div>`;
    const richReport = runTechStackAudit(document, window);
    expect(
      richReport.detections.some((d) => d.id === 'fw-nextjs' && d.confidence === 'confirmed'),
    ).toBe(true);
    expect(
      richReport.detections.some((d) => d.id === 'cms-wordpress' && d.confidence === 'confirmed'),
    ).toBe(true);
    expect(
      richReport.detections.some((d) => d.id === 'anim-gsap' && d.confidence === 'confirmed'),
    ).toBe(true);
    expect(
      richReport.detections.some((d) => d.id === 'icons-lucide' && d.confidence === 'confirmed'),
    ).toBe(true);
  });
});

describe('Phase 13 — Enhanced DESIGN.md, Reference Matches & CC BY 4.0 Attribution Export', () => {
  it('packages reference-matches.json and ATTRIBUTION.md with CC BY 4.0 credit in website-intelligence ZIP', async () => {
    document.body.innerHTML = `<main style="background: #08090a; color: #f7f8f8; font-family: Inter, sans-serif; display: grid;"><h1>Demo</h1></main>`;
    const service = createInspectionService(document, window);
    activeService = service;
    const ds = await service.scanDesignSystem();

    const pkg = assembleWebsiteIntelligencePackage({
      doc: document,
      win: window,
      designSystem: ds,
      motion: null,
      assets: null,
      responsive: null,
      accessibility: null,
      selectedElement: null,
    });

    expect(pkg.referenceMatches && pkg.referenceMatches.length > 0).toBe(true);
    expect(pkg.designMarkdown).toContain('Evidence Priority & Classification Legend');
    expect(pkg.designMarkdown).toContain('CC BY 4.0');

    const files = packageWebsiteIntelligenceFiles(pkg);
    expect(files['website-intelligence/reference-matches.json']).toBeDefined();
    expect(files['website-intelligence/ATTRIBUTION.md']).toBeDefined();
    const attrMd = strFromU8(files['website-intelligence/ATTRIBUTION.md']!);
    expect(attrMd).toContain('https://github.com/Josephbadigar/design-md');
    expect(attrMd).toContain('CC-BY-4.0');
  });
});
