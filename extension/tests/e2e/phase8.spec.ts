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
      if (reqUrl === '/large-dom') {
        const items = Array.from({ length: 2800 }, (_, i) => `<li>Row item ${i + 1}</li>`).join('');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html lang="en"><head><title>Large DOM A11y</title></head>
          <body><main><h1>Large Tree</h1><ul>${items}</ul></main></body></html>`);
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 8 A11y Fixture</title>
        <style>
          body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #111827; padding: 24px; }
          .low-contrast { color: #9ca3af; background: #ffffff; }
          .bg-img { color: #ffffff; background-image: url("data:image/gif;base64,R0lGODlhAQABAAAAACw="); padding: 8px; }
          .no-outline { outline: none; }
        </style>
      </head>
      <body>
        <main id="fixture-main">
          <h1>Accessibility Audit Target</h1>
          <h3>Skipped heading H3</h3>
          <p class="low-contrast">Failing normal contrast paragraph</p>
          <p class="bg-img">Text over background image</p>
          <img id="missing-alt-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40" />
          <img id="decorative-img" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="" width="24" height="24" />
          <form>
            <label for="email-good">Email</label>
            <input id="email-good" type="email" />
            <input id="bad-input" type="text" />
          </form>
          <div id="bad-aria-role" role="madeupwidget">Custom</div>
          <div id="clickable-div" onclick="void 0">Clickable Div</div>
          <button id="empty-btn" class="no-outline" tabindex="2"></button>
          <div id="spa-mount"></div>
        </main>
        <script>
          window.__injectDynamicIssue = () => {
            const btn = document.createElement('button');
            btn.id = 'dynamic-empty-btn';
            document.getElementById('spa-mount').appendChild(btn);
          };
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
  server?.closeAllConnections?.();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});

test('Phase 8 E2E: lazy-loads axe-core on demand, audits WCAG 2.2 criteria, highlights, inspects, exports JSON/MD/CSV, rescans dynamic DOM, and leaves host DOM untouched', async () => {
  test.setTimeout(60_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto(`${baseUrl}/`);
    await page.bringToFront();

    const mainHtmlBefore = await page.locator('#fixture-main').innerHTML();
    await toggleExtensionOnTab(sw, `${baseUrl}/`);
    const host = page.locator('web-inspector-studio-host');

    // Open More Tools -> Accessibility
    await host.locator('[data-testid="wis-more-toggle"]').click();
    await host.locator('[data-testid="wis-tool-a11y"]').click();
    await expect(host.locator('[data-testid="wis-a11y-panel"]')).toBeVisible();

    // Verify lazy runner is NOT exposed in page MAIN world before/after load
    expect(
      await page.evaluate(() =>
        Boolean((window as unknown as { __wisAxeRunner?: unknown }).__wisAxeRunner),
      ),
    ).toBe(false);

    // Run Audit -> injects isolated a11y-runner.js cleanly and evaluates page
    await host.locator('[data-testid="wis-a11y-run"]').click();
    await expect(host.locator('[data-testid="wis-a11y-disclaimer"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(host.locator('[data-testid="wis-a11y-disclaimer"]')).toContainText('axe-core');

    // Host MAIN world remains clean and unmutated
    expect(
      await page.evaluate(() =>
        Boolean((window as unknown as { __wisAxeRunner?: unknown }).__wisAxeRunner),
      ),
    ).toBe(false);
    expect(await page.locator('#fixture-main').innerHTML()).toBe(mainHtmlBefore);

    // Verify tabs (Contrast, Keyboard, Images, Forms, ARIA, Needs Review checklist) & filters
    await host.locator('[data-testid="wis-a11y-tab-contrast"]').click();
    await expect(host.locator('[data-testid="wis-a11y-panel"]')).toContainText('contrast');

    await host.locator('[data-testid="wis-a11y-tab-needs-review"]').click();
    await expect(host.locator('[data-testid="wis-a11y-manual-checklist"]')).toBeVisible();

    await host.locator('[data-testid="wis-a11y-tab-overview"]').click();
    await host.locator('[data-testid="wis-a11y-filter-violations"]').click();
    await host.locator('[data-testid="wis-a11y-search"]').fill('alt');

    // Highlight an affected element in Shadow DOM overlay & clear cleanly
    const firstHighlight = host.locator('[data-testid^="wis-a11y-highlight-"]').first();
    await firstHighlight.click();
    await expect(host.locator('[data-testid="wis-overlay-hover"]')).toBeVisible();

    // Test JSON / Markdown / CSV downloads
    const jsonDownload = page.waitForEvent('download');
    await host.locator('[data-testid="wis-a11y-export-json"]').click();
    expect((await jsonDownload).suggestedFilename()).toBe('accessibility-report.json');

    const mdDownload = page.waitForEvent('download');
    await host.locator('[data-testid="wis-a11y-export-md"]').click();
    expect((await mdDownload).suggestedFilename()).toBe('accessibility-report.md');

    const csvDownload = page.waitForEvent('download');
    await host.locator('[data-testid="wis-a11y-export-csv"]').click();
    expect((await csvDownload).suggestedFilename()).toBe('accessibility-report.csv');

    // Clear search -> mutate SPA dynamically -> Rescan catches new control
    await host.locator('[data-testid="wis-a11y-search"]').fill('');
    await page.evaluate(() =>
      (window as unknown as { __injectDynamicIssue: () => void }).__injectDynamicIssue(),
    );
    await host.locator('[data-testid="wis-a11y-run"]').click();
    await expect(host.locator('[data-testid="wis-a11y-panel"]')).toContainText(
      'dynamic-empty-btn',
      {
        timeout: 15_000,
      },
    );

    // Inspect handoff from A11y finding jumps cleanly to Inspect panel
    await host.locator('[data-testid^="wis-a11y-inspect-"]').first().click();
    await expect(host.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('Phase 8 E2E: respects 2500-node supplemental traversal cap cleanly on large DOM pages without freezing', async () => {
  test.setTimeout(60_000);
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/large-dom`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${baseUrl}/large-dom`);
    const host = page.locator('web-inspector-studio-host');

    await host.locator('[data-testid="wis-more-toggle"]').click();
    await host.locator('[data-testid="wis-tool-a11y"]').click();
    await host.locator('[data-testid="wis-a11y-run"]').click();

    await expect(host.locator('[data-testid="wis-a11y-disclaimer"]')).toContainText('2500 nodes', {
      timeout: 20_000,
    });
  } finally {
    await context.close();
  }
});
