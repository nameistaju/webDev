import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

// Valid 1x1 transparent PNG
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const TINY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="12" fill="#8b5cf6"/></svg>';

let mainServer: Server;
let crossServer: Server;
let mainUrl = '';
let crossUrl = '';

function buildMainHtml(crossBase: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Phase 4 Asset Intelligence Fixture</title>
  <link rel="icon" href="/favicon.png" type="image/png" />
  <link rel="stylesheet" href="${crossBase}/blocked-cors.css" />
  <style>
    @font-face {
      font-family: "LocalSans";
      font-weight: 500;
      font-style: normal;
      src: url('/font.woff2') format('woff2');
    }
    body { margin: 0; padding: 20px; font-family: "LocalSans", system-ui, sans-serif; }
    main { max-width: 480px; }
    .multi-bg {
      width: 120px;
      height: 60px;
      background-image: url('/bg-1.png'), linear-gradient(90deg, #111, #333), url('/bg-2.png');
    }
  </style>
</head>
<body>
  <main>
    <img src="/hero.png" alt="Hero Banner" width="80" height="40" />
    <img src="/hero.png" alt="Duplicate Hero" width="80" height="40" />
    <img src="/ext-vector.svg" alt="Vector Diagram" width="32" height="32" />
    <svg id="inline-brand-svg" width="64" height="64" viewBox="0 0 64 64" aria-label="Brand Emblem">
      <title>Brand Emblem</title>
      <rect x="4" y="4" width="56" height="56" rx="12" fill="#7c3aed" />
    </svg>
    <div class="multi-bg">Multi BG</div>
    <video poster="/poster.png" width="120" height="68">
      <source src="/clip.mp4" type="video/mp4" />
    </video>
    <audio>
      <source src="/tone.mp3" type="audio/mpeg" />
    </audio>
    <nav>
      <a href="/pricing">Pricing Route</a>
      <a href="/files/manual.pdf">Download Manual</a>
    </nav>
    <div id="spa-mount"></div>
    <button id="add-dynamic-img" type="button">Add Dynamic Image</button>
  </main>
  <script>
    document.getElementById('add-dynamic-img').addEventListener('click', () => {
      const img = document.createElement('img');
      img.src = '/dynamic-added.png';
      img.alt = 'Dynamic Added Image';
      document.getElementById('spa-mount').appendChild(img);
    });
  </script>
</body>
</html>`;
}

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  sw: Worker;
}> {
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
  if (!sw) {
    sw = await context.waitForEvent('serviceworker');
  }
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
    crossServer = createServer((req, res) => {
      if (req.url === '/blocked-cors.css') {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end('.cross-only { color: #123456; }');
        return;
      }
      res.statusCode = 404;
      res.end('Not found');
    });
    crossServer.listen(0, '127.0.0.1', () => {
      const addr = crossServer.address();
      if (addr && typeof addr === 'object') {
        crossUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  await new Promise<void>((resolve) => {
    mainServer = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(buildMainHtml(crossUrl));
      } else if (reqUrl.endsWith('.png')) {
        res.setHeader('Content-Type', 'image/png');
        res.end(TINY_PNG);
      } else if (reqUrl === '/ext-vector.svg') {
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(TINY_SVG);
      } else if (reqUrl === '/font.woff2') {
        res.setHeader('Content-Type', 'font/woff2');
        res.end(Buffer.from('wOF2dummy'));
      } else if (reqUrl === '/clip.mp4') {
        res.setHeader('Content-Type', 'video/mp4');
        res.end(Buffer.from('mp4dummy'));
      } else if (reqUrl === '/tone.mp3') {
        res.setHeader('Content-Type', 'audio/mpeg');
        res.end(Buffer.from('mp3dummy'));
      } else if (reqUrl === '/files/manual.pdf') {
        res.setHeader('Content-Type', 'application/pdf');
        res.end(Buffer.from('%PDF-1.4\n'));
      } else {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<!doctype html><html><body><p>Pricing Page</p></body></html>');
      }
    });
    mainServer.listen(0, '127.0.0.1', () => {
      const addr = mainServer.address();
      if (addr && typeof addr === 'object') {
        mainUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.afterAll(async () => {
  mainServer.closeAllConnections?.();
  crossServer.closeAllConnections?.();
  await Promise.all([
    new Promise<void>((resolve) => mainServer.close(() => resolve())),
    new Promise<void>((resolve) => crossServer.close(() => resolve())),
  ]);
});

test.describe('Phase 4 Asset Intelligence Engine E2E', () => {
  test('extracts all categories, handles duplicates, filters/search, SPA rescan, and exports individual, JSON, CSV, and ZIP assets', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${mainUrl}/`, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, `${mainUrl}/`);
      await expect(page.locator('[data-testid="wis-toolbar"]')).toBeVisible();

      // Drag toolbar cleanly to top-right so left-side SPA controls remain uncovered
      const handleBox = await page.locator('[data-testid="wis-drag-handle"]').boundingBox();
      await page.mouse.move(handleBox!.x + 20, handleBox!.y + 10);
      await page.mouse.down();
      await page.mouse.move(710, 32, { steps: 5 });
      await page.mouse.up();

      // Activate Assets tool
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-panel-assets"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-assets-summary"]')).toContainText('assets', {
        timeout: 10000,
      });

      // Verify CORS stylesheet limitation reported honestly
      await expect(page.locator('[data-testid="wis-assets-limitations"]')).toContainText('CORS');

      // Check category counts cover raster, svg, icon, font, video, audio, bg, document
      await expect(page.locator('[data-testid="wis-assets-cat-raster-image"]')).not.toContainText(
        '(0)',
      );
      await expect(page.locator('[data-testid="wis-assets-cat-svg"]')).not.toContainText('(0)');
      await expect(page.locator('[data-testid="wis-assets-cat-icon"]')).not.toContainText('(0)');
      await expect(page.locator('[data-testid="wis-assets-cat-font"]')).not.toContainText('(0)');
      await expect(page.locator('[data-testid="wis-assets-cat-video"]')).not.toContainText('(0)');
      await expect(page.locator('[data-testid="wis-assets-cat-audio"]')).not.toContainText('(0)');
      await expect(page.locator('[data-testid="wis-assets-cat-background-image"]')).toContainText(
        '(2)',
      );
      await expect(page.locator('[data-testid="wis-assets-cat-document"]')).toContainText('(1)');

      // Search & duplicate count for hero.png (×2)
      await page.locator('[data-testid="wis-assets-search"]').fill('hero.png');
      await expect(page.locator('[data-testid="wis-asset-item-0"]')).toContainText('×2');
      await expect(page.locator('[data-testid="wis-asset-item-1"]')).toHaveCount(0);

      // Verify pricing route was NOT misclassified as an asset
      await page.locator('[data-testid="wis-assets-search"]').fill('pricing');
      await expect(page.locator('[data-testid="wis-assets-empty"]')).toBeVisible();
      await page.locator('[data-testid="wis-assets-search"]').fill('');

      // Individual file download
      await page.locator('[data-testid="wis-assets-cat-document"]').click();
      const singleDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-asset-download-0"]').click();
      const singleDl = await singleDlPromise;
      expect(singleDl.suggestedFilename()).toBe('manual.pdf');
      await expect(page.locator('[data-testid="wis-asset-feedback-0"]')).toContainText(
        'Downloaded',
      );

      // JSON & CSV exports
      await page.locator('[data-testid="wis-assets-cat-all"]').click();
      const jsonDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-assets-export-json"]').click();
      const jsonDl = await jsonDlPromise;
      expect(jsonDl.suggestedFilename()).toBe('web-inspector-assets.json');

      const csvDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-assets-export-csv"]').click();
      const csvDl = await csvDlPromise;
      expect(csvDl.suggestedFilename()).toBe('web-inspector-assets.csv');

      // ZIP export with selected items
      await page.locator('[data-testid="wis-asset-select-0"]').check();
      await page.locator('[data-testid="wis-asset-select-1"]').check();
      const zipDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-assets-export-zip"]').click();
      const zipDl = await zipDlPromise;
      expect(zipDl.suggestedFilename()).toBe('web-inspector-assets.zip');
      const zipPath = await zipDl.path();
      if (zipPath) {
        const buf = await readFile(zipPath);
        // ZIP local file header signature: PK\x03\x04
        expect(buf[0]).toBe(0x50);
        expect(buf[1]).toBe(0x4b);
      }

      // Dynamic SPA addition + Rescan + Cancel/Grid toggle
      await page.locator('#add-dynamic-img').click();
      await page.locator('[data-testid="wis-assets-rescan"]').click();
      await page.locator('[data-testid="wis-assets-search"]').fill('dynamic-added.png');
      await expect(page.locator('[data-testid="wis-asset-item-0"]')).toBeVisible();

      // View mode toggle & Theme switch
      await page.locator('[data-testid="wis-assets-view-toggle"]').click();
      await page.locator('[data-testid="wis-theme-toggle"]').click();
      await expect(page.locator('[data-testid="wis-toolbar"]')).toHaveAttribute(
        'data-theme',
        'light',
      );

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('renders Asset Library cleanly on mobile viewport (375x812) and handles scan cancellation', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`${mainUrl}/`, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, `${mainUrl}/`);
      // Inject enough nodes so clicking Cancel during a multi-batch rAF scan intercepts reliably
      await page.evaluate(() => {
        const host = document.createElement('div');
        for (let i = 0; i < 2200; i += 1) {
          const span = document.createElement('span');
          host.appendChild(span);
        }
        document.body.appendChild(host);
      });

      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-panel-assets"]')).toBeVisible();
      const cancelBtn = page.locator('[data-testid="wis-assets-cancel"]');
      await expect(cancelBtn).toBeVisible();
      await cancelBtn.click();
      await expect(page.locator('[data-testid="wis-assets-summary"]')).toContainText(
        'Scan cancelled',
      );
      await page.locator('[data-testid="wis-assets-rescan"]').click();
      await expect(page.locator('[data-testid="wis-assets-summary"]')).toContainText('assets', {
        timeout: 10000,
      });

      const box = await page.locator('[data-testid="wis-toolbar"]').boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      expect(box!.y + box!.height).toBeLessThanOrEqual(812);
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
