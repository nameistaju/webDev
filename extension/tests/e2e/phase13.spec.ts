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
    server = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 13 All-21 Tools Fixture</title>
        <meta name="generator" content="WordPress 6.6" />
        <style>
          :root { --brand: #6d28d9; }
          body { margin: 0; font-family: Arial, sans-serif; background: #08090a; color: #f4f4f5; padding: 24px; }
          #arrange-box { display: block; padding: 12px; border: 1px solid #334155; }
          .grad { background-image: linear-gradient(90deg, #6d28d9, #ec4899); padding: 8px; margin: 4px; }
        </style>
      </head>
      <body>
        <main id="__next">
          <h1 id="p13-title" style="font-size: 18px; font-weight: 700;">Phase 13 Heading</h1>
          <div id="arrange-box"><span>One</span><span>Two</span></div>
          <div class="grad">G1</div><div class="grad">G2</div><div class="grad">G3</div>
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
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('verifies Arrange, Swap Font, AI Slop, Tech Stack, and Design-MD References end-to-end in Chromium', async () => {
  const { context, sw } = await launchExtensionContext();
  const pageErrors: string[] = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await toggleExtensionOnTab(sw, baseUrl);

    await expect(page.getByTestId('wis-toolbar')).toBeVisible();

    // 1. Tech Stack Detector -> detects confirmed Next.js + WordPress
    await page.getByTestId('wis-tool-tech-stack').click();
    await expect(page.getByTestId('wis-panel-tech-stack')).toBeVisible();
    await expect(page.getByTestId('wis-tech-item-fw-nextjs')).toContainText('Next.js');
    await expect(page.getByTestId('wis-tech-conf-fw-nextjs')).toContainText('confirmed');
    await expect(page.getByTestId('wis-tech-item-cms-wordpress')).toContainText('WordPress');

    // 2. AI Slop Detector -> flags excessive gradients + supports false-positive dismissal
    await page.getByTestId('wis-tool-ai-slop').click();
    await expect(page.getByTestId('wis-panel-ai-slop')).toBeVisible();
    await expect(page.getByTestId('wis-slop-finding-excessive-gradients')).toBeVisible();
    await page.getByTestId('wis-slop-dismiss-excessive-gradients').click();
    await expect(page.getByTestId('wis-slop-finding-excessive-gradients')).toHaveCount(0);

    // 3. Swap Font -> switch headings scope, preview & apply Georgia, then undo
    await page.getByTestId('wis-tool-swap-font').click();
    await expect(page.getByTestId('wis-panel-swap-font')).toBeVisible();
    await page.getByTestId('wis-swap-scope-headings').click();
    await page.getByTestId('wis-swap-font-custom-input').fill('Georgia, serif');
    await page.getByTestId('wis-swap-font-apply-btn').click();
    await expect(page.locator('#p13-title')).toHaveCSS('font-family', /Georgia/i);
    await page.getByTestId('wis-edit-undo').click();
    await expect(page.locator('#p13-title')).toHaveCSS('font-family', /Arial/i);

    // 4. Arrange -> select #arrange-box via DOM Layers, switch to Arrange, apply flex + gap, undo
    await page.getByTestId('wis-more-toggle').click();
    await page.getByTestId('wis-tool-dom-layers').click();
    await page.getByTestId('wis-layers-search').fill('arrange-box');
    await page
      .locator('[data-testid="wis-layer-row-div"] button', { hasText: 'arrange-box' })
      .first()
      .click();
    await page.getByTestId('wis-tool-arrange').click();
    await expect(page.getByTestId('wis-panel-arrange')).toBeVisible();
    await page.getByTestId('wis-arrange-display').selectOption('flex');
    await page.getByTestId('wis-arrange-gap').fill('16px');
    await page.getByTestId('wis-arrange-apply-btn').click();
    await expect(page.locator('#arrange-box')).toHaveCSS('display', 'flex');
    await page.getByTestId('wis-edit-undo').click();
    await expect(page.locator('#arrange-box')).toHaveCSS('display', 'block');

    // 5. Design MD -> Refs tab -> compare reference + regenerate enhanced DESIGN.md
    await page.getByTestId('wis-tool-design-md').click();
    await expect(page.getByTestId('wis-md-preview')).toBeVisible();
    await page.getByTestId('wis-md-view-references').click();
    await expect(page.getByTestId('wis-md-references')).toBeVisible();
    await page.getByTestId('wis-md-regenerate-enhanced').click();
    await expect(page.getByTestId('wis-md-preview')).toContainText('Evidence Priority');

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
