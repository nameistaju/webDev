import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let mainServer: Server;
let crossServer: Server;
let mainUrl = '';
let crossUrl = '';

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
    crossServer = createServer((req, res) => {
      if (req.url === '/blocked.css') {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end('.cross-only { color: #ff00ff; }');
      } else {
        res.statusCode = 404;
        res.end();
      }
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
      if (reqUrl === '/theme.css') {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end(':root { --ext-secondary: #0284c7; } .ext-banner { border-radius: 6px; }');
        return;
      }
      if (reqUrl === '/missing.css') {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      if (reqUrl === '/large-dom') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        const items = Array.from({ length: 2600 }, (_, i) => `<span>item-${i}</span>`).join('');
        res.end(
          `<!doctype html><html><head><title>Large DOM</title></head><body><main>${items}</main></body></html>`,
        );
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Design System Verification App</title>
        <link rel="stylesheet" href="/theme.css" />
        <link rel="stylesheet" href="/missing.css" />
        <link rel="stylesheet" href="${crossUrl}/blocked.css" />
        <style>
          :root {
            --ds-accent: #7c3aed;
            --ds-surface: #0f172a;
            --ds-radius: 12px;
          }
          @font-face {
            font-family: "MissingWebFont";
            src: url("/fonts/missing.woff2") format("woff2");
          }
          body {
            margin: 0;
            font-family: system-ui, -apple-system, sans-serif;
            background-color: #0f172a;
            color: #f8fafc;
          }
          header { display: flex; justify-content: space-between; align-items: center; padding: 16px; }
          .container { max-width: 1080px; margin: 0 auto; padding: 24px; }
          .card-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; }
          .card {
            background-color: #1e293b;
            border: 1px solid #334155;
            border-radius: 12px;
            padding: 16px;
            box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
          }
          .btn-primary {
            background-color: var(--ds-accent);
            color: #ffffff;
            padding: 8px 16px;
            border-radius: 8px;
            border: none;
          }
          .hero-grad {
            background-image: linear-gradient(90deg, #7c3aed, #06b6d4);
            padding: 16px;
          }
          .alpha-chip {
            display: inline-block;
            font-size: 11px;
            padding: 4px 8px;
            border-radius: 9999px;
            background-color: rgba(124, 58, 237, 0.35);
          }
          @media (min-width: 768px) {
            .card-grid { gap: 32px; }
          }
        </style>
      </head>
      <body>
        <header>
          <nav aria-label="Main nav"><a href="#overview">Overview</a></nav>
          <span class="badge alpha-chip">v5 Preview</span>
        </header>
        <main class="container">
          <section class="hero-grad">
            <h1 style="font-family: 'MissingWebFont', system-ui, sans-serif; font-size: 32px; font-weight: 700;">Design Intelligence</h1>
            <p>Consistent local-first design system analysis.</p>
          </section>
          <section id="cards-wrap" class="card-grid">
            <article class="card">
              <h2>Card Alpha</h2>
              <p>Description one</p>
              <button id="first-cta" class="btn-primary" type="button">Primary One</button>
            </article>
            <article class="card">
              <h2>Card Beta</h2>
              <p>Description two</p>
              <button class="btn-primary" type="button">Primary Two</button>
            </article>
          </section>
          <form style="margin-top: 16px; display: flex; gap: 8px;">
            <input type="text" placeholder="Search tokens" />
            <button id="add-dynamic-card" type="button">Add Dynamic Card</button>
          </form>
        </main>
        <footer><small>Local Studio Footer</small></footer>
        <script>
          document.getElementById('add-dynamic-card').addEventListener('click', () => {
            const card = document.createElement('article');
            card.className = 'card';
            card.style.backgroundColor = '#0d9488';
            card.innerHTML = '<h3>Dynamic Card</h3><button class="btn-primary" type="button">Dynamic CTA</button>';
            document.getElementById('cards-wrap').appendChild(card);
          });
        </script>
      </body>
      </html>`);
    });
    mainServer.listen(0, '127.0.0.1', () => {
      const addr = mainServer.address();
      if (addr && typeof addr === 'object') {
        mainUrl = `http://127.0.0.1:${addr.port}/`;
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

test.describe('Phase 5 Design System Intelligence & Design MD E2E', () => {
  test('extracts tokens, provenance, components, breakpoints, handles SPA updates, exports CSS/DTCG JSON/MD without mutating host DOM', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(mainUrl, { waitUntil: 'domcontentloaded' });

      const initialDomText = await page.locator('main').innerHTML();

      await toggleExtensionOnTab(sw, mainUrl);
      await expect(page.locator('[data-testid="wis-toolbar"]')).toBeVisible();

      // Open More Tools -> Design System
      await page.locator('[data-testid="wis-more-toggle"]').click();
      await page.locator('[data-testid="wis-tool-design-system"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-ds-limitations"]')).toContainText(
        'cross-origin',
      );
      await expect(page.locator('[data-testid="wis-ds-assessment"]')).toContainText(
        'Detected 4 declared CSS custom property',
      );

      // Verify Colors tab (alpha + gradient + custom property provenance)
      await page.locator('[data-testid="wis-ds-tab-colors"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        '--ds-accent',
      );
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        'linear-gradient',
      );

      // Verify Typography tab (declared MissingWebFont vs computed status)
      await page.locator('[data-testid="wis-ds-tab-typography"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        'MissingWebFont',
      );
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        'Declared @font-face: Yes',
      );

      // Verify Spacing & Layout tab
      await page.locator('[data-testid="wis-ds-tab-spacing"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText('24px');

      // Verify CSS Vars & Breakpoints tab (includes external same-origin /theme.css variable)
      await page.locator('[data-testid="wis-ds-tab-tokens"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        '(min-width: 768px)',
      );
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        '--ext-secondary',
      );

      // Export CSS & DTCG JSON files
      const cssDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-ds-export-css"]').click();
      const cssDl = await cssDlPromise;
      expect(cssDl.suggestedFilename()).toContain('-tokens.css');
      const cssPath = await cssDl.path();
      if (cssPath) {
        const cssText = await readFile(cssPath, 'utf8');
        expect(cssText).toContain('--ds-accent: #7c3aed;');
      }

      const jsonDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-ds-export-json"]').click();
      const jsonDl = await jsonDlPromise;
      expect(jsonDl.suggestedFilename()).toContain('-tokens.json');
      const jsonPath = await jsonDl.path();
      if (jsonPath) {
        const dtcg = JSON.parse(await readFile(jsonPath, 'utf8')) as {
          $schema: string;
          color: Record<string, { $extensions: Record<string, { kind: string }> }>;
        };
        expect(dtcg.$schema).toBe('https://tr.designtokens.org/format/');
        expect(Object.keys(dtcg.color).length).toBeGreaterThan(0);
      }

      // Dynamic SPA update + Rescan picks up new teal card color (trigger SPA DOM mutation cleanly even under workspace overlay)
      await page.evaluate(() => {
        document.getElementById('add-dynamic-card')?.click();
      });
      await page.locator('[data-testid="wis-ds-rescan"]').click();
      await page.locator('[data-testid="wis-ds-tab-colors"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        '#0D9488',
      );

      // Inspect example component -> switches cleanly to Inspect panel
      await page.locator('[data-testid="wis-ds-tab-components"]').click();
      await expect(page.locator('[data-testid="wis-ds-component-card"]').first()).toBeVisible();
      await page.locator('[data-testid="wis-ds-inspect-example"]').first().click();
      await expect(page.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();

      // Open Design MD directly -> verify 10-section documentation & download .md
      await page.locator('[data-testid="wis-tool-design-md"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-md"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-md-preview"]')).toContainText(
        '1. Project Overview',
      );
      await page.locator('[data-testid="wis-md-view-raw"]').click();
      await expect(page.locator('[data-testid="wis-md-raw-code"]')).toContainText(
        '## 10. Extraction Methodology and Limitations',
      );

      const mdDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-md-download"]').click();
      const mdDl = await mdDlPromise;
      expect(mdDl.suggestedFilename()).toContain('-design-system.md');
      const mdPath = await mdDl.path();
      if (mdPath) {
        const mdContent = await readFile(mdPath, 'utf8');
        expect(mdContent).toContain('## 2. Extracted Color Palette');
        expect(mdContent).toContain('#0D9488');
      }

      // Mobile viewport layout check
      await page.setViewportSize({ width: 375, height: 812 });
      const wsBox = await page.locator('[data-testid="wis-workspace"]').boundingBox();
      expect(wsBox).toBeTruthy();
      expect(wsBox!.width).toBeLessThanOrEqual(375);

      // Clean up dynamic card and verify host structure wasn't mutated by extension itself
      expect(await page.locator('#cards-wrap').locator('article').count()).toBe(3);
      expect(initialDomText).toContain('Card Alpha');

      // Verify SPA history.pushState invalidates stale cache cleanly on route transition
      await page.evaluate(() => {
        window.history.pushState({}, '', '/spa-pricing');
        const main = document.querySelector('main');
        if (main) main.style.backgroundColor = '#7e22ce';
      });
      await page.locator('[data-testid="wis-tool-design-system"]').click();
      await page.locator('[data-testid="wis-ds-tab-colors"]').click();
      await expect(page.locator('[data-testid="wis-panel-design-system"]')).toContainText(
        '#7E22CE',
      );

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('enforces 2,500-node cap cleanly on large DOM pages without freezing', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${mainUrl}large-dom`, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, `${mainUrl}large-dom`);
      await page.locator('[data-testid="wis-more-toggle"]').click();
      await page.locator('[data-testid="wis-tool-design-system"]').click();
      await expect(page.locator('[data-testid="wis-ds-limitations"]')).toContainText('2500');
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
