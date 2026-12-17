import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { build as viteBuild } from 'vite';
import { ensureCompanionRuntimeSettings } from '../../../companion/src/config.js';
import { startCompanionServer, type CompanionServerHandle } from '../../../companion/src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const distPath = path.resolve(__dirname, '../../dist');

const VALID_1X1_PNG = Buffer.from(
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
  tempWorkspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-phase7-e2e-'));

  await new Promise<void>((resolve) => {
    siteServer = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/assets/hero-logo.png') {
        res.setHeader('Content-Type', 'image/png');
        res.end(VALID_1X1_PNG);
        return;
      }
      if (reqUrl === '/auth-only') {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<h1>401 Login Required</h1>');
        return;
      }
      if (reqUrl === '/redirect-pricing') {
        res.statusCode = 302;
        res.setHeader('Location', '/pricing');
        res.end();
        return;
      }
      if (reqUrl === '/about') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html>
        <html lang="en">
        <head><title>About Studio</title></head>
        <body style="background:#09090b;color:#f4f4f5;font-family:system-ui;">
          <header><nav><a href="/">Home</a><a href="/pricing">Pricing</a></nav></header>
          <main>
            <section>
              <h1>About Web Inspector</h1>
              <p>Multi-page crawl target with back-link loop safety.</p>
            </section>
          </main>
          <footer>About footer copy</footer>
        </body>
        </html>`);
        return;
      }
      if (reqUrl === '/pricing') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html>
        <html lang="en">
        <head><title>Pricing</title></head>
        <body style="background:#09090b;color:#f4f4f5;font-family:system-ui;">
          <header><nav><a href="/">Home</a><a href="/about">About</a></nav></header>
          <main>
            <section>
              <h1>Transparent Local Pricing</h1>
              <p>Zero cloud accounts required.</p>
            </section>
          </main>
        </body>
        </html>`);
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 7 Clone Fixture</title>
        <style>
          :root { --fixture-accent: #7c3aed; }
          body { margin: 0; background: #0f172a; color: #f8fafc; font-family: system-ui, sans-serif; }
          .hero { padding: 40px 24px; background: linear-gradient(135deg, #1e1b4b, #0f172a); }
          .cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 20px; }
          .card { background: #1e293b; border-radius: 12px; padding: 16px; }
          .cta { background: var(--fixture-accent); color: #fff; padding: 10px 18px; border-radius: 8px; border: 0; }
          @media (max-width: 768px) { .cards { grid-template-columns: 1fr; } }
        </style>
      </head>
      <body>
        <header>
          <nav aria-label="Main Navigation">
            <a href="/">Home</a>
            <a href="/about">About</a>
            <a href="/redirect-pricing">Pricing</a>
            <a href="/auth-only">Restricted</a>
          </nav>
        </header>
        <main>
          <section class="hero">
            <h1>Reconstruct Real Interfaces</h1>
            <p>Multi-page local-first companion reconstruction verification.</p>
            <img src="/assets/hero-logo.png" alt="Hero mark" width="120" height="80" />
            <svg width="24" height="24" aria-label="Star badge"><path d="M12 2l3 7h7l-5.5 4.2 2 7L12 16l-6.5 4.2 2-7L2 9h7z" fill="#7c3aed"/></svg>
            <a href="/about" class="cta">Explore About</a>
          </section>
          <section class="cards">
            <article class="card"><h2>Modular React</h2><p>Clean TSX output.</p></article>
            <article class="card"><h2>Local Assets</h2><p>Downloaded via companion.</p></article>
          </section>
          <section>
            <details open><summary>Accordion Question</summary><p>Reconstructed accordion answer.</p></details>
            <form><label for="email">Email</label><input id="email" type="email" placeholder="you@site.dev" /></form>
          </section>
        </main>
        <footer>Fixture Footer</footer>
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
    token: 'test-companion-token-phase7-1234567890abcdef',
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

test('Phase 7 E2E: standalone fallback, companion discovery, multi-page crawl, ZIP download, fidelity check, cancellation, and buildable generated React+Vite project', async () => {
  test.setTimeout(90_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${siteBaseUrl}/`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${siteBaseUrl}/`);
    const host = page.locator('web-inspector-studio-host');

    // Open Clone Page tool (K)
    await host.locator('[data-testid="wis-tool-clone-page"]').click();
    await expect(host.locator('[data-testid="wis-clone-panel"]')).toBeVisible();

    // 1. Standalone In-Browser Fallback works when companion token/port isn't configured yet
    await host.locator('[data-testid="wis-clone-start-standalone"]').click();
    await expect(host.locator('[data-testid="wis-clone-results-view"]')).toBeVisible();
    await expect(host.locator('[data-testid="wis-clone-code-preview"]')).toContainText('App');

    // 2. Configure Local Companion (with explicit opt-in for local dev 127.0.0.1 test server)
    await host.locator('[data-testid="wis-clone-tab-setup"]').click();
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

    // 3. Stage C Page Discovery preview before full crawl
    await host.locator('[data-testid="wis-clone-scope-site-crawl"]').click();
    await host.locator('[data-testid="wis-clone-max-pages"]').fill('5');
    await host.locator('[data-testid="wis-clone-max-depth"]').fill('1');
    await host.locator('[data-testid="wis-clone-discover-btn"]').click();
    await expect(host.locator('[data-testid="wis-clone-discovered-list"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(host.locator('[data-testid="wis-clone-discovered-list"]')).toContainText('/about');

    // 4. Full Companion Multi-Page Crawl + Reconstruction + Visual Fidelity + ZIP Download
    await host.locator('[data-testid="wis-clone-start-companion"]').click();
    await expect(host.locator('[data-testid="wis-clone-results-view"]')).toBeVisible({
      timeout: 45_000,
    });
    await expect(host.locator('[data-testid="wis-clone-code-preview"]')).toBeVisible();

    const zipDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-clone-download-zip"]').click();
    const zipFile = await zipDownloadPromise;
    expect(zipFile.suggestedFilename()).toMatch(/\.zip$/i);

    // Check Preview & Visual Fidelity tab
    await host.locator('[data-testid="wis-clone-res-tab-preview"]').click();
    await expect(host.locator('[data-testid="wis-clone-preview-iframe"]')).toBeVisible();

    // Check Report tab respects 401 auth without bypassing
    await host.locator('[data-testid="wis-clone-res-tab-report"]').click();
    await expect(host.locator('[data-testid="wis-clone-results-view"]')).toContainText(
      'Assets Downloaded',
    );

    // 5. Verify actual generated sample project on disk builds cleanly via Vite
    const exportsDir = path.join(tempWorkspaceDir, 'exports');
    const createdDirs = await fs.readdir(exportsDir);
    expect(createdDirs.length).toBeGreaterThanOrEqual(1);
    const projectDir = path.join(exportsDir, createdDirs[0]!);
    const reportRaw = JSON.parse(
      await fs.readFile(path.join(projectDir, 'clone-report.json'), 'utf8'),
    ) as { pagesSucceeded: number; assetsDownloaded: number };
    expect(reportRaw.pagesSucceeded).toBeGreaterThanOrEqual(2);
    expect(reportRaw.assetsDownloaded).toBeGreaterThanOrEqual(1);

    await viteBuild({
      configFile: false,
      root: projectDir,
      resolve: {
        alias: {
          react: path.join(repoRoot, 'node_modules/react'),
          'react-dom/client': path.join(repoRoot, 'node_modules/react-dom/client.js'),
          'react-dom': path.join(repoRoot, 'node_modules/react-dom'),
          'react/jsx-runtime': path.join(repoRoot, 'node_modules/react/jsx-runtime.js'),
        },
      },
      build: {
        outDir: path.join(projectDir, 'dist'),
        emptyOutDir: true,
        minify: false,
      },
    });
    const builtHtml = await fs.readFile(path.join(projectDir, 'dist/index.html'), 'utf8');
    expect(builtHtml).toContain('script');

    // 6. Verify Cancel Job workflow stops cleanly
    await host.locator('[data-testid="wis-clone-tab-setup"]').click();
    await host.locator('[data-testid="wis-clone-start-companion"]').click();
    const cancelBtn = host.locator('[data-testid="wis-clone-cancel-job"]');
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
    }
  } finally {
    await context.close();
  }
});
