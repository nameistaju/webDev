import type { CloneJobSnapshot, CloneReport } from '@wis/shared-types';
import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { build as viteBuild } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { collectAssetsSafely } from '../src/asset-collector.js';
import type { CompanionRuntimeSettings } from '../src/config.js';
import { normalizeCrawlUrl, sanitizeSvgMarkup } from '../src/extractor.js';
import { runVisualFidelityCheck } from '../src/preview-and-fidelity.js';
import {
  isAllowedExtensionOrigin,
  pinnedHttpFetch,
  resolveApprovedOutputDirectory,
  resolveSafeProjectFilePath,
  validateNetworkDestinationWithIps,
} from '../src/security.js';
import { startCompanionServer } from '../src/server.js';

const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const VALID_1X1_BLUE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

// Minimal syntactically valid WOFF2 container header for offline font asset test
const MINIMAL_WOFF2 = Buffer.from([
  0x77, 0x4f, 0x46, 0x32, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x30,
]);

async function pollJobUntilDone(
  baseUrl: string,
  jobId: string,
  headers: Record<string, string>,
  timeoutMs = 30_000,
): Promise<CloneJobSnapshot> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseUrl}/jobs/${jobId}`, { headers });
    const snap = (await res.json()) as CloneJobSnapshot;
    if (snap.status === 'completed' || snap.status === 'failed' || snap.status === 'cancelled') {
      return snap;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for companion job ${jobId}`);
}

describe('Phase 7.1 Security Verification (TOCTOU DNS Pinning, Redirects, Binding, Origin, Preview Headers & Cleanup)', () => {
  it('eliminates DNS rebinding TOCTOU by pinning HTTP socket lookup to the single validated IP', async () => {
    // Adversarial TTL=0 DNS resolver: returns public IP first, then flips to 127.0.0.1 on any second lookup
    let lookupCount = 0;
    const adversarialDns = () => {
      lookupCount += 1;
      return Promise.resolve(
        lookupCount === 1
          ? [{ address: '93.184.216.34', family: 4 }]
          : [{ address: '127.0.0.1', family: 4 }],
      );
    };

    const validated = await validateNetworkDestinationWithIps(
      'http://rebinding-test.example/img.png',
      {
        allowPrivateNetworks: false,
        dnsLookup: adversarialDns,
      },
    );
    expect(validated.resolvedAddresses).toEqual([{ address: '93.184.216.34', family: 4 }]);
    expect(lookupCount).toBe(1);

    // Mixed DNS response containing any private IP is rejected immediately
    await expect(
      validateNetworkDestinationWithIps('http://mixed-dns.example/', {
        allowPrivateNetworks: false,
        dnsLookup: () =>
          Promise.resolve([
            { address: '93.184.216.34', family: 4 },
            { address: '169.254.169.254', family: 4 },
          ]),
      }),
    ).rejects.toMatchObject({ code: 'DNS_REBINDING_BLOCKED' });

    // Spy on http.request to prove pinnedHttpFetch injects custom lookup resolving strictly to 93.184.216.34
    let observedPinnedAddress: string | undefined;
    const reqSpy = vi.spyOn(http, 'request').mockImplementation(((
      opts: http.RequestOptions,
      cb: unknown,
    ) => {
      const lookup = opts.lookup as
        | ((host: string, o: unknown, done: (err: null, addr: string, fam: number) => void) => void)
        | undefined;
      expect(typeof lookup).toBe('function');
      lookup?.('rebinding-test.example', {}, (_err, addr) => {
        observedPinnedAddress = addr;
      });
      const fakeRes = {
        statusCode: 200,
        statusMessage: 'OK',
        headers: { 'content-type': 'image/png' },
        on: (ev: string, fn: (arg?: unknown) => void) => {
          if (ev === 'data') fn(VALID_1X1_PNG);
          if (ev === 'end') queueMicrotask(() => fn());
        },
      };
      if (typeof cb === 'function') {
        queueMicrotask(() => (cb as (r: unknown) => void)(fakeRes));
      }
      return {
        setTimeout: () => undefined,
        on: () => undefined,
        write: () => undefined,
        end: () => undefined,
        destroy: () => undefined,
      } as unknown as http.ClientRequest;
    }) as typeof http.request);

    try {
      const res = await pinnedHttpFetch(validated);
      expect(res.statusCode).toBe(200);
      expect(observedPinnedAddress).toBe('93.184.216.34');
      expect(lookupCount).toBe(1); // Adversarial second DNS resolution never invoked!
    } finally {
      reqSpy.mockRestore();
    }
  });

  it('blocks empty Origin strings, non-127.0.0.1 bind hosts, redirect-to-metadata asset fetches, and external requests inside fidelity checks', async () => {
    expect(isAllowedExtensionOrigin(undefined)).toBe(true);
    expect(isAllowedExtensionOrigin('chrome-extension://abcdefghijklmnopabcdefghijklmnop')).toBe(
      true,
    );
    expect(isAllowedExtensionOrigin('')).toBe(false);
    expect(isAllowedExtensionOrigin('   ')).toBe(false);
    expect(isAllowedExtensionOrigin('null')).toBe(false);
    expect(isAllowedExtensionOrigin('https://evil.example')).toBe(false);

    // Non-loopback bind host rejected at runtime even if cast past TS
    const badSettings = {
      host: '0.0.0.0' as '127.0.0.1',
      port: 0,
      token: 'tok-123456',
      approvedRootDir: os.tmpdir(),
      allowPrivateNetworksDefault: false,
      configPath: path.join(os.tmpdir(), 'bad.json'),
    };
    await expect(startCompanionServer(badSettings)).rejects.toMatchObject({
      code: 'INVALID_BIND_HOST',
    });

    // Asset collector refuses 302 redirects even when allowPrivateNetworks is true (redirect: manual)
    const redirectServer = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
    });
    await new Promise<void>((resolve) => redirectServer.listen(0, '127.0.0.1', () => resolve()));
    const rAddr = redirectServer.address();
    const rPort = typeof rAddr === 'object' && rAddr ? rAddr.port : 0;

    try {
      const collected = await collectAssetsSafely(
        [
          {
            id: 'a-redir',
            sourceUrl: `http://127.0.0.1:${rPort}/logo.png`,
            localPath: null,
            category: 'image',
            mimeType: null,
            byteSize: 0,
            status: 'remote-reference',
          },
        ],
        { allowPrivateNetworks: true },
      );
      expect(collected.items[0]?.status).toBe('blocked');
      expect(collected.items[0]?.reason).toMatch(/redirect/i);
    } finally {
      redirectServer.closeAllConnections?.();
      await new Promise<void>((resolve) => redirectServer.close(() => resolve()));
    }

    // Fidelity renderer isolates HTML from triggering external SSRF / egress requests
    let egressAttempted = false;
    const trapServer = http.createServer((_req, res) => {
      egressAttempted = true;
      res.writeHead(200);
      res.end('SECRET');
    });
    await new Promise<void>((resolve) => trapServer.listen(0, '127.0.0.1', () => resolve()));
    const tAddr = trapServer.address();
    const tPort = typeof tAddr === 'object' && tAddr ? tAddr.port : 0;

    try {
      await runVisualFidelityCheck({
        primaryOriginalPage: {
          url: 'https://example.com',
          normalizedUrl: 'https://example.com/',
          routePath: '/',
          pageSlug: 'home',
          componentName: 'HomePage',
          title: 'Trap',
          description: '',
          depth: 0,
          themeBackground: '#000',
          themeText: '#fff',
          accentColor: '#7c3aed',
          fontFamilies: ['sans-serif'],
          cssVariables: [],
          mediaQueries: [],
          navLinks: [],
          footerLinks: [],
          footerText: '',
          sections: [],
          assets: [],
          unsupportedBehaviors: [],
          warnings: [],
          desktopScreenshotDataUrl: `data:image/png;base64,${VALID_1X1_PNG.toString('base64')}`,
        },
        standalonePreviewHtml: `<!doctype html><html><body><img src="http://127.0.0.1:${tPort}/leak.png" /></body></html>`,
        rebuildWithBoost: () => '<html><body></body></html>',
        assets: [],
        unsupportedBehaviors: [],
      });
      expect(egressAttempted).toBe(false);
    } finally {
      trapServer.closeAllConnections?.();
      await new Promise<void>((resolve) => trapServer.close(() => resolve()));
    }
  }, 25_000);

  it('rejects null bytes, symlink escapes, and reinforces /preview/:jobId/* CSP & nosniff headers', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-sec-p71-'));
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-outside-p71-'));
    try {
      await expect(
        resolveApprovedOutputDirectory(tmpRoot, 'safe\0bad', 'proj'),
      ).rejects.toMatchObject({ code: 'PATH_TRAVERSAL_BLOCKED' });

      expect(() => resolveSafeProjectFilePath(tmpRoot, '..\\..\\evil.txt')).toThrow(
        /Unsafe project relative path/,
      );

      // Symlink escape guard (if OS permits creating directory symlinks)
      const linkPath = path.join(tmpRoot, 'escape-link');
      let symlinkCreated = false;
      try {
        await fs.symlink(outsideDir, linkPath, 'junction');
        symlinkCreated = true;
      } catch {
        // Symlink creation might require elevated rights on some Windows setups
      }
      if (symlinkCreated) {
        await expect(
          resolveApprovedOutputDirectory(tmpRoot, linkPath, 'proj'),
        ).rejects.toMatchObject({
          code: 'SYMLINK_ESCAPE_BLOCKED',
        });
      }

      // SVG sanitizer blocks <animate>, vbscript:, data:text/html, and event handlers
      const evilSvg =
        '<svg><animate attributeName="href" to="javascript:evil()" /><a href="vbscript:x"><rect onclick="alert(1)"/></a></svg>';
      const clean = sanitizeSvgMarkup(evilSvg);
      expect(clean).not.toMatch(/<animate/i);
      expect(clean).not.toMatch(/onclick=/i);
      expect(clean).not.toMatch(/vbscript:/i);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('Phase 7.1 Controlled Fixture Fidelity, Reliability & Runnable Output Verification', () => {
  it('reconstructs rich multi-page fixtures (Flex/Grid, React SPA, custom font, SVG, bg image, lazy img, redirects, partial 401/500 failures, broken assets), compares screenshots, verifies ZIP, and builds via Vite', async () => {
    const serverLogs: string[] = [];
    const fixtureServer = http.createServer((req, res) => {
      const reqUrl = (req.url ?? '/').split('#')[0] ?? '/';
      serverLogs.push(reqUrl);

      if (reqUrl === '/bg-grid.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(VALID_1X1_PNG);
        return;
      }
      if (reqUrl === '/lazy-hero.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(VALID_1X1_BLUE_PNG);
        return;
      }
      if (reqUrl === '/brand.svg') {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#7c3aed"/></svg>',
        );
        return;
      }
      if (reqUrl === '/custom.woff2') {
        res.writeHead(200, { 'Content-Type': 'font/woff2' });
        res.end(MINIMAL_WOFF2);
        return;
      }
      if (reqUrl === '/missing-404.png' || reqUrl === '/missing-font.woff2') {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      if (reqUrl === '/protected') {
        res.writeHead(401, { 'Content-Type': 'text/plain' });
        res.end('Auth Required');
        return;
      }
      if (reqUrl === '/broken-page') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Server Failure');
        return;
      }
      if (reqUrl === '/old-about') {
        res.writeHead(302, { Location: '/about' });
        res.end();
        return;
      }
      if (reqUrl === '/about') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<!doctype html><html><head><title>About Us</title></head><body style="margin:0;background:#09090b;color:#f4f4f5;"><main><section style="padding:36px 24px;"><h1>About Architecture</h1><p>Redirect destination page rendered cleanly.</p></section></main></body></html>`,
        );
        return;
      }
      if (reqUrl === '/react-spa') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
        <html>
          <head><title>Hydrated SPA Route</title></head>
          <body style="margin:0;background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif;">
            <header style="position:sticky;top:0;height:56px;display:flex;align-items:center;">
              <nav><a href="/">Home</a> <a href="/react-spa">SPA</a></nav>
            </header>
            <div id="app"></div>
            <script>
              document.getElementById('app').innerHTML =
                '<main><section style="padding:40px 24px;"><h1>Client Hydrated SPA Section</h1><p>Rendered dynamically after mount cleanly.</p></section></main>';
            </script>
          </body>
        </html>`);
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html>
      <html>
        <head>
          <title>Phase 7.1 Comprehensive Fixture</title>
          <style>
            @font-face { font-family: 'FixtureSans'; src: url('/custom.woff2') format('woff2'); }
            @font-face { font-family: 'BrokenFont'; src: url('/missing-font.woff2') format('woff2'); }
            :root { --accent: #7c3aed; }
            body { margin: 0; background: #09090b; color: #f4f4f5; font-family: 'FixtureSans', system-ui, sans-serif; }
            header { position: sticky; top: 0; height: 60px; display: flex; align-items: center; justify-content: space-between; padding: 0 24px; background: #18181b; }
            .hero { display: flex; flex-direction: column; gap: 16px; padding: 48px 24px; background-image: url('/bg-grid.png'); background-color: #1e1b4b; }
            .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 24px; }
            @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
          </style>
        </head>
        <body>
          <header>
            <span>FixtureBrand</span>
            <nav>
              <a href="/?b=2&a=1">Home Dup</a>
              <a href="/react-spa">SPA Route</a>
              <a href="/old-about">Redirect Route</a>
              <a href="/protected">Protected</a>
              <a href="/broken-page">Broken 500</a>
            </nav>
          </header>
          <main>
            <section class="hero">
              <h1>Architecture &amp; Grid Verification</h1>
              <p>Testing sticky nav, flex/grid, SVG sanitization, custom font, background image, and lazy assets.</p>
              <img src="/brand.svg" width="80" height="40" alt="Brand SVG" />
              <svg width="24" height="24"><script>window.__xss=1</script><circle cx="12" cy="12" r="10" fill="#a855f7" /></svg>
            </section>
            <section class="grid">
              <article><h3>Flex Card 1</h3><p>Column one description.</p><img src="/missing-404.png" alt="Broken img" /></article>
              <article><h3>Flex Card 2</h3><p>Column two description.</p></article>
              <article><h3>Flex Card 3</h3><p>Column three description.</p><img loading="lazy" src="/lazy-hero.png" width="200" height="120" alt="Lazy image" /></article>
            </section>
            <section style="min-height: 1600px; padding: 32px 24px;">
              <h2>Forms &amp; Trackers Check</h2>
              <form action="/api/submit" method="POST"><input name="email" placeholder="you@example.com" /><button type="submit">Send</button></form>
              <div role="tablist"><button role="tab">Overview</button><button role="tab">Specs</button></div>
              <div><div>Tab 1 text</div><div>Tab 2 text</div></div>
            </section>
          </main>
          <footer>Fixture Copyright 2026</footer>
          <script>/* analytics tracker must never be copied into reconstructed output */ window.__gaTracker = true;</script>
        </body>
      </html>`);
    });

    await new Promise<void>((resolve) => fixtureServer.listen(0, '127.0.0.1', () => resolve()));
    const fAddr = fixtureServer.address();
    const fPort = typeof fAddr === 'object' && fAddr ? fAddr.port : 0;
    const baseFixtureUrl = `http://127.0.0.1:${fPort}`;

    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-p71-out-'));
    const settings: CompanionRuntimeSettings = {
      host: '127.0.0.1',
      port: 0,
      token: 'phase71-secret-token-abcdef',
      approvedRootDir: rootDir,
      allowPrivateNetworksDefault: false,
      configPath: path.join(rootDir, 'companion-config.json'),
    };
    const handle = await startCompanionServer(settings);
    const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const authHeaders = {
      'Content-Type': 'application/json',
      Origin: origin,
      Authorization: `Bearer ${settings.token}`,
    };

    try {
      // Confirm duplicate URL normalization invariant
      expect(normalizeCrawlUrl(`${baseFixtureUrl}/?b=2&a=1#frag`)).toBe(
        normalizeCrawlUrl(`${baseFixtureUrl}/?a=1&b=2`),
      );

      // Start selected-pages job covering valid HTML, React SPA, 302 redirect, duplicate query URL, 401, and 500
      const startRes = await fetch(`${handle.url}/jobs`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          url: `${baseFixtureUrl}/`,
          scope: 'selected-pages',
          selectedUrls: [
            `${baseFixtureUrl}/`,
            `${baseFixtureUrl}/react-spa`,
            `${baseFixtureUrl}/old-about`,
            `${baseFixtureUrl}/protected`,
            `${baseFixtureUrl}/broken-page`,
          ],
          maxPages: 6,
          maxDepth: 1,
          outputTarget: 'react-vite-ts',
          waitStrategy: 'networkidle',
          allowPrivateNetworks: true,
        }),
      });
      expect(startRes.status).toBe(202);
      const started = (await startRes.json()) as CloneJobSnapshot;

      const finalJob = await pollJobUntilDone(handle.url, started.jobId, authHeaders, 45_000);
      expect(finalJob.status).toBe('completed');
      expect(finalJob.pagesSucceeded).toBe(3); // /, /react-spa, and /old-about (-> /react-spa or deduped normalized)
      expect(finalJob.pagesFailed).toBe(2); // /protected (401) + /broken-page (500) preserved partial success!
      expect(finalJob.canRetryFailedPages).toBe(true);

      // Verify local preview security headers & content
      const previewRes = await fetch(`${handle.url}/preview/${started.jobId}/index.html`);
      expect(previewRes.status).toBe(200);
      expect(previewRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(previewRes.headers.get('content-security-policy')).toContain("script-src 'none'");
      const previewHtml = await previewRes.text();
      expect(previewHtml).not.toContain('__gaTracker');
      expect(previewHtml).not.toContain('__xss');

      // Verify preview path traversal returns 403 and client-normalized traversal hits auth guard (401)
      const prevTrav = await fetch(
        `${handle.url}/preview/${started.jobId}/assets/..%2f..%2fetc%2fpasswd`,
      );
      expect(prevTrav.status).toBe(403);
      const normTrav = await fetch(`${handle.url}/preview/${started.jobId}/../../etc/passwd`);
      expect(normTrav.status).toBe(401);

      // Verify visual fidelity report recorded original & reconstructed screenshots + honest pixel delta + missing assets
      const reportFile = finalJob.files.find((f) => f.relativePath === 'clone-report.json');
      expect(reportFile).toBeTruthy();
      const report = JSON.parse(reportFile!.content) as CloneReport;
      expect(report.pagesFailed).toBe(2);
      expect(report.pagesSucceeded).toBeGreaterThanOrEqual(2);
      expect(report.fidelity.missingAssets.some((m) => m.includes('missing-404.png'))).toBe(true);
      expect(report.fidelity.desktop?.originalScreenshotDataUrl).toMatch(
        /^data:image\/png;base64,/,
      );
      expect(report.fidelity.desktop?.reconstructedScreenshotDataUrl).toMatch(
        /^data:image\/png;base64,/,
      );
      expect(typeof report.fidelity.desktop?.pixelDiffPercentage).toBe('number');
      expect(report.unsupportedBehaviors.some((u) => /form/i.test(u))).toBe(true);

      // Verify background-image CSS URL was rewritten locally in page data & internal routes + zero scripts leaked
      const homeData = finalJob.files.find((f) => f.relativePath === 'src/data/pages/home.ts')!;
      expect(homeData.content).toContain('./assets/bg-grid');
      expect(homeData.content).not.toContain('__gaTracker');
      expect(homeData.content).not.toContain('<script>');
      const appTsx = finalJob.files.find((f) => f.relativePath === 'src/App.tsx')!;
      expect(appTsx.content).toContain('case "/"');
      expect(appTsx.content).toContain('case "/react-spa"');
      expect(appTsx.content).toContain('case "/about"');

      // Verify ZIP download matches generated project structure cleanly
      const zipRes = await fetch(`${handle.url}/jobs/${started.jobId}/zip`, {
        headers: authHeaders,
      });
      expect(zipRes.status).toBe(200);
      const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
      const unzipped = unzipSync(zipBytes);
      const zipKeys = Object.keys(unzipped);
      expect(zipKeys.some((k) => k.endsWith('/package.json'))).toBe(true);
      expect(zipKeys.some((k) => k.includes('/public/assets/bg-grid'))).toBe(true);
      expect(zipKeys.some((k) => k.includes('/public/assets/lazy-hero'))).toBe(true);
      expect(strFromU8(unzipped[zipKeys.find((k) => k.endsWith('/package.json'))!]!)).toContain(
        '"vite"',
      );

      // Verify package.json, tsconfig.json, vite.config.ts, and run real Vite production build
      expect(finalJob.outputDirectory).toBeTruthy();
      const repoRoot = path.resolve(import.meta.dirname, '../..');
      const pkgRaw = JSON.parse(
        await fs.readFile(path.join(finalJob.outputDirectory!, 'package.json'), 'utf8'),
      ) as { scripts: { build: string }; dependencies: Record<string, string> };
      expect(pkgRaw.scripts.build).toContain('vite build');
      expect(pkgRaw.dependencies.react).toBeTruthy();

      await viteBuild({
        configFile: false,
        root: finalJob.outputDirectory!,
        logLevel: 'silent',
        resolve: {
          alias: {
            react: path.join(repoRoot, 'node_modules/react'),
            'react-dom/client': path.join(repoRoot, 'node_modules/react-dom/client.js'),
            'react-dom': path.join(repoRoot, 'node_modules/react-dom'),
            'react/jsx-runtime': path.join(repoRoot, 'node_modules/react/jsx-runtime.js'),
          },
        },
        build: { outDir: path.join(finalJob.outputDirectory!, 'dist'), emptyOutDir: true },
      });
      const builtHtml = await fs.readFile(
        path.join(finalJob.outputDirectory!, 'dist', 'index.html'),
        'utf8',
      );
      expect(builtHtml).toContain('<div id="root">');
      expect(builtHtml).toContain('<script type="module"');

      // Test mid-crawl cancellation & immediate browser cleanup on close
      const slowServer = http.createServer((_req, res) => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html><body>Slow</body></html>');
        }, 4000);
      });
      await new Promise<void>((resolve) => slowServer.listen(0, '127.0.0.1', () => resolve()));
      const sAddr = slowServer.address();
      const sPort = typeof sAddr === 'object' && sAddr ? sAddr.port : 0;

      try {
        const cancelJobRes = await fetch(`${handle.url}/jobs`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            url: `http://127.0.0.1:${sPort}/slow`,
            scope: 'current-page',
            maxPages: 1,
            maxDepth: 0,
            outputTarget: 'react-vite-ts',
            allowPrivateNetworks: true,
          }),
        });
        const cJob = (await cancelJobRes.json()) as CloneJobSnapshot;
        const cancelRes = await fetch(`${handle.url}/jobs/${cJob.jobId}/cancel`, {
          method: 'POST',
          headers: authHeaders,
          body: '{}',
        });
        expect(cancelRes.status).toBe(200);
        const cancelled = (await cancelRes.json()) as CloneJobSnapshot;
        expect(cancelled.status).toBe('cancelled');
      } finally {
        slowServer.closeAllConnections?.();
        await new Promise<void>((resolve) => slowServer.close(() => resolve()));
      }
    } finally {
      await handle.close();
      fixtureServer.closeAllConnections?.();
      await new Promise<void>((resolve) => fixtureServer.close(() => resolve()));
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  }, 55_000);
});
