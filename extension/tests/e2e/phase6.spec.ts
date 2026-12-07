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

test.beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      res.setHeader('Content-Type', 'text/html; charset=utf-8');

      if (reqUrl === '/variant-b') {
        res.end(`<!doctype html>
        <html lang="en">
        <head>
          <title>Phase 6 Visual Diff Variant B</title>
          <style>
            body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; }
            .hero { padding: 48px 32px; background: linear-gradient(135deg, #059669, #0284c7); }
            .cta { background: #f59e0b; color: #111827; padding: 14px 28px; border-radius: 10px; border: 0; font-weight: 700; }
          </style>
        </head>
        <body>
          <section class="hero">
            <h1>Candidate Visual Surface B</h1>
            <p>Noticeably shifted gradient and CTA styling for pixel comparison verification.</p>
            <button class="cta" type="button">Compare Me</button>
          </section>
        </body>
        </html>`);
        return;
      }

      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 6 Capture & Responsive Fixture</title>
        <style>
          * { box-sizing: border-box; }
          body { margin: 0; font-family: system-ui, sans-serif; background: #0b1120; color: #f8fafc; }
          header {
            position: fixed;
            top: 0; left: 0; right: 0;
            height: 52px;
            background: #1e1b4b;
            border-bottom: 1px solid #4c1d95;
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 0 24px;
            z-index: 20;
          }
          main { padding: 80px 24px 48px; }
          .hero {
            padding: 40px 28px;
            border-radius: 14px;
            background: linear-gradient(135deg, #6d28d9, #2563eb);
          }
          .overflow-banner {
            margin-top: 24px;
            width: 920px;
            padding: 16px;
            background: #9f1239;
            border-radius: 8px;
          }
          .tall-spacer {
            margin-top: 28px;
            height: 1550px;
            border-radius: 12px;
            background: linear-gradient(180deg, #1e293b 0%, #312e81 50%, #0f172a 100%);
            padding: 24px;
          }
          @media (min-width: 768px) {
            .hero { padding: 56px 40px; }
          }
          @media (max-width: 600px) {
            .hero h1 { font-size: 22px; }
          }
        </style>
      </head>
      <body>
        <header id="sticky-bar">
          <strong>Studio Fixture Header</strong>
          <nav><a href="#top" style="color: #c4b5fd;">Home</a></nav>
        </header>
        <main>
          <section class="hero">
            <h1>Baseline Visual Surface A</h1>
            <p>Used to verify visible capture, full-page scroll stitch, region crop, responsive breakpoints, and pixel diffing.</p>
          </section>
          <div class="overflow-banner">Intentional 920px wide banner for responsive overflow audit</div>
          <section class="tall-spacer">Tall scrollable section for scroll-and-stitch capture testing</section>
        </main>
        <script>
          window.__respScriptExecuted = (window.__respScriptExecuted || 0) + 1;
        </script>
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
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('Phase 6: captures visible, full-page stitched, and region PNGs, persists in IndexedDB, and exports ZIP', async () => {
  test.setTimeout(60_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    page.on('pageerror', (err) => console.error('PAGEERROR:', err));
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.goto(`${baseUrl}/`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${baseUrl}/`);
    const host = page.locator('web-inspector-studio-host');
    await expect(host.locator('[data-testid="wis-tool-capture"]')).toBeVisible();

    // 1. Visible viewport capture -> Save to IndexedDB -> Reload persistence -> Rename -> Export ZIP
    await host.locator('[data-testid="wis-tool-capture"]').click();
    await expect(host.locator('[data-testid="wis-capture-panel"]')).toBeVisible();
    await host.locator('[data-testid="wis-capture-run"]').click();

    await expect
      .poll(
        async () => {
          const errCount = await host.locator('[data-testid="wis-capture-error"]').count();
          if (errCount > 0) {
            return `ERR:${await host.locator('[data-testid="wis-capture-error"]').innerText()}`;
          }
          const imgCount = await host.locator('[data-testid="wis-capture-preview"] img').count();
          return imgCount > 0 ? 'IMG' : 'WAITING';
        },
        { timeout: 10_000 },
      )
      .toBe('IMG');

    const downloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-capture-download"]').click();
    const pngDownload = await downloadPromise;
    expect(pngDownload.suggestedFilename()).toMatch(/\.png$/i);

    await host.locator('[data-testid="wis-capture-save-library"]').click();
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(1);

    // Reload page & verify IndexedDB capture persisted across reloads inside extension origin
    await page.reload();
    await page.bringToFront();
    await toggleExtensionOnTab(sw, `${baseUrl}/`);
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(1);

    // Export ZIP of saved captures
    const zipPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-capture-export-zip"]').click();
    const zipDownload = await zipPromise;
    expect(zipDownload.suggestedFilename()).toBe('web-inspector-captures.zip');

    // 2. Full-page scroll-and-stitch capture
    await host.locator('[data-testid="wis-capture-mode-full-page"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-preview"] img')).toBeVisible({
      timeout: 25_000,
    });
    // Wait until capturing finishes (button returns to idle)
    await expect(host.locator('[data-testid="wis-capture-run"]')).toBeVisible({ timeout: 25_000 });
    const fullMetaText = await host.locator('[data-testid="wis-capture-panel"]').innerText();
    expect(fullMetaText).toMatch(/slices/i);
    // Scroll position & fixed header visibility must be restored after capture
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(scrollAfter).toBe(0);
    const headerVisible = await page.evaluate(() => {
      const el = document.getElementById('sticky-bar');
      return el ? getComputedStyle(el).visibility : '';
    });
    expect(headerVisible).toBe('visible');

    // 3. Region marquee crop capture
    await host.locator('[data-testid="wis-capture-mode-region"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();
    const regionOverlay = host.locator('[data-testid="wis-capture-region-overlay"]');
    await expect(regionOverlay).toBeVisible();

    await page.mouse.move(120, 120);
    await page.mouse.down();
    await page.mouse.move(420, 320);
    await page.mouse.up();

    await expect(regionOverlay).toBeHidden();
    await expect(host.locator('[data-testid="wis-capture-preview"] img')).toBeVisible({
      timeout: 15_000,
    });

    // Delete saved IndexedDB item cleanly
    await host.locator('[data-testid^="wis-delete-capture-"]').first().click();
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Phase 6: Responsive testing audits overflow & @media breakpoints, saves custom presets, and runs Visual Diff', async () => {
  test.setTimeout(60_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.goto(`${baseUrl}/`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${baseUrl}/`);
    const host = page.locator('web-inspector-studio-host');

    // Open Responsive panel in Simulated Preview Frame mode
    await host.locator('[data-testid="wis-tool-responsive"]').click();
    await expect(host.locator('[data-testid="wis-responsive-panel"]')).toBeVisible();

    // Select 390x844 mobile preset in simulated frame
    await host.locator('[data-testid="wis-resp-preset-iphone-14"]').click();
    await expect(host.locator('[data-testid="wis-resp-iframe-primary"]')).toBeVisible();

    // Add custom preset
    await host.locator('[data-testid="wis-resp-add-preset-toggle"]').click();
    await host.locator('[data-testid="wis-resp-custom-name"]').fill('QA Narrow');
    await host.locator('[data-testid="wis-resp-custom-width"]').fill('520');
    await host.locator('[data-testid="wis-resp-custom-height"]').fill('780');
    await host.locator('[data-testid="wis-resp-custom-save"]').click();

    await expect(host.locator('[data-testid="wis-responsive-panel"]')).toContainText(
      'QA Narrow (520×780)',
    );

    // Check Breakpoints tab & Issues tab (simulated 520px triggers horizontal overflow from 920px banner)
    await host.locator('[data-testid="wis-resp-tab-breakpoints"]').click();
    await expect(host.locator('[data-testid="wis-responsive-panel"]')).toContainText(
      'min-width: 768px',
    );
    await host.locator('[data-testid="wis-resp-tab-issues"]').click();
    await expect(host.locator('[data-testid="wis-resp-overflow-badge"]')).toContainText(
      /Overflow/i,
    );

    // Real tab resize test mode
    await host.locator('[data-testid="wis-resp-mode-real"]').click();
    await host.locator('[data-testid="wis-resp-preset-laptop-1366"]').click();

    // Capture Baseline A on / via Capture tool and save to IndexedDB
    await host.locator('[data-testid="wis-tool-capture"]').click();
    await host.locator('[data-testid="wis-capture-run"]').click();
    await expect(host.locator('[data-testid="wis-capture-save-library"]')).toBeVisible({
      timeout: 15_000,
    });
    await host.locator('[data-testid="wis-capture-save-library"]').click();
    await expect(host.locator('[data-testid^="wis-saved-capture-"]')).toHaveCount(1);

    // Navigate to /variant-b, reopen toolbar, compare saved / baseline vs live /variant-b capture
    await page.goto(`${baseUrl}/variant-b`);
    await page.bringToFront();
    await toggleExtensionOnTab(sw, `${baseUrl}/variant-b`);

    if (!(await host.locator('[data-testid="wis-tool-visual-diff"]').isVisible())) {
      await host.locator('[data-testid="wis-more-toggle"]').click();
    }
    await host.locator('[data-testid="wis-tool-visual-diff"]').click();
    await expect(host.locator('[data-testid="wis-visual-diff-panel"]')).toBeVisible();

    const baselineSelect = host.locator('[data-testid="wis-diff-select-baseline"]');
    const firstOptionVal = await baselineSelect.locator('option').nth(1).getAttribute('value');
    expect(firstOptionVal).toBeTruthy();
    if (firstOptionVal) {
      await baselineSelect.selectOption(firstOptionVal);
    }
    await host.locator('[data-testid="wis-diff-capture-candidate"]').click();

    await expect(host.locator('[data-testid="wis-diff-result-image"]')).toBeVisible({
      timeout: 15_000,
    });
    const pctText = await host.locator('[data-testid="wis-diff-changed-pct"]').innerText();
    expect(parseFloat(pctText)).toBeGreaterThan(1);

    // Switch through all comparison views cleanly
    await host.locator('[data-testid="wis-diff-mode-side-by-side"]').click();
    await host.locator('[data-testid="wis-diff-mode-overlay"]').click();
    await expect(host.locator('[data-testid="wis-diff-overlay-slider"]')).toBeVisible();
    await host.locator('[data-testid="wis-diff-mode-split"]').click();
    await expect(host.locator('[data-testid="wis-diff-split-slider"]')).toBeVisible();
    await host.locator('[data-testid="wis-diff-mode-diff"]').click();

    // Save comparison to IndexedDB and download Diff PNG
    await host.locator('[data-testid="wis-diff-save"]').click();
    await expect(host.locator('[data-testid^="wis-saved-comparison-"]')).toHaveCount(1);

    const diffDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-diff-download-png"]').click();
    const diffPng = await diffDownloadPromise;
    expect(diffPng.suggestedFilename()).toMatch(/\.png$/i);
  } finally {
    await context.close();
  }
});
