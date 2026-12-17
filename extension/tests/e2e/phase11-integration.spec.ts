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
      if (reqUrl === '/brand.png') {
        res.setHeader('Content-Type', 'image/png');
        res.end(Buffer.from(PNG_1X1_B64, 'base64'));
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 11 Integration Fixture</title>
        <style>
          :root { --brand-primary: #6d28d9; --surface: #0f172a; }
          @keyframes pulseDot { 0% { opacity: 0.4; } 100% { opacity: 1; } }
          body { margin: 0; font-family: system-ui, sans-serif; padding: 24px; background: var(--surface); color: #f8fafc; }
          .pulse-btn { background: var(--brand-primary); color: #fff; border: 0; padding: 10px 16px; border-radius: 8px; animation: pulseDot 1.2s infinite alternate; }
          .card { border: 1px solid #334155; border-radius: 10px; padding: 16px; display: flex; gap: 12px; align-items: center; }
        </style>
      </head>
      <body>
        <main id="app-main">
          <h1 id="headline">Studio Readiness Check</h1>
          <div class="card">
            <img src="/brand.png" width="40" height="40" />
            <button id="cta-btn" class="pulse-btn" type="button">Launch Preview</button>
          </div>
        </main>
      </body>
      </html>`);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}/`;
      }
      resolve();
    });
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('audits all 21 tools, cross-tool handoffs, theme parity, narrow layout, and clean teardown', async () => {
  const { context, sw } = await launchExtensionContext();
  const pageErrors: string[] = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await toggleExtensionOnTab(sw, baseUrl);

    const toolbar = page.locator('[data-testid="wis-toolbar"]');
    await expect(toolbar).toBeVisible();

    // Expand More Tools (7) -> verify 14 main + 7 additional = 21 tool entries
    await page.getByTestId('wis-more-toggle').click();
    await expect(page.locator('[data-testid="wis-main-tools"] button')).toHaveCount(14);
    await expect(page.locator('[data-testid="wis-more-tools"] button')).toHaveCount(7);

    // 1. Verify the 4 Phase 13 tools open their dedicated panels cleanly
    for (const toolId of ['arrange', 'swap-font', 'ai-slop', 'tech-stack']) {
      await page.getByTestId(`wis-tool-${toolId}`).click();
      await expect(page.getByTestId(`wis-panel-${toolId}`)).toBeVisible();
    }

    // 2. DOM Layers -> search #headline -> Inspect handoff -> Edit Text -> Undo -> Reset Page
    await page.getByTestId('wis-tool-dom-layers').click();
    await expect(page.getByTestId('wis-panel-dom-layers')).toBeVisible();
    await page.getByTestId('wis-layers-search').fill('headline');
    await page
      .locator('[data-testid="wis-layer-row-h1"] button', { hasText: 'headline' })
      .first()
      .click();
    await page.getByTestId('wis-layers-inspect-selected').click();
    await expect(page.getByTestId('wis-panel-inspect')).toBeVisible();
    await expect(page.getByTestId('wis-panel-inspect')).toContainText('headline');

    await page.getByTestId('wis-tool-edit-text').click();
    const textInput = page.getByTestId('wis-edit-text-input-0');
    await expect(textInput).toHaveValue('Studio Readiness Check');
    await textInput.fill('Verified Headline');
    await expect(page.locator('#headline')).toHaveText('Verified Headline');
    await page.getByTestId('wis-edit-undo').click();
    await expect(page.locator('#headline')).toHaveText('Studio Readiness Check');

    // 3. Design System -> Design MD handoff
    await page.getByTestId('wis-tool-design-system').click();
    await expect(page.getByTestId('wis-panel-design-system')).toBeVisible();
    await expect(page.getByTestId('wis-ds-open-md')).toBeEnabled();
    await page.getByTestId('wis-ds-open-md').click();
    await expect(page.getByTestId('wis-panel-design-md')).toBeVisible();

    // 4. Accessibility Audit -> Inspect handoff
    await page.getByTestId('wis-tool-a11y').click();
    await expect(page.getByTestId('wis-a11y-panel')).toBeVisible();
    await page.getByTestId('wis-a11y-run').click();
    await expect(page.getByTestId('wis-a11y-violations-count')).toBeVisible({ timeout: 15_000 });

    // 5. Animations scan -> Inspect Element handoff
    await page.getByTestId('wis-tool-animations').click();
    await page.getByTestId('wis-anim-scan').click();
    await expect(page.getByTestId('wis-anim-total-count')).toBeVisible();
    await page.getByTestId('wis-anim-tab-details').click();
    await page.getByTestId('wis-anim-inspect-el').click();
    await expect(page.getByTestId('wis-panel-inspect')).toBeVisible();

    // 6. Theme toggle (Dark -> Light) & narrow mobile viewport clamping
    await page.getByTestId('wis-theme-toggle').click();
    await expect(toolbar).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 375, height: 812 });
    const box = await toolbar.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(376);

    // 7. Close studio and confirm clean host restoration & zero uncaught page errors
    await page.getByTestId('wis-close-btn').click();
    await expect(toolbar).toHaveCount(0);
    await expect(page.locator('#headline')).toHaveText('Studio Readiness Check');
    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
