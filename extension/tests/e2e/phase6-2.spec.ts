import type { CompanionRuntimeSettings } from '../../../companion/src/config.js';
import { startCompanionServer } from '../../../companion/src/server.js';
import { unzipSync, strFromU8 } from 'fflate';
import fs from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let fixtureServer: Server;
let fixtureUrl = '';
let companionHandle: Awaited<ReturnType<typeof startCompanionServer>>;
const companionToken = 'phase62-e2e-token-9876543210';
let companionPort = 0;
let companionTempDir = '';

async function launchExtensionContext(
  deviceScaleFactor = 2,
): Promise<{ context: BrowserContext; sw: Worker }> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    acceptDownloads: true,
    deviceScaleFactor,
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
  await new Promise<void>((resolve) => {
    fixtureServer = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/lazy-asset.svg') {
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240"><rect width="480" height="240" fill="#10b981"/><text x="40" y="130" fill="#09090b" font-size="32" font-family="sans-serif">LAZY LOADED</text></svg>',
        );
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 6.2 HiDPI Capture Fixture</title>
        <style>
          * { box-sizing: border-box; }
          body { margin: 0; font-family: system-ui, sans-serif; background: #0b1120; color: #f8fafc; }
          header {
            position: fixed;
            top: 0; left: 0; right: 0;
            height: 56px;
            background: #1e1b4b;
            border-bottom: 1px solid #6d28d9;
            display: flex; align-items: center; padding: 0 24px;
            z-index: 20;
          }
          footer {
            position: fixed;
            bottom: 0; left: 0; right: 0;
            height: 44px;
            background: #312e81;
            display: flex; align-items: center; padding: 0 24px;
            z-index: 20;
          }
          main { padding: 80px 24px 120px; }
          .hero { padding: 48px 32px; border-radius: 12px; background: linear-gradient(135deg, #7c3aed, #2563eb); }
          .spacer { margin-top: 28px; height: 1700px; background: linear-gradient(180deg, #0f172a, #1e293b); border-radius: 12px; padding: 24px; }
        </style>
      </head>
      <body>
        <header id="sticky-top">Fixed Header</header>
        <main>
          <section class="hero">
            <h1>Sharp HiDPI Fixture</h1>
            <p>Testing lossless PNG, JPEG export, 2x DPR region cropping, fixed footer, and lazy assets.</p>
          </section>
          <section class="spacer">Middle Scroll Content</section>
          <img id="lazy-bottom" loading="lazy" src="/lazy-asset.svg" width="480" height="240" alt="Lazy loaded graphic" />
        </main>
        <footer id="sticky-bottom">Fixed Bottom Bar</footer>
      </body>
      </html>`);
    });
    fixtureServer.listen(0, '127.0.0.1', () => {
      const addr = fixtureServer.address();
      if (addr && typeof addr === 'object') {
        fixtureUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  companionTempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wis-phase62-e2e-'));
  const settings: CompanionRuntimeSettings = {
    host: '127.0.0.1',
    port: 0,
    token: companionToken,
    approvedRootDir: companionTempDir,
    allowPrivateNetworksDefault: true,
    configPath: path.join(companionTempDir, 'config.json'),
  };
  companionHandle = await startCompanionServer(settings);
  companionPort = companionHandle.port;
});

test.afterAll(async () => {
  await companionHandle?.close();
  fixtureServer?.closeAllConnections?.();
  await new Promise<void>((resolve) => fixtureServer.close(() => resolve()));
  if (companionTempDir) {
    await fs.rm(companionTempDir, { recursive: true, force: true });
  }
});

test('Phase 6.2 E2E: preserves 2x HiDPI resolution, JPEG quality export, accurate region crop, full-page stitch, ZIP integrity, and Companion HiDPI', async () => {
  test.setTimeout(90_000);
  const { context, sw } = await launchExtensionContext(2);
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.goto(`${fixtureUrl}/`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${fixtureUrl}/`);
    const host = page.locator('web-inspector-studio-host');
    await host.locator('[data-testid="wis-tool-capture"]').click();
    await expect(host.locator('[data-testid="wis-capture-panel"]')).toBeVisible();

    // 1. Default PNG lossless viewport capture preserves exact Chrome captureVisibleTab resolution
    //    (e.g. 1280x760 on 1x OS display even when DPR=2 is emulated, or 2560x1520 on native Retina)
    await expect(host.locator('[data-testid="wis-capture-jpeg-quality"]')).toHaveCount(0);
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-metadata"]')).toBeVisible({
      timeout: 15_000,
    });
    const visMeta = await host.locator('[data-testid="wis-capture-metadata"]').innerText();
    const dimMatch = /(\d+)\s+×\s+(\d+)\s+px/.exec(visMeta);
    expect(dimMatch).not.toBeNull();
    if (!dimMatch) throw new Error(`Unexpected metadata: ${visMeta}`);
    const visWidth = Number(dimMatch[1]);
    const visHeight = Number(dimMatch[2]);
    expect(visWidth === 1280 || visWidth === 2560).toBe(true);
    expect(visHeight === 760 || visHeight === 1520).toBe(true);
    const backingRatio = visWidth / 1280;
    expect(visMeta).toContain('PNG');
    expect(visMeta).toContain('DPR 2x');
    expect(await host.locator('[data-testid="wis-capture-completeness"]').innerText()).toBe(
      'Complete',
    );
    await host.locator('[data-testid="wis-capture-save-library"]').click();
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(1);

    // 2. JPEG selection reveals quality slider & saves/downloads .jpg cleanly
    await host.locator('[data-testid="wis-capture-format-jpeg"]').click();
    await expect(host.locator('[data-testid="wis-capture-jpeg-quality"]')).toBeVisible();
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-metadata"]')).toContainText('JPEG', {
      timeout: 15_000,
    });
    const jpgDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-capture-download"]').click();
    const jpgDownload = await jpgDownloadPromise;
    expect(jpgDownload.suggestedFilename()).toMatch(/\.jpg$/i);
    await host.locator('[data-testid="wis-capture-save-library"]').click();
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(2);

    // Export ZIP and verify both .png and .jpg plus manifest are intact
    const zipPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-capture-export-zip"]').click();
    const zipDownload = await zipPromise;
    const zipPath = await zipDownload.path();
    expect(zipPath).toBeTruthy();
    if (!zipPath) throw new Error('Missing ZIP download path');
    const zipBytes = await fs.readFile(zipPath);
    const unzipped = unzipSync(new Uint8Array(zipBytes));
    const names = Object.keys(unzipped);
    expect(names.some((n) => n.endsWith('.png'))).toBe(true);
    expect(names.some((n) => n.endsWith('.jpg'))).toBe(true);
    expect(names).toContain('captures-manifest.json');
    const manifestJson = JSON.parse(strFromU8(unzipped['captures-manifest.json']!)) as Array<{
      width: number;
      height: number;
    }>;
    expect(manifestJson.every((m) => m.width === visWidth && m.height === visHeight)).toBe(true);

    // 3. Switch back to PNG and test Region crop using bitmap ratio (prevents double-DPR bug!)
    const expectedRegW = Math.round(300 * backingRatio);
    const expectedRegH = Math.round(200 * backingRatio);
    await host.locator('[data-testid="wis-capture-format-png"]').click();
    await host.locator('[data-testid="wis-capture-mode-region"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-region-overlay"]')).toBeVisible();
    await page.mouse.move(100, 100);
    await page.mouse.down();
    await page.mouse.move(400, 300); // 300 x 200 CSS px
    await page.mouse.up();
    await expect(host.locator('[data-testid="wis-capture-metadata"]')).toContainText(
      `${expectedRegW} × ${expectedRegH} px`,
      {
        timeout: 15_000,
      },
    );

    // 4. Full-page stitch preserves native compositor width & restores scroll/fixed bars
    await host.locator('[data-testid="wis-capture-mode-full-page"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-run"]')).toBeVisible({ timeout: 30_000 });
    const fullMeta = await host.locator('[data-testid="wis-capture-metadata"]').innerText();
    expect(fullMeta).toContain(`${visWidth} ×`);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(
      await page.evaluate(() => ({
        topVis: getComputedStyle(document.getElementById('sticky-top')!).visibility,
        botVis: getComputedStyle(document.getElementById('sticky-bottom')!).visibility,
      })),
    ).toEqual({ topVis: 'visible', botVis: 'visible' });

    // 5. Configure Companion connection via Clone Page & run High-Res Companion capture (2880x1800)
    await host.locator('[data-testid="wis-tool-clone-page"]').click();
    await host.locator('[data-testid="wis-clone-settings-toggle"]').click();
    await host.locator('[data-testid="wis-clone-port-input"]').fill(String(companionPort));
    await host.locator('[data-testid="wis-clone-token-input"]').fill(companionToken);
    await host.locator('[data-testid="wis-clone-allow-private"]').check();
    await host.locator('[data-testid="wis-clone-save-config"]').click();
    await expect(host.locator('[data-testid="wis-clone-companion-status"]')).toContainText(
      'Companion Connected',
      { timeout: 10_000 },
    );

    await host.locator('[data-testid="wis-tool-capture"]').click();
    const companionBtn = host.locator('[data-testid="wis-capture-backend-companion"]');
    await expect(companionBtn).toBeEnabled({ timeout: 10_000 });
    await companionBtn.click();
    await host.locator('[data-testid="wis-capture-companion-viewport"]').selectOption('1440');
    await host.locator('[data-testid="wis-capture-companion-dpr"]').selectOption('2');
    await host.locator('[data-testid="wis-capture-mode-visible"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();

    await expect(host.locator('[data-testid="wis-capture-metadata"]')).toContainText(
      '2880 × 1800 px',
      {
        timeout: 30_000,
      },
    );
    const compMeta = await host.locator('[data-testid="wis-capture-metadata"]').innerText();
    expect(compMeta).toContain('DPR 2x');
    expect(compMeta).toContain('Companion Chromium');
  } finally {
    await context.close();
  }
});
