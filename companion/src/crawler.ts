import type {
  CloneDiscoverRequest,
  CloneDiscoverResult,
  CloneWaitStrategy,
  DiscoveredPageSummary,
  ExtractedPageIR,
} from '@wis/shared-types';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { extractPageIRWithPlaywright, normalizeCrawlUrl, routePathFromUrl } from './extractor.js';
import {
  CompanionSecurityError,
  pinnedHttpFetch,
  validateNetworkDestination,
  validateNetworkDestinationWithIps,
} from './security.js';

export interface CrawlProgressCallbacks {
  readonly onStage?: (message: string, currentUrl: string | null) => void;
  readonly onPageUpdated?: (page: DiscoveredPageSummary) => void;
}

const DEFAULT_PAGE_TIMEOUT_MS = 18_000;
const NETWORK_IDLE_BOUND_MS = 5_000;

function matchesSimpleGlob(candidate: string, pattern: string): boolean {
  const trimmed = pattern.trim();
  if (!trimmed) return false;
  const escaped = trimmed.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
  try {
    return new RegExp(escaped, 'i').test(candidate);
  } catch {
    return candidate.toLowerCase().includes(trimmed.toLowerCase());
  }
}

export function shouldIncludeDiscoveredUrl(
  normalizedUrl: string,
  routePath: string,
  includePatterns?: readonly string[],
  excludePatterns?: readonly string[],
): boolean {
  const normalizedIncludes = (includePatterns ?? []).map((p) => p.trim()).filter(Boolean);
  const normalizedExcludes = (excludePatterns ?? []).map((p) => p.trim()).filter(Boolean);

  if (
    normalizedExcludes.some(
      (pat) => matchesSimpleGlob(routePath, pat) || matchesSimpleGlob(normalizedUrl, pat),
    )
  ) {
    return false;
  }

  if (normalizedIncludes.length === 0) {
    return true;
  }

  return normalizedIncludes.some(
    (pat) => matchesSimpleGlob(routePath, pat) || matchesSimpleGlob(normalizedUrl, pat),
  );
}

export async function installSsrfRouteGuard(
  context: BrowserContext,
  allowPrivateNetworks: boolean,
): Promise<void> {
  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
      await route.continue();
      return;
    }

    try {
      if (allowPrivateNetworks) {
        await validateNetworkDestination(reqUrl, { allowPrivateNetworks: true });
        await route.continue();
        return;
      }

      // Pin DNS resolution once and fetch directly via validated IP to prevent DNS rebinding TOCTOU.
      const validated = await validateNetworkDestinationWithIps(reqUrl, {
        allowPrivateNetworks: false,
      });
      const req = route.request();
      const postData = req.postDataBuffer() ?? undefined;
      const upstream = await pinnedHttpFetch(validated, {
        method: req.method(),
        headers: await req.allHeaders(),
        ...(postData ? { postData } : {}),
        timeoutMs: DEFAULT_PAGE_TIMEOUT_MS,
        maxBytes: 15 * 1024 * 1024,
      });

      const responseHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(upstream.headers)) {
        const lower = k.toLowerCase();
        if (
          lower === 'transfer-encoding' ||
          lower === 'content-encoding' ||
          lower === 'content-length'
        ) {
          continue;
        }
        responseHeaders[k] = v;
      }

      if (upstream.statusCode >= 300 && upstream.statusCode < 400 && upstream.headers['location']) {
        const nextUrl = new URL(upstream.headers['location'], validated.url).href;
        await validateNetworkDestinationWithIps(nextUrl, { allowPrivateNetworks: false });
        responseHeaders['location'] = nextUrl;
      }

      await route.fulfill({
        status: upstream.statusCode,
        headers: responseHeaders,
        body: upstream.body,
      });
    } catch {
      await route.abort('blockedbyclient');
    }
  });
}

export async function navigateAndWaitBounded(
  page: Page,
  targetUrl: string,
  waitStrategy: CloneWaitStrategy,
  allowPrivateNetworks: boolean,
  signal?: AbortSignal,
): Promise<{
  readonly finalUrl: string;
  readonly status: number | null;
  readonly consoleErrors: readonly string[];
}> {
  if (signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }
  const consoleErrors: string[] = [];
  const onConsole = (msg: { type(): string; text(): string }) => {
    if (msg.type() === 'error' && consoleErrors.length < 15) {
      consoleErrors.push(msg.text().slice(0, 200));
    }
  };
  page.on('console', onConsole);

  try {
    const response = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: DEFAULT_PAGE_TIMEOUT_MS,
    });
    const finalUrl = page.url();
    await validateNetworkDestination(finalUrl, { allowPrivateNetworks });

    if (waitStrategy === 'networkidle') {
      await page
        .waitForLoadState('networkidle', { timeout: NETWORK_IDLE_BOUND_MS })
        .catch(() => undefined);
    } else {
      await page
        .waitForLoadState('load', { timeout: NETWORK_IDLE_BOUND_MS })
        .catch(() => undefined);
    }
    // Small settle window for client hydration / SPA mount
    await page.waitForTimeout(250);

    return {
      finalUrl,
      status: response?.status() ?? null,
      consoleErrors,
    };
  } finally {
    page.off('console', onConsole);
  }
}

export async function discoverSitePages(
  request: CloneDiscoverRequest,
  signal?: AbortSignal,
): Promise<CloneDiscoverResult> {
  const allowPrivate = Boolean(request.allowPrivateNetworks);
  const maxPages = Math.max(1, Math.min(25, Math.round(request.maxPages || 5)));
  const maxDepth = Math.max(0, Math.min(3, Math.round(request.maxDepth || 1)));
  const waitStrategy: CloneWaitStrategy = request.waitStrategy ?? 'networkidle';

  const validatedStart = await validateNetworkDestination(request.url, {
    allowPrivateNetworks: allowPrivate,
  });

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await installSsrfRouteGuard(context, allowPrivate);
    const page = await context.newPage();

    const nav = await navigateAndWaitBounded(
      page,
      validatedStart.toString(),
      waitStrategy,
      allowPrivate,
      signal,
    );
    const warnings: string[] = [];
    if (nav.status && nav.status >= 400) {
      warnings.push(
        `Entry URL returned HTTP ${nav.status}. Authentication or access controls were not bypassed.`,
      );
    }

    const startNormalized = normalizeCrawlUrl(nav.finalUrl);
    const startOrigin = new URL(nav.finalUrl).origin;
    const discoveredMap = new Map<string, DiscoveredPageSummary>();

    const startTitle = (await page.title().catch(() => '')) || new URL(nav.finalUrl).hostname;
    discoveredMap.set(startNormalized, {
      url: nav.finalUrl,
      normalizedUrl: startNormalized,
      routePath: routePathFromUrl(startNormalized),
      title: startTitle,
      depth: 0,
      isNavLink: true,
      status: 'included',
      ...(nav.status !== null ? { httpStatus: nav.status } : {}),
    });

    if (maxDepth > 0 && maxPages > 1) {
      const queue: { url: string; normalizedUrl: string; depth: number }[] = [
        { url: nav.finalUrl, normalizedUrl: startNormalized, depth: 0 },
      ];
      const visited = new Set<string>([startNormalized]);

      while (queue.length > 0 && discoveredMap.size < maxPages) {
        if (signal?.aborted) break;
        const current = queue.shift();
        if (!current) break;

        if (current.depth > 0) {
          try {
            const hopNav = await navigateAndWaitBounded(
              page,
              current.url,
              'load',
              allowPrivate,
              signal,
            );
            const t =
              (await page.title().catch(() => '')) || routePathFromUrl(current.normalizedUrl);
            const prev = discoveredMap.get(current.normalizedUrl);
            if (prev) {
              discoveredMap.set(current.normalizedUrl, {
                ...prev,
                title: t,
                ...(hopNav.status !== null ? { httpStatus: hopNav.status } : {}),
              });
            }
          } catch {
            continue;
          }
        }

        if (current.depth >= maxDepth) continue;

        const childLinks = await page
          .evaluate(
            ({ expectedOrigin, enforceSameOrigin }) => {
              const out: { url: string; label: string; isNav: boolean }[] = [];
              for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
                const raw = a.getAttribute('href');
                if (!raw || raw.startsWith('#') || raw.startsWith('javascript:')) continue;
                try {
                  const resolved = new URL(raw, document.baseURI);
                  const originOk = !enforceSameOrigin || resolved.origin === expectedOrigin;
                  if (
                    originOk &&
                    (resolved.protocol === 'http:' || resolved.protocol === 'https:')
                  ) {
                    out.push({
                      url: resolved.href,
                      label: (a.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
                      isNav: Boolean(a.closest('header, nav')),
                    });
                  }
                } catch {
                  // Skip malformed link
                }
              }
              return out;
            },
            {
              expectedOrigin: startOrigin,
              enforceSameOrigin: request.sameOriginOnly !== false,
            },
          )
          .catch(() => []);

        for (const link of childLinks) {
          if (discoveredMap.size >= maxPages) break;
          try {
            const norm = normalizeCrawlUrl(link.url);
            if (visited.has(norm)) continue;
            visited.add(norm);
            const routePath = routePathFromUrl(norm);
            if (
              !shouldIncludeDiscoveredUrl(
                norm,
                routePath,
                request.includePatterns,
                request.excludePatterns,
              )
            ) {
              continue;
            }
            const summary: DiscoveredPageSummary = {
              url: link.url,
              normalizedUrl: norm,
              routePath,
              title: link.label || routePath,
              depth: current.depth + 1,
              isNavLink: link.isNav,
              status: 'included',
            };
            discoveredMap.set(norm, summary);
            queue.push({ url: link.url, normalizedUrl: norm, depth: current.depth + 1 });
          } catch {
            // Skip invalid URL
          }
        }
      }
    }

    return {
      inputUrl: request.url,
      finalUrl: nav.finalUrl,
      pages: Array.from(discoveredMap.values()),
      warnings,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}

export async function crawlAndExtractPages(
  targets: readonly { readonly url: string; readonly depth: number }[],
  options: {
    readonly allowPrivateNetworks: boolean;
    readonly waitStrategy: CloneWaitStrategy;
    readonly captureScreenshots: boolean;
    readonly jobSignal: AbortSignal;
    readonly getPageSignal: () => AbortSignal;
    readonly resetPageSignal: () => void;
    readonly callbacks?: CrawlProgressCallbacks;
  },
): Promise<{
  readonly finalEntryUrl: string;
  readonly extractedPages: readonly ExtractedPageIR[];
  readonly pageSummaries: readonly DiscoveredPageSummary[];
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
}> {
  let browser: Browser | null = null;
  const extractedPages: ExtractedPageIR[] = [];
  const pageSummaries: DiscoveredPageSummary[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  let finalEntryUrl = targets[0]?.url ?? '';

  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await installSsrfRouteGuard(context, options.allowPrivateNetworks);

    for (let i = 0; i < targets.length; i += 1) {
      if (options.jobSignal.aborted) break;
      options.resetPageSignal();
      const target = targets[i];
      if (!target) continue;

      options.callbacks?.onStage?.(`Navigating & extracting ${target.url}`, target.url);
      let page: Page | null = null;

      try {
        await validateNetworkDestination(target.url, {
          allowPrivateNetworks: options.allowPrivateNetworks,
        });

        page = await context.newPage();
        const combinedSignal = AbortSignal.any([options.jobSignal, options.getPageSignal()]);
        const nav = await navigateAndWaitBounded(
          page,
          target.url,
          options.waitStrategy,
          options.allowPrivateNetworks,
          combinedSignal,
        );

        if (i === 0) {
          finalEntryUrl = nav.finalUrl;
        }

        if (nav.status && (nav.status === 401 || nav.status === 403)) {
          const msg = `${target.url} returned HTTP ${nav.status} (authentication/access control respected, not bypassed).`;
          warnings.push(msg);
          const failedSummary: DiscoveredPageSummary = {
            url: target.url,
            normalizedUrl: normalizeCrawlUrl(target.url),
            routePath: routePathFromUrl(target.url),
            title: 'Restricted Page',
            depth: target.depth,
            isNavLink: false,
            status: 'failed',
            reason: msg,
            httpStatus: nav.status,
          };
          pageSummaries.push(failedSummary);
          options.callbacks?.onPageUpdated?.(failedSummary);
          continue;
        }

        if (nav.status && nav.status >= 400) {
          const msg = `${target.url} returned HTTP ${nav.status}`;
          errors.push(msg);
          const failedSummary: DiscoveredPageSummary = {
            url: target.url,
            normalizedUrl: normalizeCrawlUrl(target.url),
            routePath: routePathFromUrl(target.url),
            title: 'Error Page',
            depth: target.depth,
            isNavLink: false,
            status: 'failed',
            reason: msg,
            httpStatus: nav.status,
          };
          pageSummaries.push(failedSummary);
          options.callbacks?.onPageUpdated?.(failedSummary);
          continue;
        }

        const pageIr = await extractPageIRWithPlaywright(page, nav.finalUrl, target.depth, {
          captureScreenshots: options.captureScreenshots,
        });
        if (nav.consoleErrors.length > 0) {
          warnings.push(
            `Console errors on ${nav.finalUrl}: ${nav.consoleErrors.slice(0, 2).join(' | ')}`,
          );
        }
        extractedPages.push(pageIr);
        const okSummary: DiscoveredPageSummary = {
          url: nav.finalUrl,
          normalizedUrl: pageIr.normalizedUrl,
          routePath: pageIr.routePath,
          title: pageIr.title,
          depth: target.depth,
          ...(pageIr.canonicalUrl ? { canonicalUrl: pageIr.canonicalUrl } : {}),
          isNavLink: target.depth === 0,
          status: 'completed',
          ...(nav.status !== null ? { httpStatus: nav.status } : {}),
        };
        pageSummaries.push(okSummary);
        options.callbacks?.onPageUpdated?.(okSummary);
      } catch (err) {
        const msg =
          err instanceof CompanionSecurityError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Navigation failed';
        if (options.jobSignal.aborted) break;
        const skippedByPageCancel = options.getPageSignal().aborted;
        const summary: DiscoveredPageSummary = {
          url: target.url,
          normalizedUrl: normalizeCrawlUrl(target.url),
          routePath: routePathFromUrl(target.url),
          title: 'Failed Page',
          depth: target.depth,
          isNavLink: false,
          status: skippedByPageCancel ? 'skipped' : 'failed',
          reason: skippedByPageCancel ? 'Page skipped by user' : msg,
        };
        if (!skippedByPageCancel) errors.push(`${target.url}: ${msg}`);
        pageSummaries.push(summary);
        options.callbacks?.onPageUpdated?.(summary);
      } finally {
        if (page) {
          await page.close().catch(() => undefined);
        }
      }
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }

  return {
    finalEntryUrl,
    extractedPages,
    pageSummaries,
    warnings,
    errors,
  };
}
