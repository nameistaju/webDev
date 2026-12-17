import type { ExtractedPageIR } from '@wis/shared-types';
import { generateReactViteProject } from '@wis/shared-utils';
import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createSafeAssetFilename } from '../src/asset-collector.js';
import { ensureCompanionRuntimeSettings, type CompanionRuntimeSettings } from '../src/config.js';
import { shouldIncludeDiscoveredUrl } from '../src/crawler.js';
import {
  normalizeCrawlUrl,
  routePathFromUrl,
  routePathToSlugAndComponent,
  sanitizeSvgMarkup,
} from '../src/extractor.js';
import {
  CompanionSecurityError,
  constantTimeTokenEquals,
  isAllowedExtensionOrigin,
  isPrivateOrReservedIp,
  parseAndValidateUrlSyntax,
  resolveApprovedOutputDirectory,
  resolveSafeProjectFilePath,
  validateNetworkDestination,
} from '../src/security.js';
import { startCompanionServer, type CompanionServerHandle } from '../src/server.js';
import { packageProjectZip } from '../src/zip-packager.js';

const tempDirs: string[] = [];

afterAll(async () => {
  for (const dir of tempDirs) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('Phase 7 Security Guards (SSRF, DNS rebinding, Origin, Token, Path Traversal)', () => {
  it('rejects invalid URLs, credentials, dangerous protocols, and private/metadata IPs by default', async () => {
    expect(() => parseAndValidateUrlSyntax('javascript:alert(1)')).toThrow(CompanionSecurityError);
    expect(() => parseAndValidateUrlSyntax('file:///etc/passwd')).toThrow(CompanionSecurityError);
    expect(() => parseAndValidateUrlSyntax('https://user:pass@example.com')).toThrow(
      CompanionSecurityError,
    );

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.0.0.5')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.4.2')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.10')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('93.184.216.34')).toBe(false);

    await expect(
      validateNetworkDestination('http://127.0.0.1:8080', { allowPrivateNetworks: false }),
    ).rejects.toThrow(/blocked/i);

    // DNS rebinding defense: hostname resolves to metadata / private IP
    await expect(
      validateNetworkDestination('https://rebind.example.test', {
        allowPrivateNetworks: false,
        dnsLookup: () => Promise.resolve([{ address: '169.254.169.254', family: 4 }]),
      }),
    ).rejects.toThrow(/DNS_REBINDING_BLOCKED|restricted private/i);

    // Explicitly allowed when user opts into local dev testing AND DNS resolves
    const allowed = await validateNetworkDestination('http://127.0.0.1:4173', {
      allowPrivateNetworks: true,
    });
    expect(allowed.hostname).toBe('127.0.0.1');
  });

  it('validates extension origins, constant-time bearer tokens, and prevents path traversal', async () => {
    expect(isAllowedExtensionOrigin(undefined)).toBe(true);
    expect(isAllowedExtensionOrigin('chrome-extension://abcdefghijklmnop')).toBe(true);
    expect(isAllowedExtensionOrigin('https://evil.example.com')).toBe(false);
    expect(isAllowedExtensionOrigin('http://localhost:3000')).toBe(false);

    expect(constantTimeTokenEquals('secret-token-123', 'secret-token-123')).toBe(true);
    expect(constantTimeTokenEquals('secret-token-123', 'secret-token-124')).toBe(false);
    expect(constantTimeTokenEquals('secret-token-123', 'short')).toBe(false);

    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-sec-'));
    tempDirs.push(root);

    await expect(resolveApprovedOutputDirectory(root, '../escape-dir')).rejects.toThrow(
      /must stay inside approved directory/i,
    );
    expect(() => resolveSafeProjectFilePath(root, '../../etc/passwd')).toThrow(/traversal|unsafe/i);
    expect(() => resolveSafeProjectFilePath(root, 'src/\0evil.ts')).toThrow(/null byte|invalid/i);

    const safeFile = resolveSafeProjectFilePath(root, 'src/pages/HomePage.tsx');
    expect(safeFile.startsWith(root)).toBe(true);
  });
});

describe('Phase 7 HTTP Companion Auth, Payload Limits, and Job API', () => {
  it('enforces auth, origin rejection, SSRF rejection, and payload limits on live loopback server', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-comp-'));
    tempDirs.push(tmpRoot);
    const settings = await ensureCompanionRuntimeSettings({
      port: 0,
      token: 'a'.repeat(64),
      approvedRootDir: path.join(tmpRoot, 'exports'),
      configPath: path.join(tmpRoot, 'config.json'),
    });
    const handle: CompanionServerHandle = await startCompanionServer(settings);

    try {
      // Unauthenticated request -> 401
      const noAuth = await fetch(`${handle.url}/health`);
      expect(noAuth.status).toBe(401);

      // Untrusted web origin -> 403
      const badOrigin = await fetch(`${handle.url}/health`, {
        headers: {
          Origin: 'https://malicious.example.com',
          Authorization: `Bearer ${settings.token}`,
        },
      });
      expect(badOrigin.status).toBe(403);

      // Valid chrome-extension origin + bearer token -> 200
      const okHealth = await fetch(`${handle.url}/health`, {
        headers: {
          Origin: 'chrome-extension://testextensionid',
          Authorization: `Bearer ${settings.token}`,
        },
      });
      expect(okHealth.status).toBe(200);
      const body = (await okHealth.json()) as { ok: boolean; playwrightReady: boolean };
      expect(body.ok).toBe(true);
      expect(body.playwrightReady).toBe(true);

      // Private IP target rejected by default -> 403
      const ssrfAttempt = await fetch(`${handle.url}/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.token}`,
        },
        body: JSON.stringify({
          url: 'http://127.0.0.1:4173',
          scope: 'current-page',
          maxPages: 1,
          maxDepth: 0,
          outputTarget: 'react-vite-ts',
        }),
      });
      expect(ssrfAttempt.status).toBe(403);

      // Oversized payload (>256KB) -> 413
      const hugeRes = await fetch(`${handle.url}/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.token}`,
        },
        body: JSON.stringify({ padding: 'x'.repeat(270_000) }),
      });
      expect(hugeRes.status).toBe(413);
    } finally {
      await handle.close();
    }
  });
});

describe('Phase 7 URL Normalization, SVG Sanitization & React+Vite Reconstruction + ZIP', () => {
  it('normalizes duplicate query/hash URLs, sanitizes SVGs, and reconstructs buildable multi-file ZIP', () => {
    expect(normalizeCrawlUrl('https://example.com/about/?b=2&a=1#team')).toBe(
      'https://example.com/about?a=1&b=2',
    );
    expect(routePathFromUrl('https://example.com/pricing.html')).toBe('/pricing');
    expect(routePathToSlugAndComponent('/pricing-plans')).toEqual({
      slug: 'pricing-plans',
      componentName: 'PricingPlansPage',
    });

    const dirtySvg =
      '<svg onload="alert(1)"><script>steal()</script><path d="M0 0h10v10z" onclick="evil()"/></svg>';
    const cleanSvg = sanitizeSvgMarkup(dirtySvg);
    expect(cleanSvg).not.toContain('<script');
    expect(cleanSvg).not.toContain('onload');
    expect(cleanSvg).not.toContain('onclick');

    const used = new Set<string>();
    expect(
      createSafeAssetFilename('https://cdn.example.com/img/Logo Final!.png', 'image/png', used, 1),
    ).toBe('logo-final.png');
    expect(
      createSafeAssetFilename(
        'https://cdn.example.com/other/Logo Final!.png',
        'image/png',
        used,
        2,
      ),
    ).toBe('logo-final-2.png');

    const mockPage: ExtractedPageIR = {
      url: 'https://example.com/',
      normalizedUrl: 'https://example.com/',
      routePath: '/',
      pageSlug: 'home',
      componentName: 'HomePage',
      title: 'Example Studio',
      description: 'Sample page',
      depth: 0,
      themeBackground: '#09090b',
      themeText: '#f4f4f5',
      accentColor: '#7c3aed',
      fontFamilies: ['Inter'],
      cssVariables: [{ name: '--brand', value: '#7c3aed' }],
      mediaQueries: ['(max-width: 768px)'],
      navLinks: [
        { label: 'Home', href: 'https://example.com/', targetRoute: '/', isExternal: false },
      ],
      footerLinks: [],
      footerText: 'Copyright Example',
      sections: [
        {
          id: 'hero',
          semanticTag: 'section',
          role: 'hero',
          heading: 'Build Fast',
          subheading: 'Structured output',
          paragraphs: ['Clean modular React components.'],
          listItems: [],
          buttons: [],
          media: [
            {
              kind: 'image',
              src: 'https://example.com/hero.png',
              alt: 'Hero image',
              width: 800,
              height: 400,
            },
          ],
          cards: [],
          formFields: [],
          interactiveBlocks: [],
          layout: {
            display: 'block',
            direction: 'column',
            columns: 1,
            gap: '20px',
            padding: '40px 24px',
            maxWidth: '1160px',
            backgroundColor: '#18181b',
            backgroundImage: 'none',
            textColor: '#f4f4f5',
            borderRadius: '12px',
            boxShadow: 'none',
            border: 'none',
          },
          typography: {
            headingFont: 'Inter',
            bodyFont: 'Inter',
            headingSize: '36px',
            bodySize: '16px',
            lineHeight: '1.6',
          },
        },
      ],
      assets: [
        {
          id: 'a1',
          sourceUrl: 'https://example.com/hero.png',
          localPath: 'public/assets/hero.png',
          category: 'image',
          mimeType: 'image/png',
          byteSize: 4,
          status: 'downloaded',
        },
      ],
      unsupportedBehaviors: [],
      warnings: [],
    };

    const urlMap = new Map([['https://example.com/hero.png', './assets/hero.png']]);
    const generated = generateReactViteProject({
      projectName: 'example-studio',
      inputUrl: 'https://example.com/',
      finalUrl: 'https://example.com/',
      mode: 'companion',
      scope: 'current-page',
      outputTarget: 'react-vite-ts',
      pages: [mockPage],
      assets: mockPage.assets,
      urlToLocalPath: urlMap,
      fidelity: {
        majorMismatches: [],
        missingAssets: [],
        missingSections: [],
        responsiveDifferences: [],
        unsupportedBehaviors: [],
        honestyNote: 'Approximation notice.',
      },
      reconstructedInteractions: ['Client-side navigation'],
      unsupportedBehaviors: [],
      limitations: [],
    });

    const paths = generated.files.map((f) => f.relativePath);
    expect(paths).toContain('package.json');
    expect(paths).toContain('index.html');
    expect(paths).toContain('src/App.tsx');
    expect(paths).toContain('src/pages/HomePage.tsx');
    expect(paths).toContain('src/components/SectionRenderer.tsx');
    expect(paths).toContain('src/styles/tokens.css');
    expect(paths).toContain('clone-report.json');

    const homeDataFile = generated.files.find((f) => f.relativePath === 'src/data/pages/home.ts');
    expect(homeDataFile?.content).toContain('./assets/hero.png');

    const zipBytes = packageProjectZip(
      generated.files,
      [{ relativePath: 'public/assets/hero.png', bytes: new Uint8Array([137, 80, 78, 71]) }],
      'example-studio',
    );
    const unzipped = unzipSync(zipBytes);
    expect(Object.keys(unzipped)).toContain('example-studio/package.json');
    expect(Object.keys(unzipped)).toContain('example-studio/public/assets/hero.png');
    expect(strFromU8(unzipped['example-studio/src/pages/HomePage.tsx']!)).toContain('HomePage');
  });

  it('captures high-DPR and full-page Playwright screenshots through authenticated POST /capture', async () => {
    const fixtureServer = http.createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(
        '<!doctype html><html><body style="margin:0;height:1400px;background:linear-gradient(#1e1b4b,#0f172a);color:#fff;"><h1 style="margin:0">HiDPI</h1></body></html>',
      );
    });
    await new Promise<void>((resolve) => fixtureServer.listen(0, '127.0.0.1', () => resolve()));
    const fAddr = fixtureServer.address();
    const fixturePort = typeof fAddr === 'object' && fAddr ? fAddr.port : 0;

    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-comp-cap-'));
    const settings: CompanionRuntimeSettings = {
      host: '127.0.0.1',
      port: 0,
      token: 'capture-test-token-123456',
      approvedRootDir: rootDir,
      allowPrivateNetworksDefault: false,
      configPath: path.join(rootDir, 'config.json'),
    };
    const handle = await startCompanionServer(settings);
    try {
      const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
      const unauth = await fetch(`${handle.url}/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ url: `http://127.0.0.1:${fixturePort}/` }),
      });
      expect(unauth.status).toBe(401);

      const visRes = await fetch(`${handle.url}/capture`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          Authorization: `Bearer ${settings.token}`,
        },
        body: JSON.stringify({
          url: `http://127.0.0.1:${fixturePort}/`,
          mode: 'full-page',
          viewportWidth: 640,
          viewportHeight: 400,
          deviceScaleFactor: 2,
          format: 'png',
          allowPrivateNetworks: true,
        }),
      });
      expect(visRes.status).toBe(200);
      const data = (await visRes.json()) as {
        width: number;
        height: number;
        deviceScaleFactor: number;
        mimeType: string;
        isComplete: boolean;
        dataUrl: string;
      };
      expect(data.width).toBe(1280);
      expect(data.height).toBe(2800);
      expect(data.deviceScaleFactor).toBe(2);
      expect(data.mimeType).toBe('image/png');
      expect(data.isComplete).toBe(true);
      expect(data.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    } finally {
      await handle.close();
      fixtureServer.closeAllConnections?.();
      await new Promise<void>((resolve) => fixtureServer.close(() => resolve()));
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  }, 30_000);

  it('filters discovered URLs using include and exclude wildcard patterns safely', () => {
    expect(
      shouldIncludeDiscoveredUrl(
        'https://site.dev/pricing',
        '/pricing',
        ['/pricing', '/docs/*'],
        ['/admin*'],
      ),
    ).toBe(true);
    expect(
      shouldIncludeDiscoveredUrl(
        'https://site.dev/docs/api',
        '/docs/api',
        ['/pricing', '/docs/*'],
        ['/admin*'],
      ),
    ).toBe(true);
    expect(
      shouldIncludeDiscoveredUrl(
        'https://site.dev/blog',
        '/blog',
        ['/pricing', '/docs/*'],
        ['/admin*'],
      ),
    ).toBe(false);
    expect(
      shouldIncludeDiscoveredUrl('https://site.dev/admin/users', '/admin/users', undefined, [
        '/admin*',
      ]),
    ).toBe(false);
  });
});
