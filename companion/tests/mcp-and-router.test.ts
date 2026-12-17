import type { WebsiteIntelligencePackage } from '@wis/shared-types';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  getIntelligenceRootDir,
  readIntelligenceSnapshotById,
  readLatestIntelligenceSnapshot,
  saveIntelligenceSnapshot,
} from '../src/intelligence-store.js';
import { type MCP_TOOLS, processJsonRpcMessage } from '../src/mcp-server.js';
import {
  clearGeminiProviderConfig,
  runRoutedAiInterpretation,
  testGeminiConnection,
  updateGeminiProviderConfig,
} from '../src/model-router.js';
import { CompanionSecurityError } from '../src/security.js';

const tempDirs: string[] = [];

async function makeTempRoot(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-phase12-test-'));
  tempDirs.push(dir);
  return dir;
}

function makeSnapshot(id = 'snap-alpha-01'): WebsiteIntelligencePackage {
  return {
    schemaVersion: '1.0.0',
    id,
    createdAt: '2026-12-14T10:00:00.000Z',
    pageUrl: 'https://example.test/pricing',
    pageTitle: 'Example Pricing',
    viewport: { width: 1440, height: 900, devicePixelRatio: 2 },
    designMarkdown: '# Design System\nPrimary: #6D28D9',
    designSystem: {
      pageUrl: 'https://example.test/pricing',
      pageTitle: 'Example Pricing',
      pageDomain: 'example.test',
      extractedAt: Date.now(),
      viewport: { width: 1440, height: 900 },
      status: 'completed',
      scannedNodes: 12,
      totalStylesheets: 1,
      inaccessibleStylesheets: [],
      isIncomplete: false,
      assessmentNote: 'Fixture snapshot',
      colors: {
        tokens: [],
        clusters: [],
        gradients: [],
        bySemanticRole: {
          primary: [],
          secondary: [],
          accent: [],
          surfaceBackground: [],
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
        borderRadii: [],
        borders: [],
        shadows: [],
        flexPatterns: [],
        gridPatterns: [],
        hasFormalSpacingScale: false,
        spacingBaseUnitPx: null,
        scaleAssessmentNote: 'Custom',
      },
      customProperties: [],
      breakpoints: [],
      components: [],
      limitations: [],
    },
    motion: null,
    interactions: [],
    responsive: null,
    assets: null,
    accessibility: null,
    selectedElement: null,
    technologies: [
      {
        name: 'Tailwind CSS',
        category: 'styling',
        confidence: 'high',
        evidence: ['utility classes'],
      },
    ],
    screenshots: [
      {
        id: 'shot-1',
        label: 'Desktop Viewport',
        width: 1440,
        height: 900,
        devicePixelRatio: 2,
        capturedAt: '2026-12-14T10:00:00.000Z',
        mimeType: 'image/png',
        relativePath: 'screenshots/shot-1.png',
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
    ],
    motionFrames: [],
    effectBriefs: [
      {
        id: 'eff-hover-card',
        createdAt: '2026-12-14T10:00:00.000Z',
        pageUrl: 'https://example.test/pricing',
        title: 'Card Hover Lift',
        selector: '.pricing-card',
        effectSummary: 'Observed CSS transition transform on .pricing-card',
        elementHierarchy: ['main', 'section', '.pricing-card'],
        cssEvidence: { transition: 'transform 200ms ease-out' },
        animationEvidence: [],
        triggerInfo: ['hover'],
        timingAndEasing: ['transform: 200ms ease-out'],
        requiredAssets: [],
        frames: [],
        implementationApproach: 'CSS transform transition',
        suggestedLibraries: ['Pure CSS'],
        reactGuidance: 'Use Tailwind transition-transform',
        accessibilityConsiderations: ['Respect prefers-reduced-motion'],
        responsiveNotes: ['Works across breakpoints'],
        validationChecklist: ['No layout shift'],
        antigravityPrompt: 'Implement .pricing-card hover lift using GPU transform.',
        limitations: [],
      },
    ],
    recreationPrompt: '# Recreate Example Pricing\nUse `#6D28D9`.',
    missingData: ['Motion not scanned'],
    limitations: ['Static test snapshot'],
  };
}

const origEnv = { ...process.env };

afterEach(() => {
  process.env = { ...origEnv };
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Phase 12 — Intelligence Store Security & Retention', () => {
  it('persists snapshots safely, rejects path traversal IDs, and detects tampered latest pointers', async () => {
    const root = await makeTempRoot();

    await expect(saveIntelligenceSnapshot(root, makeSnapshot('../evil'))).rejects.toThrow(
      CompanionSecurityError,
    );
    await expect(readIntelligenceSnapshotById(root, '../../etc/passwd')).rejects.toThrow(
      CompanionSecurityError,
    );

    const saved = await saveIntelligenceSnapshot(root, makeSnapshot('snap-valid-01'));
    expect(saved.snapshotDir.startsWith(root)).toBe(true);

    const latest = await readLatestIntelligenceSnapshot(root);
    expect(latest?.id).toBe('snap-valid-01');

    const byId = await readIntelligenceSnapshotById(root, 'snap-valid-01');
    expect(byId?.pageUrl).toBe('https://example.test/pricing');

    // Tamper latest.json to point outside approved directory
    const intelRoot = await getIntelligenceRootDir(root);
    await fs.writeFile(
      path.join(intelRoot, 'latest.json'),
      JSON.stringify({ id: 'evil', packagePath: path.join(root, '..', 'outside.json') }),
      'utf8',
    );
    const tampered = await readLatestIntelligenceSnapshot(root);
    expect(tampered).toBeNull();
  });
});

describe('Phase 12 — Modular AI Router (Offline Fallback, Consent & Gemini)', () => {
  it('returns deterministic offline synthesis when no cloud keys are configured', async () => {
    delete process.env['GEMINI_API_KEY'];
    delete process.env['WIS_AI_API_KEY'];

    const res = await runRoutedAiInterpretation(
      {
        task: 'reasoning',
        pageUrl: 'https://example.test',
        prompt: 'Summarize layout',
        evidenceSummary: 'Flexbox 2-col layout\nSticky nav bar',
        screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
      {
        mode: 'hybrid-balanced',
        visionProvider: 'gemini',
        reasoningProvider: 'gemini',
        promptProvider: 'gemini',
        allowScreenshotTransmission: false,
      },
    );

    expect(res.ok).toBe(true);
    expect(res.provider).toBe('offline-deterministic');
    expect(res.observedFacts).toContain('Flexbox 2-col layout');
    expect(res.unknowns.some((u) => u.includes('kept local'))).toBe(true);
  });

  it('stores, tests, and clears Google Gemini API key via local companion secret store without exposing it', async () => {
    delete process.env['GEMINI_API_KEY'];
    const baseDir = await makeTempRoot();
    const secretKey = 'AIzaSyTestFakeGeminiKey1234567890';
    const opts = { baseDir, disableOsKeychain: true };

    const saved = await updateGeminiProviderConfig(
      { apiKey: secretKey, model: 'gemini-2.5-flash' },
      opts,
    );
    expect(saved.hasApiKey).toBe(true);
    expect(saved.model).toBe('gemini-2.5-flash');
    expect(JSON.stringify(saved)).not.toContain(secretKey);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ name: 'models/gemini-2.5-flash' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const probe = await testGeminiConnection(opts);
    expect(probe.ok).toBe(true);
    expect(probe.model).toBe('gemini-2.5-flash');
    expect(JSON.stringify(probe)).not.toContain(secretKey);
    const callInit = fetchMock.mock.calls[0]?.[1] as { headers?: Record<string, string> };
    expect(callInit?.headers?.['x-goog-api-key']).toBe(secretKey);

    const cleared = await clearGeminiProviderConfig(opts);
    expect(cleared.hasApiKey).toBe(false);
  });

  it('enforces explicit screenshot consent before calling external providers and parses Gemini JSON', async () => {
    process.env['GEMINI_API_KEY'] = 'test-gemini-key-value';

    await expect(
      runRoutedAiInterpretation(
        {
          task: 'vision',
          pageUrl: 'https://example.test',
          prompt: 'Analyze screenshot',
          evidenceSummary: 'Card layout',
          screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        },
        {
          mode: 'hybrid-balanced',
          visionProvider: 'gemini',
          reasoningProvider: 'gemini',
          promptProvider: 'gemini',
          allowScreenshotTransmission: false,
        },
      ),
    ).rejects.toThrow(/explicit opt-in/i);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      observedFacts: ['Dark surface background'],
                      aiInterpretations: ['High contrast violet CTA'],
                      inferences: ['Likely SaaS pricing hero'],
                      unknowns: ['Hover states not captured'],
                      summaryMarkdown: '## Analysis\nClean dark UI.',
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
        }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const cloudRes = await runRoutedAiInterpretation(
      {
        task: 'vision',
        pageUrl: 'https://example.test',
        prompt: 'Analyze screenshot',
        evidenceSummary: 'Card layout',
        screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      },
      {
        mode: 'hybrid-balanced',
        visionProvider: 'gemini',
        reasoningProvider: 'gemini',
        promptProvider: 'gemini',
        allowScreenshotTransmission: true,
      },
    );

    expect(cloudRes.provider).toBe('gemini');
    expect(cloudRes.observedFacts).toEqual(['Dark surface background']);
    expect(cloudRes.usage?.inputTokens).toBe(120);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 12 — Private Stdio MCP Server (JSON-RPC 2.0)', () => {
  it('handles initialize, tools/list, missing snapshot state, and all 10 tools safely', async () => {
    const root = await makeTempRoot();

    const init = await processJsonRpcMessage(root, { jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect((init as { result: { protocolVersion: string } }).result.protocolVersion).toBe(
      '2024-11-05',
    );

    const listed = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    const tools = (listed as { result: { tools: typeof MCP_TOOLS } }).result.tools;
    expect(tools.map((t) => t.name)).toEqual([
      'get_current_page',
      'get_design_system',
      'get_motion_report',
      'get_effect_details',
      'generate_recreation_prompt',
      'get_visual_evidence',
      'get_asset_manifest',
      'get_element_inspection',
      'get_responsive_report',
      'export_project_context',
      'get_ai_interpretation',
      'search_design_references',
      'get_design_reference',
      'get_enhanced_design_md',
    ]);

    const beforeSave = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_current_page', arguments: {} },
    });
    const beforeText = (beforeSave as { result: { content: { text: string }[] } }).result
      .content[0]!.text;
    expect((JSON.parse(beforeText) as { available: boolean }).available).toBe(false);

    // Save snapshot & exercise all 10 tools
    await saveIntelligenceSnapshot(root, makeSnapshot('snap-mcp-01'));

    for (const toolName of [
      'get_current_page',
      'get_design_system',
      'get_motion_report',
      'get_asset_manifest',
      'get_element_inspection',
      'get_responsive_report',
    ]) {
      const resp = await processJsonRpcMessage(root, {
        jsonrpc: '2.0',
        id: toolName,
        method: 'tools/call',
        params: { name: toolName, arguments: {} },
      });
      expect((resp as { error?: unknown }).error).toBeUndefined();
    }

    const effectResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'get_effect_details', arguments: { selector: '.pricing-card' } },
    });
    const effectJson = JSON.parse(
      (effectResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { count: number };
    expect(effectJson.count).toBe(1);

    const promptResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'generate_recreation_prompt', arguments: { mode: 'effect' } },
    });
    const promptJson = JSON.parse(
      (promptResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { prompt: string };
    expect(promptJson.prompt).toContain('.pricing-card');

    // get_visual_evidence strips base64 payload and exposes safe metadata + path
    const visualResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'get_visual_evidence', arguments: {} },
    });
    const visualJson = JSON.parse(
      (visualResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { screenshots: Record<string, unknown>[] };
    expect(visualJson.screenshots[0]?.['dataUrl']).toBeUndefined();
    expect(visualJson.screenshots[0]?.['relativePath']).toBe('screenshots/shot-1.png');

    // export_project_context writes files strictly inside approved intelligence root
    const exportResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/call',
      params: { name: 'export_project_context', arguments: { folderSlug: 'my-demo-site' } },
    });
    const exportJson = JSON.parse(
      (exportResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { exported: boolean; exportDirectory: string };
    expect(exportJson.exported).toBe(true);
    expect(exportJson.exportDirectory.startsWith(root)).toBe(true);
    const md = await fs.readFile(path.join(exportJson.exportDirectory, 'DESIGN.md'), 'utf8');
    expect(md).toContain('#6D28D9');

    // Unknown method returns JSON-RPC -32601
    const unknownMethod = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 14,
      method: 'resources/unknown',
    });
    expect((unknownMethod as { error: { code: number } }).error.code).toBe(-32601);
  });
});
