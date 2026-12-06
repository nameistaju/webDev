import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let server: Server;
let baseUrl = '';

function createTestHtmlServer(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const srv = createServer((req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      switch (req.url) {
        case '/static':
          res.end(`<!doctype html>
<html style="font-size: 10px;">
<head><title>Static Fixture</title></head>
<body>
  <main style="padding: 32px; font-family: Georgia, serif;">
    <h1>Static HTML Page</h1>
    <p>Baseline content with 10px root font-size.</p>
  </main>
</body>
</html>`);
          break;
        case '/react':
          res.end(`<!doctype html>
<html>
<head>
  <title>React SPA Fixture</title>
  <style>
    * { border: 3px dashed red; }
    button { background: hotpink !important; color: yellow !important; font-size: 28px !important; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script>
    const root = document.getElementById('app');
    root.innerHTML = '<section data-spa="true"><h1>Hydrated SPA</h1><button id="page-btn">Host Button</button></section>';
    document.getElementById('page-btn').addEventListener('click', (e) => {
      e.target.textContent = 'Clicked';
    });
  </script>
</body>
</html>`);
          break;
        case '/complex':
          res.end(`<!doctype html>
<html style="transform: scale(1);">
<head>
  <title>Complex CSS + Modal Fixture</title>
  <style>
    header { position: fixed; top: 0; left: 0; right: 0; height: 60px; background: #0f172a; color: #fff; z-index: 2147483647; }
    dialog { padding: 24px; border: 2px solid #334155; border-radius: 12px; }
  </style>
</head>
<body>
  <header>Max Z-Index Sticky Header</header>
  <main style="padding-top: 90px;">
    <button id="open-modal" type="button">Open Modal</button>
    <dialog id="sample-dialog">
      <p>Modal dialog in Top Layer</p>
      <button id="close-modal" type="button">Close Modal</button>
    </dialog>
  </main>
  <script>
    const dlg = document.getElementById('sample-dialog');
    document.getElementById('open-modal').addEventListener('click', () => dlg.showModal());
    document.getElementById('close-modal').addEventListener('click', () => dlg.close());
  </script>
</body>
</html>`);
          break;
        case '/responsive':
          res.end(`<!doctype html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Responsive Fixture</title>
</head>
<body style="margin: 0; padding: 16px;">
  <h1>Responsive Mobile Target</h1>
  <div style="display: grid; grid-template-columns: 1fr; gap: 12px;">
    <div>Card A</div>
    <div>Card B</div>
  </div>
</body>
</html>`);
          break;
        default:
          res.statusCode = 404;
          res.end('Not Found');
      }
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

async function toggleExtensionOnActiveTab(
  sw: Worker,
  urlPattern: string,
): Promise<{ action: string; reason?: string }> {
  return sw.evaluate(async (pattern) => {
    const fn = (
      globalThis as typeof globalThis & {
        __wisTestToggleActiveTab?: (
          urlPattern?: string,
        ) => Promise<{ action: string; reason?: string }>;
      }
    ).__wisTestToggleActiveTab;
    if (!fn) throw new Error('Test toggle hook missing');
    return fn(pattern);
  }, urlPattern);
}

test.beforeAll(async () => {
  const created = await createTestHtmlServer();
  server = created.server;
  baseUrl = created.url;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('loads unpacked extension, toggles toolbar, drags, minimizes/restores, switches themes, and tears down cleanly on static HTML', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/static`);
    await page.bringToFront();

    const first = await toggleExtensionOnActiveTab(sw, `${baseUrl}/static`);
    expect(first).toEqual({ action: 'injected' });

    const toolbar = page.locator('[data-testid="wis-toolbar"]');
    await expect(toolbar).toBeVisible();

    // Verify 14 main tools and 7 additional tools in expandable tray
    await expect(page.locator('[data-testid="wis-main-tools"] button')).toHaveCount(14);
    await page.locator('[data-testid="wis-more-toggle"]').click();
    await expect(page.locator('[data-testid="wis-more-tools"] button')).toHaveCount(7);

    // Verify planned tool card honesty (Phase 4 tool) and purple accent highlight on Phase 2 ready tool
    await page.locator('[data-testid="wis-tool-clone-page"]').click();
    await expect(page.locator('[data-testid="wis-planned-card"]')).toContainText(
      'Planned · Phase 4',
    );

    const inspectTool = page.locator('[data-testid="wis-tool-inspect"]');
    await inspectTool.click();
    await expect(page.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();
    const activeTextColor = await inspectTool.evaluate((el) => getComputedStyle(el).color);
    expect(activeTextColor).not.toBe('rgb(212, 212, 216)');

    // Verify rem -> px isolation despite html { font-size: 10px }
    const boxBeforeDrag = await toolbar.boundingBox();
    expect(boxBeforeDrag).not.toBeNull();
    expect(boxBeforeDrag!.width).toBeGreaterThan(500);

    // Enable defaultExpandedMore in settings and verify persistence across toggle off/on
    await page.locator('[data-testid="wis-settings-toggle"]').click();
    await page.locator('[data-testid="wis-setting-default-expanded"]').check();
    await page.locator('[data-testid="wis-settings-toggle"]').click();
    await expect(page.locator('[data-testid="wis-more-tools"]')).toBeVisible();

    // Drag toolbar
    const handle = page.locator('[data-testid="wis-drag-handle"]');
    const handleBox = await handle.boundingBox();
    expect(handleBox).not.toBeNull();
    await page.mouse.move(handleBox!.x + 20, handleBox!.y + handleBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox!.x - 60, handleBox!.y - 80, { steps: 5 });
    await page.mouse.up();

    const boxAfterDrag = await toolbar.boundingBox();
    expect(boxAfterDrag!.x).not.toBe(boxBeforeDrag!.x);
    expect(boxAfterDrag!.y).not.toBe(boxBeforeDrag!.y);

    // Theme switching
    await expect(toolbar).toHaveAttribute('data-theme', 'dark');
    await page.locator('[data-testid="wis-theme-toggle"]').click();
    await expect(toolbar).toHaveAttribute('data-theme', 'light');

    // Minimize and restore
    await page.locator('[data-testid="wis-minimize-btn"]').click();
    await expect(page.locator('[data-testid="wis-toolbar-minimized"]')).toBeVisible();
    await page.locator('[data-testid="wis-restore-btn"]').click();
    await expect(toolbar).toBeVisible();

    // Toggle off via extension icon / command and reinject cleanly
    const toggledOff = await toggleExtensionOnActiveTab(sw, `${baseUrl}/static`);
    expect(toggledOff).toEqual({ action: 'toggled' });
    await expect(page.locator('web-inspector-studio-host')).toHaveCount(0);

    const toggledBackOn = await toggleExtensionOnActiveTab(sw, `${baseUrl}/static`);
    expect(toggledBackOn).toEqual({ action: 'toggled' });
    await expect(toolbar).toBeVisible();
    await expect(page.locator('[data-testid="wis-more-tools"]')).toBeVisible();

    // Close button teardown
    await page.locator('[data-testid="wis-close-btn"]').click();
    await expect(page.locator('web-inspector-studio-host')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('isolates toolbar inside Shadow DOM against aggressive React SPA host styles', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/react`);
    await page.bringToFront();

    await expect(page.locator('[data-spa="true"]')).toBeVisible();
    expect(await toggleExtensionOnActiveTab(sw, `${baseUrl}/react`)).toEqual({
      action: 'injected',
    });

    const inspectBtn = page.locator('[data-testid="wis-tool-inspect"]');
    await expect(inspectBtn).toBeVisible();

    // Host page forces button { background: hotpink !important }, Shadow DOM button must NOT turn hotpink
    const bgColor = await inspectBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgColor).not.toBe('rgb(255, 105, 180)');
  } finally {
    await context.close();
  }
});

test('remains clickable in Top Layer above transform/high-z-index headers and open modal dialog', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${baseUrl}/complex`);
    await page.bringToFront();

    expect(await toggleExtensionOnActiveTab(sw, `${baseUrl}/complex`)).toEqual({
      action: 'injected',
    });
    const toolbar = page.locator('[data-testid="wis-toolbar"]');
    await expect(toolbar).toBeVisible();

    // Open native modal <dialog>
    await page.locator('#open-modal').click();
    await expect(page.locator('#sample-dialog')).toHaveAttribute('open', '');

    // Toolbar must remain interactive inside the open modal dialog
    await page.locator('[data-testid="wis-tool-colors"]').click();
    await expect(page.locator('[data-testid="wis-panel-colors"]')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('clamps toolbar cleanly within mobile responsive viewport (375x812)', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${baseUrl}/responsive`);
    await page.bringToFront();

    expect(await toggleExtensionOnActiveTab(sw, `${baseUrl}/responsive`)).toEqual({
      action: 'injected',
    });
    const toolbar = page.locator('[data-testid="wis-toolbar"]');
    await expect(toolbar).toBeVisible();

    const box = await toolbar.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    expect(box!.y + box!.height).toBeLessThanOrEqual(812);
  } finally {
    await context.close();
  }
});
