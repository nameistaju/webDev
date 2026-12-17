import type { WebsiteIntelligencePackage } from '@wis/shared-types';
import {
  buildAttributionMarkdown,
  buildEnhancedDesignMarkdown,
  matchDesignMdReferences,
} from '@wis/shared-utils';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { ensureCompanionRuntimeSettings } from './config.js';
import {
  getDesignMdReferenceDocument,
  loadDesignMdIndex,
  searchDesignMdCatalog,
} from './design-md-adapter.js';
import {
  getIntelligenceRootDir,
  readIntelligenceSnapshotById,
  readLatestAiInterpretation,
} from './intelligence-store.js';
import { resolveApprovedOutputDirectory } from './security.js';

export interface McpToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
    readonly additionalProperties?: boolean;
  };
}

export const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'get_current_page',
    description:
      'Get overview metadata, viewport, technology detections, and missing-data indicators for the inspected website snapshot.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string', description: 'Optional snapshot ID (defaults to latest).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_design_system',
    description:
      'Retrieve DESIGN.md, W3C colors, typography hierarchy, spacing/radii/shadows, CSS custom properties, and component patterns with provenance.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        includeMarkdown: { type: 'boolean' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_motion_report',
    description:
      'Get CSS keyframes, active vs configured transitions, Web Animations API entries, interaction triggers, reduced-motion coverage, and motion limitations.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_effect_details',
    description:
      'Get Recreate Effect briefs (hierarchy, CSS evidence, motion timings, triggers, suggested approach, React guidance) matching an effectId or CSS selector.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        effectId: { type: 'string' },
        selector: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'generate_recreation_prompt',
    description:
      'Return an Antigravity-ready recreation prompt for either the entire website (mode="website") or a specific effect (mode="effect").',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        mode: { type: 'string', enum: ['website', 'effect'] },
        selector: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_visual_evidence',
    description:
      'Return captured screenshot and motion-frame dimensions, DPR, timestamps, and relative paths.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_asset_manifest',
    description:
      'Return discovered assets (images, SVGs, fonts, video/audio, documents, 3D models) with category counts, URLs, and limitations.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        category: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_element_inspection',
    description:
      'Return detailed DOM breadcrumbs, box model, and computed/declared styles for the currently inspected element.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_responsive_report',
    description:
      'Return responsive layout audit issues (confirmed vs heuristic), active @media breakpoints, and viewport metrics.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'export_project_context',
    description:
      'Export the structured website-intelligence files (DESIGN.md, JSON tokens, motion, prompt) into the approved local export directory.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        folderSlug: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_ai_interpretation',
    description:
      'Return the latest AI visual/design interpretation (e.g. from Colab Qwen3-VL, Gemini, or offline synthesizer) with observed-vs-inferred provenance, evidence references, unknowns, and limitations. Never exposes provider credentials.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string', description: 'Optional snapshot ID (defaults to latest).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_design_references',
    description:
      'Search the local-first Josephbadigar/design-md reference catalog by keyword or category (CC BY 4.0).',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        limit: { type: 'number' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_design_reference',
    description:
      'Retrieve a cached or local-first DESIGN.md reference document with CC BY 4.0 source attribution metadata.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Reference domain/id (e.g. linear.app, stripe.com).' },
        allowNetworkFetch: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_enhanced_design_md',
    description:
      'Generate or retrieve the enhanced DESIGN.md combining browser-observed evidence, AI interpretation, and matching design-md references with strict evidence priority and CC BY 4.0 attribution.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshotId: { type: 'string' },
        excludedReferenceIds: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  },
];

function validateArgsRecord(args: unknown): Record<string, unknown> {
  if (args === undefined || args === null) return {};
  if (typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('MCP tool arguments must be a JSON object.');
  }
  return args as Record<string, unknown>;
}

function asOptionalString(value: unknown, label: string, maxLen = 160): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`Argument "${label}" must be a string.`);
  if (value.length > maxLen) throw new Error(`Argument "${label}" exceeds ${maxLen} characters.`);
  return value;
}

function missingSnapshotResponse() {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            available: false,
            message:
              'No Website Intelligence snapshot published yet. Open Web Inspector Studio in Chrome, inspect a page, and click "Publish to Antigravity MCP" in Settings / AI Intelligence.',
          },
          null,
          2,
        ),
      },
    ],
  };
}

export async function handleMcpToolCall(
  approvedRootDir: string,
  toolName: string,
  rawArgs: unknown,
): Promise<{
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly isError?: boolean;
}> {
  const args = validateArgsRecord(rawArgs);
  const snapshotId = asOptionalString(args['snapshotId'], 'snapshotId', 80);

  if (toolName === 'search_design_references') {
    const query = asOptionalString(args['query'], 'query', 120);
    const category = asOptionalString(args['category'], 'category', 60);
    const limit = typeof args['limit'] === 'number' ? args['limit'] : 15;
    const res = await searchDesignMdCatalog(approvedRootDir, {
      ...(query ? { query } : {}),
      ...(category ? { category } : {}),
      limit,
      allowNetworkFetch: false,
    });
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(res, null, 2) }],
    };
  }

  if (toolName === 'get_design_reference') {
    const refId = asOptionalString(args['id'], 'id', 80);
    if (!refId) {
      throw new Error('Argument "id" is required for get_design_reference.');
    }
    const allowNetworkFetch = args['allowNetworkFetch'] === true;
    const doc = await getDesignMdReferenceDocument(approvedRootDir, refId, { allowNetworkFetch });
    if (!doc) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(
              { available: false, message: `Design reference "${refId}" was not found.` },
              null,
              2,
            ),
          },
        ],
      };
    }
    return {
      content: [
        { type: 'text' as const, text: JSON.stringify({ available: true, ...doc }, null, 2) },
      ],
    };
  }

  if (toolName === 'get_ai_interpretation') {
    const pkg = snapshotId ? await readIntelligenceSnapshotById(approvedRootDir, snapshotId) : null;
    const latestPkg = !snapshotId
      ? await readIntelligenceSnapshotById(approvedRootDir, undefined)
      : null;
    const ai =
      pkg?.aiInterpretation ??
      latestPkg?.aiInterpretation ??
      (await readLatestAiInterpretation(approvedRootDir));
    if (!ai) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(
              {
                available: false,
                message:
                  'No AI interpretation available yet. Run "AI Recreate Briefing" in Web Inspector Studio Settings -> AI & MCP.',
              },
              null,
              2,
            ),
          },
        ],
      };
    }
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              available: true,
              provider: ai.provider,
              model: ai.model,
              task: ai.task,
              createdAt: ai.createdAt ?? null,
              pageUrl: ai.pageUrl ?? pkg?.pageUrl ?? latestPkg?.pageUrl ?? null,
              durationMs: ai.durationMs,
              observedFacts: ai.observedFacts,
              aiInterpretations: ai.aiInterpretations,
              inferences: ai.inferences,
              unknowns: ai.unknowns,
              classifiedFindings: ai.classifiedFindings ?? [],
              evidenceReferences: ai.evidenceReferences ?? [],
              summaryMarkdown: ai.summaryMarkdown,
              warning: ai.warning ?? null,
              limitations: ai.limitations ?? [
                'Browser-observed facts take precedence over AI visual interpretation.',
              ],
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  const pkg: WebsiteIntelligencePackage | null = await readIntelligenceSnapshotById(
    approvedRootDir,
    snapshotId,
  );
  if (!pkg) {
    return missingSnapshotResponse();
  }

  let result: unknown;
  switch (toolName) {
    case 'get_current_page': {
      result = {
        available: true,
        id: pkg.id,
        createdAt: pkg.createdAt,
        pageUrl: pkg.pageUrl,
        pageTitle: pkg.pageTitle,
        viewport: pkg.viewport,
        technologies: pkg.technologies,
        screenshotCount: pkg.screenshots.length,
        motionFrameCount: pkg.motionFrames.length,
        effectBriefCount: pkg.effectBriefs.length,
        hasAiInterpretation: Boolean(pkg.aiInterpretation),
        missingData: pkg.missingData,
        limitations: pkg.limitations,
      };
      break;
    }
    case 'get_design_system': {
      const includeMd = args['includeMarkdown'] !== false;
      result = {
        available: Boolean(pkg.designSystem),
        pageUrl: pkg.pageUrl,
        ...(includeMd ? { designMarkdown: pkg.designMarkdown } : {}),
        designSystem: pkg.designSystem,
        missingData: pkg.designSystem
          ? []
          : ['Design system scan not yet included in this snapshot.'],
      };
      break;
    }
    case 'get_motion_report': {
      result = {
        available: Boolean(pkg.motion),
        pageUrl: pkg.pageUrl,
        motion: pkg.motion,
        interactions: pkg.interactions,
        motionFrameCount: pkg.motionFrames.length,
        limitations: pkg.motion?.limitations ?? pkg.limitations,
      };
      break;
    }
    case 'get_effect_details': {
      const effectId = asOptionalString(args['effectId'], 'effectId', 80);
      const selector = asOptionalString(args['selector'], 'selector', 160);
      const filtered = pkg.effectBriefs.filter((b) => {
        if (effectId && b.id !== effectId) return false;
        if (selector && !b.selector.toLowerCase().includes(selector.toLowerCase())) return false;
        return true;
      });
      result = {
        available: filtered.length > 0,
        count: filtered.length,
        effectBriefs: filtered,
        limitations:
          filtered.length === 0
            ? [
                'No Recreate Effect briefs matched in this snapshot. Select an element and generate an Effect Brief inside Web Inspector Studio.',
              ]
            : [],
      };
      break;
    }
    case 'generate_recreation_prompt': {
      const mode = args['mode'] === 'effect' ? 'effect' : 'website';
      const selector = asOptionalString(args['selector'], 'selector', 160);
      if (mode === 'effect') {
        const match =
          pkg.effectBriefs.find(
            (b) => !selector || b.selector.toLowerCase().includes(selector.toLowerCase()),
          ) ?? pkg.effectBriefs[0];
        result = {
          mode: 'effect',
          available: Boolean(match),
          prompt:
            match?.antigravityPrompt ??
            'No Recreate Effect brief found in snapshot; generate one in the Studio Animation / Intelligence panel first.',
          missingData: pkg.missingData,
        };
      } else {
        result = {
          mode: 'website',
          available: true,
          prompt: pkg.recreationPrompt,
          missingData: pkg.missingData,
        };
      }
      break;
    }
    case 'get_visual_evidence': {
      result = {
        available: pkg.screenshots.length > 0 || pkg.motionFrames.length > 0,
        screenshots: pkg.screenshots.map(({ dataUrl: _omit, ...rest }) => rest),
        motionFrames: pkg.motionFrames.map(({ dataUrl: _omit, ...rest }) => rest),
      };
      break;
    }
    case 'get_asset_manifest': {
      const cat = asOptionalString(args['category'], 'category', 40);
      const filteredAssets = pkg.assets?.assets.filter((a) => !cat || a.category === cat) ?? [];
      result = {
        available: Boolean(pkg.assets),
        countsByCategory: pkg.assets?.countsByCategory ?? null,
        totalAssets: filteredAssets.length,
        assets: filteredAssets.slice(0, 120).map((a) => ({
          id: a.id,
          category: a.category,
          filename: a.filename,
          resolvedUrl: a.resolvedUrl,
          mimeType: a.mimeType,
          byteSize: a.byteSize,
          width: a.naturalDimensions?.width ?? a.renderedDimensions?.width ?? null,
          height: a.naturalDimensions?.height ?? a.renderedDimensions?.height ?? null,
          discoveryMethod: a.discoveryMethod ?? 'dom',
        })),
        limitations: pkg.assets?.limitations ?? [],
      };
      break;
    }
    case 'get_element_inspection': {
      result = {
        available: Boolean(pkg.selectedElement),
        selectedElement: pkg.selectedElement,
      };
      break;
    }
    case 'get_responsive_report': {
      result = {
        available: Boolean(pkg.responsive),
        responsive: pkg.responsive,
      };
      break;
    }
    case 'get_enhanced_design_md': {
      const excludedIds = Array.isArray(args['excludedReferenceIds'])
        ? args['excludedReferenceIds'].filter((x): x is string => typeof x === 'string')
        : [];
      const { entries } = await loadDesignMdIndex(approvedRootDir, { allowNetworkFetch: false });
      const colors = pkg.designSystem?.colors.tokens.slice(0, 12).map((c) => c.hex) ?? [];
      const fonts = pkg.designSystem?.typography.families.map((f) => f.family) ?? [];
      const matches =
        pkg.referenceMatches && excludedIds.length === 0
          ? pkg.referenceMatches
          : matchDesignMdReferences(
              {
                colors,
                fonts,
                hasGrid: (pkg.designSystem?.spacingLayout.gridPatterns.length ?? 0) > 0,
                hasFlex: (pkg.designSystem?.spacingLayout.flexPatterns.length ?? 0) > 0,
                isDarkSurface: colors.some((c) => /^#0[0-9a-f]|^#1[0-9a-f]/i.test(c)),
                excludedIds,
              },
              entries,
            );
      const ai = pkg.aiInterpretation ?? (await readLatestAiInterpretation(approvedRootDir));
      const enhancedMarkdown = buildEnhancedDesignMarkdown({
        baseDesignMarkdown: pkg.designMarkdown,
        snapshot: pkg.designSystem,
        aiInterpretation: ai,
        referenceMatches: matches,
      });
      result = {
        available: true,
        pageUrl: pkg.pageUrl,
        enhancedDesignMarkdown: enhancedMarkdown,
        referenceMatches: matches,
        attributionMarkdown: buildAttributionMarkdown(matches),
      };
      break;
    }
    case 'export_project_context': {
      const folderSlug =
        asOptionalString(args['folderSlug'], 'folderSlug', 64) ?? 'website-intelligence-export';
      const intelRoot = await getIntelligenceRootDir(approvedRootDir);
      const exportDir = await resolveApprovedOutputDirectory(intelRoot, folderSlug, folderSlug);
      await fs.writeFile(path.join(exportDir, 'DESIGN.md'), pkg.designMarkdown, 'utf8');
      await fs.writeFile(
        path.join(exportDir, 'recreation-prompt.md'),
        pkg.recreationPrompt,
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'design-tokens.json'),
        JSON.stringify(pkg.designSystem, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'motion.json'),
        JSON.stringify(pkg.motion, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'interactions.json'),
        JSON.stringify(pkg.interactions, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'assets.json'),
        JSON.stringify(pkg.assets, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'responsive.json'),
        JSON.stringify(pkg.responsive, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'technology-report.json'),
        JSON.stringify(pkg.technologies, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(exportDir, 'accessibility-report.json'),
        JSON.stringify(pkg.accessibility, null, 2),
        'utf8',
      );
      result = {
        exported: true,
        exportDirectory: exportDir,
        filesWritten: [
          'DESIGN.md',
          'recreation-prompt.md',
          'design-tokens.json',
          'motion.json',
          'interactions.json',
          'assets.json',
          'responsive.json',
          'technology-report.json',
          'accessibility-report.json',
        ],
      };
      break;
    }
    default:
      throw new Error(`Unknown MCP tool: ${toolName}`);
  }

  return {
    content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
  };
}

export async function processJsonRpcMessage(
  approvedRootDir: string,
  msg: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  const id = msg['id'];
  const method = typeof msg['method'] === 'string' ? msg['method'] : '';

  if (method === 'notifications/initialized' || id === undefined) {
    return null;
  }

  try {
    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'web-inspector-studio-mcp',
              version: '0.1.0',
            },
          },
        };
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      case 'tools/call': {
        const params =
          typeof msg['params'] === 'object' && msg['params'] !== null
            ? (msg['params'] as Record<string, unknown>)
            : {};
        const name = typeof params['name'] === 'string' ? params['name'] : '';
        const res = await handleMcpToolCall(approvedRootDir, name, params['arguments']);
        return { jsonrpc: '2.0', id, result: res };
      }
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        };
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32000,
        message: err instanceof Error ? err.message : 'MCP execution error',
      },
    };
  }
}

export async function runStdioMcpServer(): Promise<void> {
  const settings = await ensureCompanionRuntimeSettings();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    void (async () => {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        const response = await processJsonRpcMessage(settings.approvedRootDir, parsed);
        if (response) {
          process.stdout.write(`${JSON.stringify(response)}\n`);
        }
      } catch (err) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32700,
              message: err instanceof Error ? err.message : 'Parse error',
            },
          })}\n`,
        );
      }
    })();
  });
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('mcp-server.js') || process.argv[1].endsWith('mcp-server.ts'))
) {
  void runStdioMcpServer();
}
