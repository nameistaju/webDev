import { unzipSync } from 'fflate';
import fs from 'node:fs/promises';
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
        <title>Phase 12 Intelligence & MCP Fixture</title>
        <style>
          :root { --accent: #7c3aed; --bg: #09090b; }
          @keyframes shimmer { 0% { opacity: 0.7; } 100% { opacity: 1; } }
          body { margin: 0; font-family: system-ui, sans-serif; background: var(--bg); color: #f4f4f5; padding: 32px; }
          .hero-btn { background: var(--accent); color: #fff; border: 0; border-radius: 10px; padding: 12px 20px; transition: transform 180ms ease-out; animation: shimmer 1.4s infinite alternate; }
        </style>
      </head>
      <body>
        <main>
          <h1 id="title">Design Reverse Engineering Fixture</h1>
          <button id="hero-cta" class="hero-btn" type="button">Get Started</button>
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

test('verifies Ctrl+K Command Palette, Recreate Effect Toast, 4-tab Settings, Tool Hiding & Intelligence ZIP export', async () => {
  const { context, sw } = await launchExtensionContext();
  const pageErrors: string[] = [];
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1360, height: 860 });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await toggleExtensionOnTab(sw, baseUrl);

    await expect(page.getByTestId('wis-toolbar')).toBeVisible();

    await test.step('1. Open Command Palette via button and Ctrl+K shortcut', async () => {
      await page.getByTestId('wis-command-palette-btn').click();
      await expect(page.getByTestId('wis-command-palette')).toBeVisible();
      await page.getByTestId('wis-command-palette-input').fill('Router');
      await expect(page.getByTestId('wis-cmd-item-action:open-ai-mcp')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('wis-command-palette')).toHaveCount(0);

      await page.locator('#title').click();
      await page.keyboard.press('Control+k');
      await expect(page.getByTestId('wis-command-palette')).toBeVisible();
      await page.getByTestId('wis-command-palette-input').fill('Router');
      await page.getByTestId('wis-cmd-item-action:open-ai-mcp').click();
    });

    await test.step('2. Verify Settings AI & MCP tab + Intelligence ZIP download', async () => {
      await expect(page.getByTestId('wis-settings-panel')).toBeVisible();
      await expect(page.getByTestId('wis-ai-mcp-settings')).toContainText('mcp-server.js');

      const downloadPromise = page.waitForEvent('download');
      await page.getByTestId('wis-export-intel-zip-btn').click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toContain('website-intelligence');
      expect(download.suggestedFilename().endsWith('.zip')).toBe(true);

      const zipFilePath = await download.path();
      expect(zipFilePath).not.toBeNull();
      if (zipFilePath) {
        const zipBytes = new Uint8Array(await fs.readFile(zipFilePath));
        const extracted = unzipSync(zipBytes);
        expect(extracted['website-intelligence/DESIGN.md']).toBeDefined();
        expect(extracted['website-intelligence/design-tokens.json']).toBeDefined();
        expect(extracted['website-intelligence/motion.json']).toBeDefined();
        expect(extracted['website-intelligence/recreation-prompt.md']).toBeDefined();
      }

      await expect(page.getByTestId('wis-toast-success')).toContainText('website-intelligence.zip');
    });

    await test.step('3. Tool visibility customization in Settings -> Tools', async () => {
      await page.getByTestId('wis-settings-tab-tools').click();
      await page.getByTestId('wis-setting-tool-vis-ai-slop').click();
      await expect(page.getByTestId('wis-tool-ai-slop')).toHaveCount(0);
      await page.getByTestId('wis-setting-tool-vis-ai-slop').click();
      await expect(page.getByTestId('wis-tool-ai-slop')).toBeVisible();
    });

    await test.step('4. Storage tab renders quota summary cleanly', async () => {
      await page.getByTestId('wis-settings-tab-storage').click();
      await expect(page.getByTestId('wis-storage-dashboard')).toContainText('IndexedDB');
    });

    await test.step('5. DOM Layers -> Inspect handoff -> Recreate Effect brief + Toast', async () => {
      await page.getByTestId('wis-more-toggle').click();
      await page.getByTestId('wis-tool-dom-layers').click();
      await expect(page.getByTestId('wis-panel-dom-layers')).toBeVisible();
      await page.getByTestId('wis-layers-search').fill('hero-cta');
      await page
        .locator('[data-testid="wis-layer-row-button"] button', { hasText: 'hero-cta' })
        .first()
        .click();
      await page.getByTestId('wis-layers-inspect-selected').click();
      await expect(page.getByTestId('wis-panel-inspect')).toBeVisible();
      await page.getByTestId('wis-inspect-recreate-effect').click();
      await expect(page.getByTestId('wis-toast-success').last()).toContainText('Recreate Effect');
    });

    expect(pageErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
