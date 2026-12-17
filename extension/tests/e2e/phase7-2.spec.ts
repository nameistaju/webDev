import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { ensureCompanionRuntimeSettings } from '../../../companion/src/config.js';
import { startCompanionServer, type CompanionServerHandle } from '../../../companion/src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

let siteServer: Server;
let siteBaseUrl = '';
let companionHandle: CompanionServerHandle;
let tempWorkspaceDir = '';

async function launchExtensionContext(): Promise<{ context: BrowserContext; sw: Worker }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    acceptDownloads: true,
    args: [
      '--headless=new',
      `--disable-extensions-except=${distPath}`,
      `--load-extension=${distPath}`,
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  return { context, sw };
}

async function toggleExtensionOnTab(sw: Worker, targetUrl: string): Promise<void> {
  const res = await sw.evaluate(async (url) => {
    const fn = (
      globalThis as typeof globalThis & {
        __wisTestToggleActiveTab?: (targetUrl?: string) => Promise<{ action: string }>;
      }
    ).__wisTestToggleActiveTab;
    if (!fn) throw new Error('Test toggle hook missing');
    return fn(url);
  }, targetUrl);
  expect(['injected', 'toggled']).toContain(res.action);
}

test.beforeAll(async () => {
  tempWorkspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-phase7-2-e2e-'));

  await new Promise<void>((resolve) => {
    siteServer = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/assets/banner.png') {
        res.setHeader('Content-Type', 'image/png');
        res.end(PNG_1X1);
        return;
      }
      if (reqUrl === '/docs/getting-started') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html lang="en"><head><title>Docs Guide</title></head>
          <body style="background:#09090b;color:#f8fafc;padding:24px;">
            <header><nav><a href="/">Home</a><a href="/admin-panel">Admin</a></nav></header>
            <main><section><h1>Documentation</h1><p>Included route for Phase 7.2 test.</p></section></main>
          </body></html>`);
        return;
      }
      if (reqUrl === '/admin-panel') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html lang="en"><head><title>Admin Secret</title></head>
          <body><h1>Admin</h1></body></html>`);
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 7.2 Studio Target</title>
        <style>
          :root { --accent: #8b5cf6; }
          body { margin: 0; font-family: system-ui, sans-serif; background: #09090b; color: #f4f4f5; }
          .hero { padding: 32px; background: #18181b; }
          .wide-fixed { width: 880px; min-width: 880px; padding: 12px; background: #27272a; }
          .wrap-row { display: flex; flex-wrap: nowrap; width: 320px; }
          @media (max-width: 768px) { .hero { padding: 16px; } }
          @media (min-width: 1024px) { .hero { padding: 48px; } }
        </style>
      </head>
      <body>
        <header>
          <nav aria-label="Primary Nav">
            <a href="/">Home</a>
            <a href="/docs/getting-started">Docs</a>
            <a href="/admin-panel">Admin</a>
          </nav>
        </header>
        <main>
          <section class="hero">
            <h1>Phase 7.2 Workspace Fixture</h1>
            <p>Verifies multi-device studio, two-size comparison, and HTML/CSS clone previews.</p>
            <div class="wide-fixed">Wide Fixed Container (880px)</div>
            <img src="/assets/banner.png" alt="Banner" width="600" height="120" />
            <div class="wrap-row"><span>A very long flex child item that forces row overflow</span></div>
          </section>
        </main>
        <footer>Phase 7.2 Fixture Footer</footer>
      </body>
      </html>`);
    });

    siteServer.listen(0, '127.0.0.1', () => {
      const addr = siteServer.address();
      if (addr && typeof addr === 'object') {
        siteBaseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  const companionSettings = await ensureCompanionRuntimeSettings({
    port: 0,
    token: 'test-companion-token-phase72-abcdef123456',
    approvedRootDir: path.join(tempWorkspaceDir, 'exports'),
    configPath: path.join(tempWorkspaceDir, 'companion-config.json'),
    allowPrivateNetworksDefault: false,
  });
  companionHandle = await startCompanionServer(companionSettings);
});

test.afterAll(async () => {
  await companionHandle?.close();
  siteServer?.closeAllConnections?.();
  await new Promise<void>((resolve) => siteServer?.close(() => resolve()));
  if (tempWorkspaceDir) {
    await fs.rm(tempWorkspaceDir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('Phase 7.2 E2E: Multi-device Responsive Studio & Redesigned Clone Page Workspace with HTML/CSS preview + .html download + pattern filtering', async () => {
  test.setTimeout(90_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1366, height: 840 });
    await page.goto(`${siteBaseUrl}/`);
    await page.bringToFront();

    const initialHostH1 = await page.locator('h1').textContent();
    await toggleExtensionOnTab(sw, `${siteBaseUrl}/`);
    const host = page.locator('web-inspector-studio-host');

    // === 1. RESPONSIVE STUDIO UPGRADES ===
    await host.locator('[data-testid="wis-tool-responsive"]').click();
    await expect(host.locator('[data-testid="wis-responsive-panel"]')).toBeVisible();

    // Default 3 simultaneous devices loaded (Mobile M, Tablet, Desktop)
    await expect(host.locator('[data-testid^="wis-resp-device-card-"]')).toHaveCount(3);

    // Add 4th simultaneous device (Tablet Landscape 1024x768) + zoom + arrangement + undo/redo
    await host.locator('[data-testid="wis-resp-add-device-btn"]').click();
    await host.locator('[data-testid="wis-resp-add-card-tablet-landscape"]').click();
    await expect(host.locator('[data-testid^="wis-resp-device-card-"]')).toHaveCount(4);

    await host.locator('[data-testid="wis-resp-arrange-grid"]').click();
    await host.locator('[data-testid="wis-resp-arrange-free"]').click();
    await host.locator('[data-testid="wis-resp-zoom-in"]').click();
    await host.locator('[data-testid="wis-resp-zoom-fit"]').click();

    await host.locator('[data-testid="wis-resp-undo"]').click();
    await expect(host.locator('[data-testid^="wis-resp-device-card-"]')).toHaveCount(3);
    await host.locator('[data-testid="wis-resp-redo"]').click();
    await expect(host.locator('[data-testid^="wis-resp-device-card-"]')).toHaveCount(4);

    // Check Compare 2 Sizes tab shows width delta between Mobile M (390) & Desktop (1440)
    await host.locator('[data-testid="wis-resp-tab-compare"]').click();
    await host.locator('[data-testid="wis-resp-compare-primary-select"]').selectOption('iphone-14');
    await host
      .locator('[data-testid="wis-resp-compare-secondary-select"]')
      .selectOption('desktop-1440');
    await expect(host.locator('[data-testid="wis-resp-compare-view"]')).toContainText('+1050px');

    // === 2. CLONE PAGE STUDIO UPGRADES ===
    await host.locator('[data-testid="wis-tool-clone-page"]').click();
    await expect(host.locator('[data-testid="wis-clone-panel"]')).toBeVisible();

    // Validate bad URL error blocks companion start cleanly
    await host.locator('[data-testid="wis-clone-url-input"]').fill('chrome://settings');
    await expect(host.locator('[data-testid="wis-clone-url-error"]')).toBeVisible();

    // Restore valid URL + Configure Companion
    await host.locator('[data-testid="wis-clone-url-input"]').fill(`${siteBaseUrl}/`);
    await host.locator('[data-testid="wis-clone-settings-toggle"]').click();
    await host.locator('[data-testid="wis-clone-port-input"]').fill(String(companionHandle.port));
    await host
      .locator('[data-testid="wis-clone-token-input"]')
      .fill(companionHandle.settings.token);
    await host.locator('[data-testid="wis-clone-allow-private"]').check();
    await host.locator('[data-testid="wis-clone-save-config"]').click();

    await expect(host.locator('[data-testid="wis-clone-companion-status"]')).toContainText(
      'Companion Connected',
      { timeout: 10_000 },
    );

    // Verify Include/Exclude URL filtering on Companion Discovery (/docs/* included, /admin* excluded)
    await host.locator('[data-testid="wis-clone-scope-site-crawl"]').click();
    await host.locator('[data-testid="wis-clone-include-patterns"]').fill('/docs/*');
    await host.locator('[data-testid="wis-clone-exclude-patterns"]').fill('/admin*');
    await host.locator('[data-testid="wis-clone-discover-btn"]').click();

    const discoveredList = host.locator('[data-testid="wis-clone-discovered-list"]');
    await expect(discoveredList).toBeVisible({ timeout: 20_000 });
    await expect(discoveredList).toContainText('/docs/getting-started');
    await expect(discoveredList).not.toContainText('/admin-panel');

    // Run Companion Clone -> Verify Split HTML & CSS Previews + Viewport-Resizable Preview + .html & .zip Downloads
    await host.locator('[data-testid="wis-clone-start-companion"]').click();
    await expect(host.locator('[data-testid="wis-clone-results-view"]')).toBeVisible({
      timeout: 45_000,
    });

    await expect(host.locator('[data-testid="wis-clone-html-panel"]')).toContainText(
      '<!doctype html>',
    );
    await expect(host.locator('[data-testid="wis-clone-css-panel"]')).toContainText('.wis-');
    await expect(host.locator('[data-testid="wis-clone-preview-iframe"]')).toBeVisible();

    // Resize live preview viewport to Mobile (390px)
    await host.locator('[data-testid="wis-clone-preview-vp-mobile"]').click();
    const previewBox = await host.locator('[data-testid="wis-clone-preview-iframe"]').boundingBox();
    expect(previewBox?.width).toBeCloseTo(390, 0);

    // Download .html and .zip
    const htmlDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-clone-download-html"]').click();
    const htmlFile = await htmlDownloadPromise;
    expect(htmlFile.suggestedFilename()).toBe('cloned-page.html');

    const zipDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-clone-download-zip"]').click();
    const zipFile = await zipDownloadPromise;
    expect(zipFile.suggestedFilename()).toMatch(/\.zip$/i);

    // Verify Host Page DOM remained completely unmutated
    expect(await page.locator('h1').textContent()).toBe(initialHostH1);
  } finally {
    await context.close();
  }
});
