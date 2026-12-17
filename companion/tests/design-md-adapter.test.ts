import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  getDesignMdReferenceDocument,
  loadDesignMdIndex,
  searchDesignMdCatalog,
} from '../src/design-md-adapter.js';
import { saveIntelligenceSnapshot } from '../src/intelligence-store.js';
import { processJsonRpcMessage } from '../src/mcp-server.js';
import { CompanionSecurityError } from '../src/security.js';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-design-md-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Phase 13 — Local-First design-md Adapter, Caching, Attribution & MCP Tools', () => {
  it('loads bundled offline index, searches references, rejects traversal IDs, and caches fetched DESIGN.md locally', async () => {
    const root = await makeTempDir();

    const offlineIdx = await loadDesignMdIndex(root, { allowNetworkFetch: false });
    expect(offlineIdx.sourceMode).toBe('bundled-offline-index');
    expect(offlineIdx.entries.length).toBeGreaterThanOrEqual(8);

    const search = await searchDesignMdCatalog(root, { query: 'linear', allowNetworkFetch: false });
    expect(search.entries.some((e) => e.id === 'linear.app')).toBe(true);

    await expect(getDesignMdReferenceDocument(root, '../etc/passwd')).rejects.toThrow(
      CompanionSecurityError,
    );

    const missing = await getDesignMdReferenceDocument(root, 'nonexistent-domain.invalid', {
      allowNetworkFetch: false,
    });
    expect(missing).toBeNull();

    // Mocked single-file GitHub raw retrieval + local disk cache verification
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve('# Linear DESIGN.md\nPrimary: #5e6ad2\nFont: Inter'),
    });
    vi.stubGlobal('fetch', fetchMock);

    const firstDoc = await getDesignMdReferenceDocument(root, 'linear.app', {
      allowNetworkFetch: true,
    });
    expect(firstDoc?.attribution.sourceMode).toBe('github-raw');
    expect(firstDoc?.attribution.license).toBe('CC-BY-4.0');
    expect(firstDoc?.markdown).toContain('#5e6ad2');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second retrieval hits local cache with 0 additional network calls
    const cachedDoc = await getDesignMdReferenceDocument(root, 'linear.app', {
      allowNetworkFetch: true,
    });
    expect(cachedDoc?.attribution.sourceMode).toBe('cached-local');
    expect(cachedDoc?.markdown).toContain('#5e6ad2');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('exposes search_design_references, get_design_reference, and get_enhanced_design_md via private stdio MCP', async () => {
    const root = await makeTempDir();

    const searchResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search_design_references', arguments: { query: 'stripe' } },
    });
    const searchJson = JSON.parse(
      (searchResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { entries: { id: string }[] };
    expect(searchJson.entries.some((e) => e.id === 'stripe.com')).toBe(true);

    const refResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'get_design_reference',
        arguments: { id: 'stripe.com', allowNetworkFetch: false },
      },
    });
    const refJson = JSON.parse(
      (refResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as { available: boolean; attribution: { license: string } };
    expect(refJson.available).toBe(true);
    expect(refJson.attribution.license).toBe('CC-BY-4.0');

    // Save a real snapshot and retrieve enhanced DESIGN.md via MCP
    await saveIntelligenceSnapshot(root, {
      schemaVersion: '1.0.0',
      id: 'snap-p13-mcp',
      createdAt: '2026-12-14T11:00:00.000Z',
      pageUrl: 'https://example.test/app',
      pageTitle: 'App',
      viewport: { width: 1440, height: 900, devicePixelRatio: 1 },
      designMarkdown: '# Observed Design System\nBackground: #08090a',
      designSystem: null,
      motion: null,
      interactions: [],
      responsive: null,
      assets: null,
      accessibility: null,
      selectedElement: null,
      technologies: [],
      screenshots: [],
      motionFrames: [],
      effectBriefs: [],
      recreationPrompt: '# Recreate App',
      missingData: [],
      limitations: [],
    });

    const enhancedResp = await processJsonRpcMessage(root, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'get_enhanced_design_md',
        arguments: { excludedReferenceIds: ['notion.so'] },
      },
    });
    const enhancedJson = JSON.parse(
      (enhancedResp as { result: { content: { text: string }[] } }).result.content[0]!.text,
    ) as {
      available: boolean;
      enhancedDesignMarkdown: string;
      attributionMarkdown: string;
      referenceMatches: { reference: { id: string } }[];
    };
    expect(enhancedJson.available).toBe(true);
    expect(enhancedJson.enhancedDesignMarkdown).toContain(
      'Evidence Priority & Classification Legend',
    );
    expect(enhancedJson.attributionMarkdown).toContain('CC-BY-4.0');
    expect(enhancedJson.referenceMatches.some((m) => m.reference.id === 'notion.so')).toBe(false);
  });
});
