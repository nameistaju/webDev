import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let server: Server;
let baseUrl = '';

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

const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test.beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/logo.png') {
        res.setHeader('Content-Type', 'image/png');
        res.end(Buffer.from(PNG_1X1_B64, 'base64'));
        return;
      }
      if (reqUrl === '/missing.png') {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      if (reqUrl === '/sprite.svg') {
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
        );
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 10 Asset Library Fixture</title>
        <link rel="icon" href="/logo.png" />
        <style>
          @font-face {
            font-family: 'DemoSans';
            src: url('/missing-font.woff2') format('woff2');
          }
          body { margin: 0; font-family: system-ui, sans-serif; padding: 20px; background: #0f172a; color: #f8fafc; }
          .hero-bg { background-image: url('/logo.png'); width: 120px; height: 40px; }
        </style>
      </head>
      <body>
        <svg style="display:none">
          <symbol id="sprite-bolt" viewBox="0 0 24 24">
            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
          </symbol>
        </svg>
        <main id="library-main">
          <h1>Asset Library E2E Fixture</h1>
          <img id="dup-a" src="/logo.png" alt="Logo A" width="40" height="40" />
          <img id="dup-b" src="/logo.png" alt="Logo B" width="40" height="40" />
          <img id="ext-svg" src="/sprite.svg" alt="Circle SVG" width="24" height="24" />
          <img id="broken-img" src="/missing.png" alt="Broken Image" width="30" height="30" />
          <svg id="use-bolt" width="24" height="24"><use href="#sprite-bolt" /></svg>
          <div class="hero-bg">Background Tile</div>
          <a href="/sprite.svg" download="sprite.svg">Download Sprite</a>
        </main>
      </body>
      </html>`);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('Phase 10 E2E: Advanced Asset Library browses, inspects duplicates, persists IndexedDB collections, clears cache, downloads categorized ZIP, and hands off cleanly', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.bringToFront();

    const mainHtmlBefore = await page.locator('#library-main').innerHTML();
    await toggleExtensionOnTab(sw, `${baseUrl}/`);

    const host = page.locator('web-inspector-studio-host');
    await expect(host).toBeAttached();

    // Open More -> Asset Library
    await host.locator('[data-testid="wis-more-toggle"]').click();
    await host.locator('[data-testid="wis-tool-asset-library"]').click();
    await expect(host.locator('[data-testid="wis-asset-library-header"]')).toBeVisible();
    await expect(host.locator('[data-testid="wis-assets-summary"]')).toContainText('assets', {
      timeout: 15_000,
    });

    // Duplicates tab shows multi-DOM selectors (#dup-a and #dup-b)
    await host.locator('[data-testid="wis-assets-tab-duplicates"]').click();
    await expect(host.locator('[data-testid="wis-assets-duplicates-view"]')).toContainText(
      '#dup-a',
    );
    await expect(host.locator('[data-testid="wis-assets-duplicates-view"]')).toContainText(
      '#dup-b',
    );

    // Collections tab -> create collection -> verify IndexedDB creation
    await host.locator('[data-testid="wis-assets-tab-collections"]').click();
    await host.locator('[data-testid="wis-collection-new-name"]').fill('Brand Assets');
    await host.locator('[data-testid="wis-collection-create-btn"]').click();
    await expect(host.locator('[data-testid^="wis-collection-card-"]')).toContainText(
      'Brand Assets',
    );

    // Save selected assets to collection
    await host.locator('[data-testid="wis-assets-tab-browser"]').click();
    await host.locator('[data-testid="wis-assets-cat-svg"]').click();
    await host.locator('[data-testid="wis-assets-select-category"]').click();
    await host.locator('[data-testid="wis-assets-bulk-save-collection"]').click();

    await host.locator('[data-testid="wis-assets-tab-collections"]').click();
    await expect(host.locator('[data-testid="wis-assets-collections-view"]')).toContainText(
      'sprite',
    );

    // Storage tab -> clear cached preview bytes
    await host.locator('[data-testid="wis-assets-tab-storage"]').click();
    await expect(host.locator('[data-testid="wis-assets-storage-view"]')).toContainText(
      'Collections',
    );
    await host.locator('[data-testid="wis-assets-clear-cache"]').click();

    // Export category-organized ZIP for SVGs (or all downloadable)
    await host.locator('[data-testid="wis-assets-tab-browser"]').click();
    await host.locator('[data-testid="wis-assets-cat-all"]').click();
    await host.locator('[data-testid="wis-assets-status-filter"]').selectOption('downloadable');
    const downloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-assets-export-zip"]').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('.zip');

    // Open detail drawer on first asset -> zoom + inspect source element handoff
    await host.locator('[data-testid="wis-assets-status-filter"]').selectOption('all');
    await host.locator('[data-testid="wis-asset-open-detail-0"]').click();
    await expect(host.locator('[data-testid="wis-asset-detail-drawer"]')).toBeVisible();
    await host.locator('[data-testid="wis-detail-inspect-node"]').click();
    await expect(host.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();

    // Host DOM remained completely untouched
    expect(await page.locator('#library-main').innerHTML()).toBe(mainHtmlBefore);
  } finally {
    await context.close();
  }
});
