import type {
  AiInterpretationRequest,
  AiRoutingPreferences,
  CloneDiscoverRequest,
  CloneJobSnapshot,
  CloneStartRequest,
  ClonedAssetItem,
  ColabConfigUpdateRequest,
  CompanionCaptureRequest,
  CompanionHealthInfo,
  DiscoveredPageSummary,
  ExtractedPageIR,
  GeminiConfigUpdateRequest,
  VisualFidelityReport,
  WebsiteIntelligencePackage,
} from '@wis/shared-types';
import { generateReactViteProject, matchDesignMdReferences } from '@wis/shared-utils';
import crypto from 'node:crypto';
import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { collectAssetsSafely } from './asset-collector.js';
import { capturePageWithPlaywright } from './capture.js';
import {
  clearColabProviderConfig,
  testColabConnection,
  updateColabProviderConfig,
} from './colab-provider.js';
import type { CompanionRuntimeSettings } from './config.js';
import { crawlAndExtractPages, discoverSitePages } from './crawler.js';
import {
  getDesignMdReferenceDocument,
  loadDesignMdIndex,
  searchDesignMdCatalog,
} from './design-md-adapter.js';
import {
  getIntelligenceRootDir,
  readLatestIntelligenceSnapshot,
  saveIntelligenceSnapshot,
  saveLatestAiInterpretation,
} from './intelligence-store.js';
import {
  clearGeminiProviderConfig,
  getAiProviderStatuses,
  readAiRoutingPreferences,
  runRoutedAiInterpretation,
  testGeminiConnection,
  updateGeminiProviderConfig,
  writeAiRoutingPreferences,
} from './model-router.js';
import { runVisualFidelityCheck } from './preview-and-fidelity.js';
import {
  CompanionSecurityError,
  constantTimeTokenEquals,
  extractBearerToken,
  isAllowedExtensionOrigin,
  resolveApprovedOutputDirectory,
  resolveSafeProjectFilePath,
  sanitizeFolderSlug,
  validateNetworkDestination,
} from './security.js';
import {
  packageProjectZip,
  writeValidatedProjectToDisk,
  type BinaryAssetFile,
} from './zip-packager.js';

const MAX_REQUEST_BODY_BYTES = 262_144; // 256 KB
const COMPANION_VERSION = '0.1.0';

interface InternalJobRecord {
  snapshot: CloneJobSnapshot;
  request: CloneStartRequest;
  abortController: AbortController;
  pageAbortController: AbortController;
  extractedPagesByUrl: Map<string, ExtractedPageIR>;
  binaryAssets: readonly BinaryAssetFile[];
  zipBytes: Uint8Array | null;
}

export interface CompanionServerHandle {
  readonly server: Server;
  readonly port: number;
  readonly url: string;
  readonly settings: CompanionRuntimeSettings;
  close(): Promise<void>;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  originHeader: string | undefined,
): void {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (originHeader && isAllowedExtensionOrigin(originHeader)) {
    headers['Access-Control-Allow-Origin'] = originHeader;
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(body));
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes: number = MAX_REQUEST_BODY_BYTES,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.byteLength;
    if (total > maxBytes) {
      throw new CompanionSecurityError(
        'PAYLOAD_TOO_LARGE',
        `Request body exceeds ${maxBytes} byte limit.`,
        413,
      );
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new CompanionSecurityError('INVALID_JSON', 'Malformed JSON request body.', 400);
  }
}

export function createCompanionHttpServer(
  settings: CompanionRuntimeSettings,
  options?: { readonly serverHost?: string },
): {
  readonly server: Server;
  readonly activeJobCount: () => number;
} {
  if (settings.host !== '127.0.0.1') {
    throw new CompanionSecurityError(
      'INVALID_BIND_HOST',
      'Local Companion may only bind to 127.0.0.1.',
      403,
    );
  }
  const jobs = new Map<string, InternalJobRecord>();

  const updateJob = (jobId: string, updater: (prev: CloneJobSnapshot) => CloneJobSnapshot) => {
    const rec = jobs.get(jobId);
    if (!rec) return;
    rec.snapshot = {
      ...updater(rec.snapshot),
      updatedAt: new Date().toISOString(),
    };
  };

  const runClonePipeline = async (
    jobId: string,
    targets: readonly { readonly url: string; readonly depth: number }[],
    isRetry = false,
  ): Promise<void> => {
    const rec = jobs.get(jobId);
    if (!rec) return;
    const req = rec.request;
    const allowPrivate = Boolean(req.allowPrivateNetworks ?? settings.allowPrivateNetworksDefault);

    try {
      updateJob(jobId, (s) => ({
        ...s,
        status: 'validating-url',
        stageMessage: isRetry ? 'Retrying failed pages…' : 'Validating target URL and DNS…',
      }));

      const validatedEntry = await validateNetworkDestination(req.url, {
        allowPrivateNetworks: allowPrivate,
      });

      let crawlTargets = targets;
      if (!isRetry && req.scope === 'site-crawl') {
        updateJob(jobId, (s) => ({
          ...s,
          status: 'discovering',
          stageMessage: 'Discovering internal site links…',
          currentUrl: validatedEntry.toString(),
        }));
        const discovered = await discoverSitePages(
          {
            url: validatedEntry.toString(),
            maxPages: req.maxPages,
            maxDepth: req.maxDepth,
            waitStrategy: req.waitStrategy ?? 'networkidle',
            sameOriginOnly: req.sameOriginOnly !== false,
            ...(req.includePatterns ? { includePatterns: req.includePatterns } : {}),
            ...(req.excludePatterns ? { excludePatterns: req.excludePatterns } : {}),
            allowPrivateNetworks: allowPrivate,
          },
          rec.abortController.signal,
        );
        crawlTargets = discovered.pages.map((p) => ({ url: p.url, depth: p.depth }));
        updateJob(jobId, (s) => ({
          ...s,
          finalUrl: discovered.finalUrl,
          pagesDiscovered: discovered.pages.length,
          pages: discovered.pages,
          warnings: [...s.warnings, ...discovered.warnings],
        }));
      } else if (!isRetry && req.scope === 'selected-pages' && req.selectedUrls?.length) {
        crawlTargets = req.selectedUrls
          .slice(0, 25)
          .map((u, i) => ({ url: u, depth: i === 0 ? 0 : 1 }));
        updateJob(jobId, (s) => ({
          ...s,
          pagesDiscovered: crawlTargets.length,
        }));
      }

      if (rec.abortController.signal.aborted) return;

      updateJob(jobId, (s) => ({
        ...s,
        status: 'extracting',
        stageMessage: `Extracting DOM & layout across ${crawlTargets.length} page(s)…`,
      }));

      const crawlResult = await crawlAndExtractPages(crawlTargets, {
        allowPrivateNetworks: allowPrivate,
        waitStrategy: req.waitStrategy ?? 'networkidle',
        captureScreenshots: req.captureScreenshots !== false,
        jobSignal: rec.abortController.signal,
        getPageSignal: () => rec.pageAbortController.signal,
        resetPageSignal: () => {
          rec.pageAbortController = new AbortController();
        },
        callbacks: {
          onStage: (message, currentUrl) => {
            updateJob(jobId, (s) => ({ ...s, stageMessage: message, currentUrl }));
          },
          onPageUpdated: (pageSummary) => {
            updateJob(jobId, (s) => {
              const others = s.pages.filter((p) => p.normalizedUrl !== pageSummary.normalizedUrl);
              const nextPages: DiscoveredPageSummary[] = [...others, pageSummary];
              const completed = nextPages.filter((p) => p.status === 'completed').length;
              const failed = nextPages.filter((p) => p.status === 'failed').length;
              return {
                ...s,
                pages: nextPages,
                pagesDiscovered: Math.max(s.pagesDiscovered, nextPages.length),
                pagesProcessed:
                  completed + failed + nextPages.filter((p) => p.status === 'skipped').length,
                pagesSucceeded: completed,
                pagesFailed: failed,
              };
            });
          },
        },
      });

      if (rec.abortController.signal.aborted) return;

      for (const extracted of crawlResult.extractedPages) {
        rec.extractedPagesByUrl.set(extracted.normalizedUrl, extracted);
      }

      // Combine previously succeeded pages cleanly on retry
      const allExtractedPages: ExtractedPageIR[] = Array.from(rec.extractedPagesByUrl.values());
      const allRawAssets: ClonedAssetItem[] = allExtractedPages.flatMap((p) => p.assets);

      updateJob(jobId, (s) => ({
        ...s,
        status: 'collecting-assets',
        stageMessage: `Collecting ${allRawAssets.length} discovered asset(s)…`,
        finalUrl: crawlResult.finalEntryUrl || s.finalUrl,
        warnings: [...s.warnings, ...crawlResult.warnings],
        errors: [...s.errors, ...crawlResult.errors],
      }));

      const collected =
        req.collectAssets === false
          ? {
              items: allRawAssets.map((a) => ({
                ...a,
                localPath: null,
                status: 'remote-reference' as const,
                reason: 'Asset download disabled in Clone settings.',
              })),
              binaryFiles: [],
              urlToLocalPath: new Map<string, string>(),
            }
          : await collectAssetsSafely(allRawAssets, {
              allowPrivateNetworks: allowPrivate,
              signal: rec.abortController.signal,
              onProgress: (downloaded, failed) => {
                updateJob(jobId, (s) => ({
                  ...s,
                  assetsCollected: downloaded,
                  assetsFailed: failed,
                }));
              },
            });

      if (rec.abortController.signal.aborted) return;

      const hostFolder = sanitizeFolderSlug(
        req.projectName || new URL(crawlResult.finalEntryUrl || req.url).hostname,
        'cloned-website',
      );
      const outputDir = await resolveApprovedOutputDirectory(
        settings.approvedRootDir,
        req.outputDir,
        `${hostFolder}-${jobId.slice(0, 6)}`,
      );

      updateJob(jobId, (s) => ({
        ...s,
        status: 'reconstructing',
        stageMessage: 'Reconstructing React + TypeScript + Vite project…',
      }));

      const unsupportedBehaviors = Array.from(
        new Set(allExtractedPages.flatMap((p) => p.unsupportedBehaviors)),
      );
      const reconstructedInteractions = Array.from(
        new Set([
          'Client-side route navigation & responsive mobile menu',
          ...allExtractedPages.flatMap((p) =>
            p.sections.flatMap((sec) =>
              sec.interactiveBlocks.filter((b) => b.reconstructed).map((b) => b.label),
            ),
          ),
        ]),
      );

      const emptyFidelity: VisualFidelityReport = {
        majorMismatches: [],
        missingAssets: [],
        missingSections: [],
        responsiveDifferences: [],
        unsupportedBehaviors,
        honestyNote: 'Pending visual verification pass.',
      };

      const initialProject = generateReactViteProject({
        projectName: hostFolder,
        inputUrl: req.url,
        finalUrl: crawlResult.finalEntryUrl || req.url,
        mode: 'companion',
        scope: req.scope,
        outputTarget: req.outputTarget,
        pages: allExtractedPages,
        assets: collected.items,
        urlToLocalPath: collected.urlToLocalPath,
        fidelity: emptyFidelity,
        reconstructedInteractions,
        unsupportedBehaviors,
        limitations: crawlResult.warnings,
      });

      updateJob(jobId, (s) => ({
        ...s,
        status: 'verifying-visual',
        stageMessage: 'Rendering local preview & comparing visual fidelity…',
      }));

      const fidelityCheck = await runVisualFidelityCheck({
        primaryOriginalPage: allExtractedPages[0],
        standalonePreviewHtml: initialProject.standalonePreviewHtml,
        rebuildWithBoost: (boost) =>
          generateReactViteProject({
            projectName: hostFolder,
            inputUrl: req.url,
            finalUrl: crawlResult.finalEntryUrl || req.url,
            mode: 'companion',
            scope: req.scope,
            outputTarget: req.outputTarget,
            pages: allExtractedPages,
            assets: collected.items,
            urlToLocalPath: collected.urlToLocalPath,
            fidelity: emptyFidelity,
            reconstructedInteractions,
            unsupportedBehaviors,
            limitations: crawlResult.warnings,
            spacingScaleBoost: boost,
          }).standalonePreviewHtml,
        assets: collected.items,
        unsupportedBehaviors,
        signal: rec.abortController.signal,
      });

      if (rec.abortController.signal.aborted) return;

      const finalProject = generateReactViteProject({
        projectName: hostFolder,
        inputUrl: req.url,
        finalUrl: crawlResult.finalEntryUrl || req.url,
        mode: 'companion',
        scope: req.scope,
        outputTarget: req.outputTarget,
        pages: allExtractedPages,
        assets: collected.items,
        urlToLocalPath: collected.urlToLocalPath,
        fidelity: fidelityCheck.report,
        reconstructedInteractions,
        unsupportedBehaviors,
        limitations: crawlResult.warnings,
        spacingScaleBoost: fidelityCheck.correctionPassApplied ? 1.1 : 1,
        pagesAttempted: Math.max(allExtractedPages.length, rec.snapshot.pagesDiscovered),
        pagesFailed: rec.snapshot.pagesFailed,
      });

      await writeValidatedProjectToDisk(outputDir, finalProject.files, collected.binaryFiles);
      const zipBytes = packageProjectZip(finalProject.files, collected.binaryFiles, hostFolder);
      rec.binaryAssets = collected.binaryFiles;
      rec.zipBytes = zipBytes;

      updateJob(jobId, (s) => ({
        ...s,
        status: 'completed',
        stageMessage: `Reconstructed ${allExtractedPages.length} page(s) to ${outputDir}`,
        currentUrl: null,
        assets: collected.items,
        assetsCollected: collected.items.filter((a) => a.status === 'downloaded').length,
        assetsFailed: collected.items.filter((a) => a.status === 'blocked' || a.status === 'failed')
          .length,
        files: finalProject.files,
        report: finalProject.report,
        standalonePreviewHtml: fidelityCheck.finalPreviewHtml,
        outputDirectory: outputDir,
        previewUrl: `http://${options?.serverHost ?? settings.host}:${actualPort}/preview/${jobId}/index.html`,
        zipAvailable: true,
        canRetryFailedPages: s.pagesFailed > 0,
      }));
    } catch (err) {
      if (rec.abortController.signal.aborted) return;
      const msg = err instanceof Error ? err.message : 'Clone pipeline failed';
      updateJob(jobId, (s) => ({
        ...s,
        status: 'failed',
        stageMessage: msg,
        errors: [...s.errors, msg],
        canRetryFailedPages: s.pagesFailed > 0,
      }));
    }
  };

  let actualPort = settings.port;

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const originHeader = req.headers.origin;
    const reqUrl = new URL(req.url ?? '/', `http://${settings.host}:${actualPort}`);

    if (!isAllowedExtensionOrigin(originHeader)) {
      sendJson(
        res,
        403,
        { ok: false, code: 'FORBIDDEN_ORIGIN', message: 'Disallowed request Origin' },
        undefined,
      );
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': originHeader ?? '',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      });
      res.end();
      return;
    }

    // Sandboxed local preview endpoint (GET /preview/:jobId/*)
    if (req.method === 'GET' && reqUrl.pathname.startsWith('/preview/')) {
      const parts = reqUrl.pathname.split('/').filter(Boolean);
      const jobId = parts[1];
      const rec = jobId ? jobs.get(jobId) : undefined;
      if (!rec || !rec.snapshot.standalonePreviewHtml) {
        res.writeHead(404);
        res.end('Preview not found');
        return;
      }
      const subPath = parts.slice(2).join('/');
      if (!subPath || subPath === 'index.html') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Security-Policy':
            "default-src 'self' 'unsafe-inline' data: http://127.0.0.1:*; script-src 'none'; object-src 'none';",
        });
        res.end(rec.snapshot.standalonePreviewHtml);
        return;
      }
      const safeRel = `public/${subPath.replace(/^\/+/, '')}`;
      try {
        resolveSafeProjectFilePath('/tmp/preview-check', safeRel);
      } catch {
        res.writeHead(403, { 'X-Content-Type-Options': 'nosniff' });
        res.end('Forbidden path');
        return;
      }
      const bin = rec.binaryAssets.find((b) => b.relativePath === safeRel);
      if (bin) {
        const assetMeta = rec.snapshot.assets.find((a) => a.localPath === safeRel);
        const rawMime = (assetMeta?.mimeType ?? '').split(';')[0]?.trim().toLowerCase();
        const safeMime =
          rawMime &&
          !rawMime.includes('html') &&
          !rawMime.includes('javascript') &&
          !rawMime.includes('xml')
            ? rawMime
            : safeRel.endsWith('.svg')
              ? 'image/svg+xml'
              : 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': safeMime,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'none'; sandbox;",
        });
        res.end(bin.bytes);
        return;
      }
      res.writeHead(404);
      res.end('Asset not found');
      return;
    }

    const token = extractBearerToken(req.headers.authorization);
    if (!token || !constantTimeTokenEquals(settings.token, token)) {
      sendJson(
        res,
        401,
        { ok: false, code: 'UNAUTHORIZED', message: 'Invalid or missing companion bearer token.' },
        originHeader,
      );
      return;
    }

    try {
      if (req.method === 'GET' && reqUrl.pathname === '/health') {
        const activeCount = Array.from(jobs.values()).filter(
          (j) =>
            j.snapshot.status !== 'completed' &&
            j.snapshot.status !== 'failed' &&
            j.snapshot.status !== 'cancelled',
        ).length;
        const health: CompanionHealthInfo = {
          ok: true,
          version: COMPANION_VERSION,
          playwrightReady: true,
          approvedRootDir: settings.approvedRootDir,
          activeJobs: activeCount,
        };
        sendJson(res, 200, health, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/discover') {
        const body = (await readJsonBody(req)) as CloneDiscoverRequest;
        const result = await discoverSitePages({
          ...body,
          allowPrivateNetworks: Boolean(
            body.allowPrivateNetworks ?? settings.allowPrivateNetworksDefault,
          ),
        });
        sendJson(res, 200, result, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/capture') {
        const body = (await readJsonBody(req)) as CompanionCaptureRequest;
        const result = await capturePageWithPlaywright({
          ...body,
          allowPrivateNetworks: Boolean(
            body.allowPrivateNetworks ?? settings.allowPrivateNetworksDefault,
          ),
        });
        sendJson(res, 200, result, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/intelligence') {
        const body = (await readJsonBody(req, 8 * 1024 * 1024)) as {
          readonly snapshot?: WebsiteIntelligencePackage;
        };
        if (!body?.snapshot || typeof body.snapshot.id !== 'string') {
          sendJson(
            res,
            400,
            { ok: false, message: 'Missing WebsiteIntelligencePackage snapshot.' },
            originHeader,
          );
          return;
        }
        const saved = await saveIntelligenceSnapshot(settings.approvedRootDir, body.snapshot);
        sendJson(res, 200, { ok: true, id: body.snapshot.id, ...saved }, originHeader);
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/intelligence/latest') {
        const latest = await readLatestIntelligenceSnapshot(settings.approvedRootDir);
        sendJson(res, 200, { ok: true, snapshot: latest }, originHeader);
        return;
      }

      if (req.method === 'GET' && reqUrl.pathname === '/ai/status') {
        const prefs = await readAiRoutingPreferences();
        const latest = await readLatestIntelligenceSnapshot(settings.approvedRootDir);
        const intelRoot = await getIntelligenceRootDir(settings.approvedRootDir);
        const { providers, gemini, colab } = await getAiProviderStatuses();
        sendJson(
          res,
          200,
          {
            companionConnected: true,
            providers,
            preferences: prefs,
            gemini,
            colab,
            mcpSnapshotDir: intelRoot,
            latestSnapshotId: latest?.id ?? null,
          },
          originHeader,
        );
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/prefs') {
        const patch = (await readJsonBody(req)) as Partial<AiRoutingPreferences>;
        const updated = await writeAiRoutingPreferences(patch);
        sendJson(res, 200, updated, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/colab/config') {
        const patch = (await readJsonBody(req)) as ColabConfigUpdateRequest;
        const status = await updateColabProviderConfig(patch);
        sendJson(res, 200, status, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/colab/test') {
        const testRes = await testColabConnection();
        sendJson(res, 200, testRes, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/colab/clear') {
        const cleared = await clearColabProviderConfig();
        sendJson(res, 200, cleared, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/gemini/config') {
        const patch = (await readJsonBody(req)) as GeminiConfigUpdateRequest;
        const status = await updateGeminiProviderConfig(patch);
        sendJson(res, 200, status, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/gemini/test') {
        const testRes = await testGeminiConnection();
        sendJson(res, 200, testRes, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/gemini/clear') {
        const cleared = await clearGeminiProviderConfig();
        sendJson(res, 200, cleared, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/design-md/search') {
        const body = (await readJsonBody(req)) as {
          readonly query?: string;
          readonly category?: string;
          readonly limit?: number;
          readonly allowNetworkFetch?: boolean;
        };
        const resSearch = await searchDesignMdCatalog(settings.approvedRootDir, body ?? {});
        sendJson(res, 200, resSearch, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/design-md/reference') {
        const body = (await readJsonBody(req)) as {
          readonly id?: string;
          readonly allowNetworkFetch?: boolean;
        };
        if (!body?.id || typeof body.id !== 'string') {
          sendJson(res, 400, { ok: false, message: 'Missing reference id.' }, originHeader);
          return;
        }
        const doc = await getDesignMdReferenceDocument(settings.approvedRootDir, body.id, {
          ...(body.allowNetworkFetch !== undefined
            ? { allowNetworkFetch: body.allowNetworkFetch }
            : {}),
        });
        if (!doc) {
          sendJson(
            res,
            404,
            { ok: false, message: `Reference "${body.id}" not found.` },
            originHeader,
          );
          return;
        }
        sendJson(res, 200, doc, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/design-md/match') {
        const body = (await readJsonBody(req)) as {
          readonly colors: readonly string[];
          readonly fonts: readonly string[];
          readonly hasGrid: boolean;
          readonly hasFlex: boolean;
          readonly isDarkSurface: boolean;
          readonly categoryHint?: string;
          readonly excludedIds?: readonly string[];
        };
        const { entries } = await loadDesignMdIndex(settings.approvedRootDir, {
          allowNetworkFetch: false,
        });
        const matches = matchDesignMdReferences(
          {
            colors: Array.isArray(body?.colors) ? body.colors : [],
            fonts: Array.isArray(body?.fonts) ? body.fonts : [],
            hasGrid: Boolean(body?.hasGrid),
            hasFlex: Boolean(body?.hasFlex),
            isDarkSurface: Boolean(body?.isDarkSurface),
            ...(typeof body?.categoryHint === 'string' ? { categoryHint: body.categoryHint } : {}),
            ...(Array.isArray(body?.excludedIds) ? { excludedIds: body.excludedIds } : {}),
          },
          entries,
        );
        sendJson(res, 200, { matches }, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/ai/interpret') {
        const body = (await readJsonBody(req, 15 * 1024 * 1024)) as AiInterpretationRequest;
        if (!body || typeof body.prompt !== 'string' || typeof body.evidenceSummary !== 'string') {
          sendJson(
            res,
            400,
            {
              ok: false,
              message: 'AI interpretation request requires prompt and evidenceSummary.',
            },
            originHeader,
          );
          return;
        }
        const prefs = await readAiRoutingPreferences();
        const result = await runRoutedAiInterpretation(body, prefs);
        await saveLatestAiInterpretation(settings.approvedRootDir, result).catch(() => undefined);
        sendJson(res, 200, result, originHeader);
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/jobs') {
        const body = (await readJsonBody(req)) as CloneStartRequest;
        const allowPrivate = Boolean(
          body.allowPrivateNetworks ?? settings.allowPrivateNetworksDefault,
        );
        await validateNetworkDestination(body.url, { allowPrivateNetworks: allowPrivate });

        if (body.outputDir) {
          await resolveApprovedOutputDirectory(
            settings.approvedRootDir,
            body.outputDir,
            sanitizeFolderSlug(body.projectName || 'cloned-website'),
          );
        }

        const activeJobs = Array.from(jobs.values()).filter(
          (j) =>
            j.snapshot.status !== 'completed' &&
            j.snapshot.status !== 'failed' &&
            j.snapshot.status !== 'cancelled',
        );
        if (activeJobs.length >= 3) {
          sendJson(
            res,
            429,
            {
              ok: false,
              code: 'TOO_MANY_ACTIVE_JOBS',
              message: 'Maximum concurrent clone jobs (3) reached. Wait or cancel a running job.',
            },
            originHeader,
          );
          return;
        }

        // Prevent duplicate concurrent identical jobs
        const runningSameUrl = Array.from(jobs.values()).find(
          (j) =>
            j.snapshot.inputUrl === body.url &&
            j.snapshot.status !== 'completed' &&
            j.snapshot.status !== 'failed' &&
            j.snapshot.status !== 'cancelled',
        );
        if (runningSameUrl) {
          sendJson(res, 200, runningSameUrl.snapshot, originHeader);
          return;
        }

        const jobId = crypto.randomUUID();
        const now = new Date().toISOString();
        const snapshot: CloneJobSnapshot = {
          jobId,
          mode: 'companion',
          status: 'queued',
          stageMessage: 'Clone job queued…',
          inputUrl: body.url,
          finalUrl: body.url,
          currentUrl: body.url,
          createdAt: now,
          updatedAt: now,
          pagesDiscovered: body.selectedUrls?.length ?? 1,
          pagesProcessed: 0,
          pagesSucceeded: 0,
          pagesFailed: 0,
          assetsCollected: 0,
          assetsFailed: 0,
          outputDirectory: null,
          previewUrl: null,
          zipAvailable: false,
          canRetryFailedPages: false,
          pages: [],
          assets: [],
          files: [],
          report: null,
          warnings: [],
          errors: [],
        };
        jobs.set(jobId, {
          snapshot,
          request: body,
          abortController: new AbortController(),
          pageAbortController: new AbortController(),
          extractedPagesByUrl: new Map(),
          binaryAssets: [],
          zipBytes: null,
        });

        const initialTargets =
          body.scope === 'selected-pages' && body.selectedUrls?.length
            ? body.selectedUrls.slice(0, 25).map((u, i) => ({ url: u, depth: i === 0 ? 0 : 1 }))
            : [{ url: body.url, depth: 0 }];

        void runClonePipeline(jobId, initialTargets, false);
        sendJson(res, 202, snapshot, originHeader);
        return;
      }

      const jobMatch = /^\/jobs\/([^/]+)(?:\/(.+))?$/.exec(reqUrl.pathname);
      if (jobMatch) {
        const jobId = jobMatch[1] ?? '';
        const action = jobMatch[2] ?? '';
        const rec = jobs.get(jobId);
        if (!rec) {
          sendJson(res, 404, { ok: false, message: 'Clone job not found.' }, originHeader);
          return;
        }

        if (req.method === 'GET' && !action) {
          sendJson(res, 200, rec.snapshot, originHeader);
          return;
        }

        if (req.method === 'POST' && action === 'cancel') {
          rec.abortController.abort();
          rec.pageAbortController.abort();
          updateJob(jobId, (s) => ({
            ...s,
            status: 'cancelled',
            stageMessage: 'Clone job cancelled by user.',
            currentUrl: null,
          }));
          sendJson(res, 200, rec.snapshot, originHeader);
          return;
        }

        if (req.method === 'POST' && action === 'cancel-page') {
          rec.pageAbortController.abort();
          sendJson(res, 200, rec.snapshot, originHeader);
          return;
        }

        if (req.method === 'POST' && action === 'retry-failed') {
          const failedTargets = rec.snapshot.pages
            .filter((p) => p.status === 'failed' || p.status === 'skipped')
            .map((p) => ({ url: p.url, depth: p.depth }));
          if (failedTargets.length > 0) {
            rec.abortController = new AbortController();
            rec.pageAbortController = new AbortController();
            void runClonePipeline(jobId, failedTargets, true);
          }
          sendJson(res, 200, rec.snapshot, originHeader);
          return;
        }

        if (req.method === 'GET' && action === 'zip') {
          if (!rec.zipBytes) {
            sendJson(res, 404, { ok: false, message: 'ZIP not ready yet.' }, originHeader);
            return;
          }
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${path.basename(rec.snapshot.outputDirectory ?? 'cloned-website')}.zip"`,
            ...(originHeader && isAllowedExtensionOrigin(originHeader)
              ? { 'Access-Control-Allow-Origin': originHeader }
              : {}),
          });
          res.end(rec.zipBytes);
          return;
        }
      }

      sendJson(res, 404, { ok: false, message: 'Endpoint not found.' }, originHeader);
    } catch (err) {
      if (err instanceof CompanionSecurityError) {
        sendJson(
          res,
          err.httpStatus,
          { ok: false, code: err.code, message: err.message },
          originHeader,
        );
        return;
      }
      sendJson(
        res,
        500,
        {
          ok: false,
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Server error',
        },
        originHeader,
      );
    }
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
  });

  server.requestTimeout = 30_000;
  server.on('close', () => {
    for (const rec of jobs.values()) {
      rec.abortController.abort();
      rec.pageAbortController.abort();
    }
  });
  server.on('listening', () => {
    const addr = server.address();
    if (addr && typeof addr === 'object') {
      actualPort = addr.port;
    }
  });

  return {
    server,
    activeJobCount: () => jobs.size,
  };
}

export async function startCompanionServer(
  settings: CompanionRuntimeSettings,
): Promise<CompanionServerHandle> {
  if (settings.host !== '127.0.0.1') {
    throw new CompanionSecurityError(
      'INVALID_BIND_HOST',
      'Local Companion must bind strictly to 127.0.0.1.',
      403,
    );
  }
  const { server } = createCompanionHttpServer(settings);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(settings.port, settings.host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const addr = server.address();
  const actualPort = addr && typeof addr === 'object' ? addr.port : settings.port;

  return {
    server,
    port: actualPort,
    url: `http://${settings.host}:${actualPort}`,
    settings,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
