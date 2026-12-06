import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let mainServer: Server;
let crossOriginServer: Server;
let mainUrl = '';
let crossUrl = '';

function startServer(
  handler: (reqUrl: string, crossOriginBase: string) => { contentType: string; body: string },
  getCrossUrl: () => string,
): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      const { contentType, body } = handler(req.url ?? '/', getCrossUrl());
      res.setHeader('Content-Type', contentType);
      res.end(body);
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        resolve({ server: srv, url: `http://127.0.0.1:${addr.port}` });
      }
    });
  });
}

async function launchExtensionContext(): Promise<{
  context: BrowserContext;
  sw: Worker;
}> {
  const context = await chromium.launchPersistentContext('', {
    headless: false,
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
  const cross = await startServer(
    (reqUrl) => {
      if (reqUrl === '/cross.css') {
        return {
          contentType: 'text/css; charset=utf-8',
          body: '.cross-styled { border-color: rgb(255, 0, 128); }',
        };
      }
      return {
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html><body><p id="cross-secret">Cross-origin content</p></body></html>',
      };
    },
    () => '',
  );
  crossOriginServer = cross.server;
  crossUrl = cross.url;

  const main = await startServer(
    (reqUrl, crossBase) => {
      if (reqUrl === '/same-origin-frame') {
        return {
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><html><body style="margin:0;padding:8px;">
            <button id="iframe-btn" style="background: rgb(16, 185, 129); color: rgb(255,255,255); padding: 6px 12px;">Inside Same-Origin Iframe</button>
          </body></html>`,
        };
      }

      if (reqUrl === '/edge-cases') {
        return {
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html>
<html>
<head>
  <title>Phase 2 Edge Cases</title>
  <link rel="stylesheet" href="${crossBase}/cross.css" />
  <style>
    :root { --accent-purple: #8b5cf6; --text-dark: #0f172a; }
    body { margin: 0; font-family: Georgia, serif; color: var(--text-dark); }
    .sticky-top { position: sticky; top: 0; z-index: 999999; background: #1e293b; color: #ffffff; padding: 12px; }
    .fixed-badge { position: fixed; top: 10px; right: 12px; z-index: 2147483647; background: #ef4444; color: #fff; padding: 6px 10px; }
    .flex-row { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 16px; padding: 16px; }
    .grid-cards { display: grid; grid-template-columns: 1fr 1fr; grid-template-areas: "a b"; gap: 20px; padding: 16px; }
    .card { padding: 12px; margin: 4px; border: 2px solid #8b5cf6; background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%); }
  </style>
</head>
<body>
  <header class="sticky-top">Sticky Header</header>
  <div class="fixed-badge">Fixed High Z-Index</div>

  <main id="workspace">
    <section class="flex-row" id="flex-section">
      <div class="card" id="box-a">Box A</div>
      <div class="card" id="box-b">Box B</div>
    </section>

    <section class="grid-cards" id="grid-section">
      <div style="grid-area: a;">
        <!-- Deep nesting (12 levels) -->
        <div class="n1"><div class="n2"><div class="n3"><div class="n4"><div class="n5"><div class="n6">
          <div class="n7"><div class="n8"><div class="n9"><div class="n10">
            <span id="deep-leaf" style="font-family: monospace; font-size: 15px; font-weight: 700;">Deep Leaf</span>
          </div></div></div></div></div></div></div></div></div></div>
      </div>
      <div style="grid-area: b;">
        <svg id="hero-svg" width="48" height="48" viewBox="0 0 48 48">
          <circle cx="24" cy="24" r="20" fill="#10b981" stroke="#0f172a" stroke-width="2" />
        </svg>
        <canvas id="paint-canvas" width="60" height="30"></canvas>
      </div>
    </section>

    <div id="open-shadow-host"></div>
    <closed-widget id="closed-shadow-host"></closed-widget>

    <iframe id="same-frame" src="/same-origin-frame" style="width: 260px; height: 60px; border: 1px solid #94a3b8;"></iframe>
    <iframe id="cross-frame" src="${crossBase}/" style="width: 260px; height: 60px; border: 1px solid #94a3b8;"></iframe>

    <div id="dynamic-mount"></div>
    <button id="spawn-btn" type="button">Spawn Dynamic Node</button>
  </main>

  <script>
    // Open Shadow DOM
    const openHost = document.getElementById('open-shadow-host');
    const openRoot = openHost.attachShadow({ mode: 'open' });
    openRoot.innerHTML = '<button id="shadow-btn" style="color: rgb(124, 58, 237); padding: 8px;">Open Shadow Button</button>';

    // Closed Shadow DOM
    class ClosedWidget extends HTMLElement {
      constructor() {
        super();
        const closed = this.attachShadow({ mode: 'closed' });
        closed.innerHTML = '<span id="closed-secret">Hidden closed shadow</span>';
      }
    }
    customElements.define('closed-widget', ClosedWidget);

    // Dynamic insertion
    document.getElementById('spawn-btn').addEventListener('click', () => {
      const el = document.createElement('p');
      el.id = 'dynamic-node';
      el.textContent = 'Dynamically Inserted Text';
      document.getElementById('dynamic-mount').appendChild(el);
    });
  </script>
</body>
</html>`,
        };
      }

      return { contentType: 'text/plain', body: 'Not found' };
    },
    () => crossUrl,
  );
  mainServer = main.server;
  mainUrl = main.url;
});

test.afterAll(async () => {
  await Promise.all([
    new Promise<void>((resolve) => mainServer.close(() => resolve())),
    new Promise<void>((resolve) => crossOriginServer.close(() => resolve())),
  ]);
});

test('inspects DOM, Shadow DOM, same-origin iframe, CSS, hide/restore, and exits cleanly with Escape', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${mainUrl}/edge-cases`);
    await page.bringToFront();

    // Snapshot original inline style & child count on target before inspection
    const originalBodyChildren = await page.locator('body > *').count();

    await toggleExtensionOnTab(sw, `${mainUrl}/edge-cases`);
    await expect(page.locator('[data-testid="wis-toolbar"]')).toBeVisible();

    // Drag toolbar to bottom-right so top-left workspace stays clear for clicking
    const handleBox = await page.locator('[data-testid="wis-drag-handle"]').boundingBox();
    await page.mouse.move(handleBox!.x + 20, handleBox!.y + 10);
    await page.mouse.down();
    await page.mouse.move(700, 520, { steps: 5 });
    await page.mouse.up();

    // 1. Activate Inspect tool
    await page.locator('[data-testid="wis-tool-inspect"]').click();
    await expect(page.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();

    // Hover & click deep leaf element
    const deepBox = await page.locator('#deep-leaf').boundingBox();
    await page.mouse.move(deepBox!.x + deepBox!.width / 2, deepBox!.y + deepBox!.height / 2);
    await expect(page.locator('[data-testid="wis-overlay-hover"]')).toBeVisible();
    await page.mouse.click(deepBox!.x + deepBox!.width / 2, deepBox!.y + deepBox!.height / 2);

    const inspectPanel = page.locator('[data-testid="wis-panel-inspect"]');
    await expect(inspectPanel).toContainText('#deep-leaf');
    await expect(page.locator('[data-testid="wis-inspect-breadcrumbs"]')).toContainText('div.n10');

    // Check Computed CSS vs Declared CSS tabs + CORS stylesheet notice
    await page.locator('[data-testid="wis-inspect-tab-computed"]').click();
    await expect(inspectPanel).toContainText('z-index');
    await page.locator('[data-testid="wis-inspect-tab-declared"]').click();
    await expect(inspectPanel).toContainText('font-weight');
    await expect(page.locator('[data-testid="wis-inspect-limitations"]')).toContainText(
      'cross-origin',
    );

    // Hide element -> verify visibility hidden -> restore all -> verify clean original visibility
    await page.locator('[data-testid="wis-inspect-hide-btn"]').click();
    expect(await page.locator('#deep-leaf').evaluate((el) => getComputedStyle(el).visibility)).toBe(
      'hidden',
    );
    await page.locator('[data-testid="wis-inspect-restore-btn"]').click();
    expect(await page.locator('#deep-leaf').evaluate((el) => getComputedStyle(el).visibility)).toBe(
      'visible',
    );

    // 2. Re-pick & click Open Shadow DOM button
    await page.locator('[data-testid="wis-inspect-pick-btn"]').click();
    const shadowBtnBox = await page.locator('#shadow-btn').boundingBox();
    await page.mouse.click(
      shadowBtnBox!.x + shadowBtnBox!.width / 2,
      shadowBtnBox!.y + shadowBtnBox!.height / 2,
    );
    await expect(inspectPanel).toContainText('#shadow-btn');

    // 3. Re-pick & click inside same-origin iframe
    await page.locator('[data-testid="wis-inspect-pick-btn"]').click();
    const iframeBtnBox = await page
      .frameLocator('#same-frame')
      .locator('#iframe-btn')
      .boundingBox();
    await page.mouse.click(
      iframeBtnBox!.x + iframeBtnBox!.width / 2,
      iframeBtnBox!.y + iframeBtnBox!.height / 2,
    );
    await expect(inspectPanel).toContainText('#iframe-btn');

    // 4. Start picker and press Escape to exit inspection mode cleanly
    await page.locator('[data-testid="wis-inspect-pick-btn"]').click();
    await expect(page.locator('[data-testid="wis-inspect-pick-btn"]')).toContainText('Picking');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-testid="wis-inspect-pick-btn"]')).toContainText(
      'Pick Element',
    );

    // Close toolbar and confirm original page DOM has zero leftover host modifications
    await page.locator('[data-testid="wis-close-btn"]').click();
    await expect(page.locator('web-inspector-studio-host')).toHaveCount(0);
    expect(await page.locator('body > *').count()).toBe(originalBodyChildren);
  } finally {
    await context.close();
  }
});

test('extracts colors, typography, two-element measurements, DOM layers with dynamic nodes, and flex/grid overlays', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${mainUrl}/edge-cases`);
    await page.bringToFront();

    await toggleExtensionOnTab(sw, `${mainUrl}/edge-cases`);

    // Move dock to bottom-right out of workspace elements
    const handleBox = await page.locator('[data-testid="wis-drag-handle"]').boundingBox();
    await page.mouse.move(handleBox!.x + 20, handleBox!.y + 10);
    await page.mouse.down();
    await page.mouse.move(700, 520, { steps: 5 });
    await page.mouse.up();

    // 1. Color Extractor: text, bg, border, SVG, gradients, CSS custom props, HEX/RGB/HSL switch
    await page.locator('[data-testid="wis-tool-colors"]').click();
    const colorsPanel = page.locator('[data-testid="wis-panel-colors"]');
    await expect(colorsPanel).toBeVisible();
    await expect(colorsPanel).toContainText('--accent-purple');
    await expect(colorsPanel).toContainText('#10B981');
    await page.locator('[data-testid="wis-color-fmt-rgb"]').click();
    await expect(colorsPanel).toContainText('rgb(');
    await page.locator('[data-testid="wis-color-fmt-hsl"]').click();
    await expect(colorsPanel).toContainText('hsl(');

    // 2. Typography Inspector
    await page.locator('[data-testid="wis-tool-fonts"]').click();
    const fontsPanel = page.locator('[data-testid="wis-panel-fonts"]');
    await expect(fontsPanel).toBeVisible();
    await expect(fontsPanel).toContainText('Georgia');
    await expect(fontsPanel).toContainText('monospace');

    // 3. Measurement Tool: pick Box A then Box B
    await page.locator('[data-testid="wis-tool-measure"]').click();
    const boxA = await page.locator('#box-a').boundingBox();
    const boxB = await page.locator('#box-b').boundingBox();
    await page.mouse.click(boxA!.x + boxA!.width / 2, boxA!.y + boxA!.height / 2);
    await page.mouse.click(boxB!.x + boxB!.width / 2, boxB!.y + boxB!.height / 2);
    await expect(page.locator('[data-testid="wis-measure-distance"]')).toBeVisible();
    await expect(page.locator('[data-testid="wis-overlay-measure-primary"]')).toBeVisible();
    await expect(page.locator('[data-testid="wis-overlay-measure-target"]')).toBeVisible();

    // 4. Dynamically insert node, then test DOM Layers search + honest limitations
    await page.locator('#spawn-btn').click();
    await expect(page.locator('#dynamic-node')).toBeVisible();

    await page.locator('[data-testid="wis-more-toggle"]').click();
    await page.locator('[data-testid="wis-tool-dom-layers"]').click();
    const layersPanel = page.locator('[data-testid="wis-panel-dom-layers"]');
    await expect(layersPanel).toBeVisible();
    // Closed shadow DOM, cross-origin iframe, and canvas limitations reported honestly
    await expect(layersPanel).toContainText('cross-origin iframe');
    await expect(layersPanel).toContainText('closed Shadow DOM');
    await expect(layersPanel).toContainText('<canvas>');

    await page.locator('[data-testid="wis-layers-search"]').fill('#dynamic-node');
    await expect(layersPanel).toContainText('#dynamic-node');

    // 5. Flexbox and Grid Visualizer
    await page.locator('[data-testid="wis-tool-flex-grid"]').click();
    const layoutPanel = page.locator('[data-testid="wis-panel-flex-grid"]');
    await expect(layoutPanel).toBeVisible();
    await expect(layoutPanel).toContainText('#flex-section');
    await expect(layoutPanel).toContainText('#grid-section');
    await expect(layoutPanel).toContainText('areas: a b');

    await page.locator('[data-testid="wis-layout-show-all"]').click();
    await expect(page.locator('[data-testid="wis-overlay-layout"]').first()).toBeVisible();
  } finally {
    await context.close();
  }
});
