import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let server: Server;
let baseUrl = '';

function buildPhase3FixtureHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Phase 3 Visual Editing Fixture</title>
  <style>
    body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; }
    main { max-width: 460px; }
    .card { padding: 16px; border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; margin-bottom: 16px; }
    .badge { display: inline-block; padding: 2px 6px; background: #e2e8f0; border-radius: 4px; font-size: 12px; }
    dialog { border: 1px solid #94a3b8; border-radius: 10px; padding: 16px; margin-left: 40px; }
  </style>
</head>
<body>
  <main id="app">
    <section class="card">
      <h1 id="hero-title" style="color: rgb(15, 23, 42);">Visual Editing Target</h1>
      <p id="hero-copy">Original paragraph copy.</p>
      <button id="nested-btn" type="button">Launch <span class="badge">Pro</span> Edition</button>
      <div id="important-box" style="color: rgb(255, 0, 0) !important; padding-top: 12px;">Important Styled Box</div>
      <input id="email-input" type="text" value="user@example.com" aria-label="Email input" />
    </section>

    <section class="card" id="svg-card">
      <svg id="demo-svg" width="64" height="64" viewBox="0 0 64 64">
        <circle id="svg-circle" cx="32" cy="32" r="22" fill="#0ea5e9" stroke="#1e293b" stroke-width="3" />
      </svg>
    </section>

    <section class="card" id="spa-root">
      <div id="spa-card">SPA Dynamic Card</div>
      <div id="spa-second">SPA Second Card</div>
      <button id="spa-remove-btn" type="button">Remove First Card</button>
    </section>

    <button id="open-dialog-btn" type="button">Open Dialog</button>
    <dialog id="demo-dialog">
      <p id="dialog-text">Modal Body Text</p>
      <button id="close-dialog-btn" type="button">Close</button>
    </dialog>
  </main>

  <script>
    document.getElementById('spa-remove-btn').addEventListener('click', () => {
      document.getElementById('spa-card')?.remove();
    });
    const dlg = document.getElementById('demo-dialog');
    document.getElementById('open-dialog-btn').addEventListener('click', () => {
      if (typeof dlg.showModal === 'function') dlg.showModal();
    });
    document.getElementById('close-dialog-btn').addEventListener('click', () => {
      if (dlg.open) dlg.close();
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
    server = createServer((_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(buildPhase3FixtureHtml());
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

test.describe('Phase 3 Visual Editing Engine E2E', () => {
  test('edits direct/nested text, blocks unsafe controls, and handles undo/redo/reset', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, baseUrl);
      const toolbar = page.locator('[data-testid="wis-toolbar"]');
      await expect(toolbar).toBeVisible();

      // Open Edit Text tool
      await page.locator('[data-testid="wis-tool-edit-text"]').click();
      await expect(page.locator('[data-testid="wis-edit-text-panel"]')).toBeVisible();

      // Pick nested button preserving <span> (click left label area so we hit <button>, not centered <span class="badge">)
      await page.locator('#nested-btn').click({ position: { x: 8, y: 10 } });
      await expect(page.locator('[data-testid="wis-edit-text-input-1"]')).toHaveValue('Pro');
      await page.locator('[data-testid="wis-edit-text-input-1"]').fill('Enterprise');

      const nestedState = await page.evaluate(() => {
        const btn = document.getElementById('nested-btn')!;
        return {
          text: btn.textContent,
          hasBadgeSpan: Boolean(btn.querySelector('span.badge')),
        };
      });
      expect(nestedState.text).toBe('Launch Enterprise Edition');
      expect(nestedState.hasBadgeSpan).toBe(true);

      // Multiline edit on hero paragraph
      await page.locator('[data-testid="wis-edit-text-pick"]').click();
      await page.locator('#hero-copy').click();
      await page.locator('[data-testid="wis-edit-text-input-0"]').fill('Line One\nLine Two');
      await expect(page.locator('#hero-copy')).toHaveText('Line One\nLine Two');

      // Undo & Redo
      await page.locator('[data-testid="wis-edit-undo"]').click();
      await expect(page.locator('#hero-copy')).toHaveText('Original paragraph copy.');
      await page.locator('[data-testid="wis-edit-redo"]').click();
      await expect(page.locator('#hero-copy')).toHaveText('Line One\nLine Two');

      // Keyboard shortcut inside toolbar (focus enabled Undo button -> Ctrl+Z, then enabled Redo button -> Ctrl+Shift+Z)
      await expect(page.locator('[data-testid="wis-edit-undo"]')).toBeEnabled();
      await page.locator('[data-testid="wis-edit-undo"]').focus();
      await page.keyboard.press('Control+z');
      await expect(page.locator('#hero-copy')).toHaveText('Original paragraph copy.');
      await expect(page.locator('[data-testid="wis-edit-redo"]')).toBeEnabled();
      await page.locator('[data-testid="wis-edit-redo"]').focus();
      await page.keyboard.press('Control+Shift+z');
      await expect(page.locator('#hero-copy')).toHaveText('Line One\nLine Two');

      // Pick unsafe <input> control -> shows unsafe notice without hijacking normal host input native undo
      await page.locator('[data-testid="wis-edit-text-pick"]').click();
      const inputEl = page.locator('#email-input');
      await inputEl.click();
      await expect(page.locator('[data-testid="wis-edit-text-unsafe"]')).toBeVisible();
      await inputEl.fill('changed@example.com');
      await page.keyboard.press('Control+z');
      expect(await inputEl.inputValue()).toBe('user@example.com');
      await expect(page.locator('#hero-copy')).toHaveText('Line One\nLine Two');

      // Reset Page removes all text edits cleanly
      await page.locator('[data-testid="wis-edit-reset-page"]').click();
      await expect(page.locator('#hero-copy')).toHaveText('Original paragraph copy.');
      expect(await page.locator('#nested-btn').textContent()).toBe('Launch Pro Edition');
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('edits styles across colors, !important inline rules, typography, spacing, appearance, SPA removal, SVG, dialog and mobile viewport', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, baseUrl);

      // Activate Visual Style Editor via header toggle
      await page.locator('[data-testid="wis-style-editor-toggle"]').click();
      await expect(page.locator('#important-box')).toBeVisible();
      await page.locator('#important-box').click();
      await expect(page.locator('[data-testid="wis-visual-editor"]')).toBeVisible();

      // Edit color on !important inline style & verify priority preserved
      await page.locator('[data-testid="wis-style-input-color"]').fill('#a855f7');
      const impResult = await page.evaluate(() => {
        const el = document.getElementById('important-box')!;
        return {
          color: el.style.getPropertyValue('color'),
          priority: el.style.getPropertyPriority('color'),
        };
      });
      expect(impResult.color).toBe('rgb(168, 85, 247)');
      expect(impResult.priority).toBe('important');

      // Spacing tab + property reset
      await page.locator('[data-testid="wis-editor-tab-spacing"]').click();
      await page.locator('[data-testid="wis-style-input-padding-top"]').fill('32px');
      expect(
        await page.evaluate(() => document.getElementById('important-box')!.style.paddingTop),
      ).toBe('32px');

      await page.locator('[data-testid="wis-editor-tab-color"]').click();
      await page.locator('[data-testid="wis-reset-style-color"]').click();
      const afterSingleReset = await page.evaluate(() => {
        const el = document.getElementById('important-box')!;
        return {
          color: el.style.getPropertyValue('color'),
          priority: el.style.getPropertyPriority('color'),
          paddingTop: el.style.getPropertyValue('padding-top'),
        };
      });
      expect(afterSingleReset.color).toBe('rgb(255, 0, 0)');
      expect(afterSingleReset.priority).toBe('important');
      expect(afterSingleReset.paddingTop).toBe('32px');

      // Typography invalid value rejection vs valid live change + Appearance opacity
      await page.locator('[data-testid="wis-editor-tab-typography"]').click();
      await page.locator('[data-testid="wis-style-input-font-size"]').fill('18bogus');
      await expect(page.locator('[data-testid="wis-error-font-size"]')).toBeVisible();
      await page.locator('[data-testid="wis-style-input-font-size"]').fill('22px');
      expect(
        await page.evaluate(() => document.getElementById('important-box')!.style.fontSize),
      ).toBe('22px');

      await page.locator('[data-testid="wis-editor-tab-appearance"]').click();
      await page.locator('[data-testid="wis-style-input-opacity"]').fill('0.6');
      await page.locator('[data-testid="wis-style-input-border-radius"]').fill('14px');
      expect(
        await page.evaluate(() => ({
          opacity: document.getElementById('important-box')!.style.opacity,
          radius: document.getElementById('important-box')!.style.borderRadius,
        })),
      ).toEqual({ opacity: '0.6', radius: '14px' });

      // SVG element fill/stroke editing
      await page.locator('[data-testid="wis-inspect-pick-btn"]').click();
      await page.locator('#svg-circle').click();
      await page.locator('[data-testid="wis-editor-tab-color"]').click();
      await expect(page.locator('[data-testid="wis-style-input-fill"]')).toBeVisible();
      await page.locator('[data-testid="wis-style-input-fill"]').fill('#22c55e');
      expect(await page.evaluate(() => document.getElementById('svg-circle')!.style.fill)).toBe(
        'rgb(34, 197, 94)',
      );
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('handles SPA removal, modal dialog editing, page reload restoration, and mobile viewport cleanly', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, baseUrl);
      const handleBox = await page.locator('[data-testid="wis-drag-handle"]').boundingBox();
      await page.mouse.move(handleBox!.x + 20, handleBox!.y + 10);
      await page.mouse.down();
      await page.mouse.move(720, 40, { steps: 5 });
      await page.mouse.up();
      await page.locator('[data-testid="wis-style-editor-toggle"]').click();

      // Dynamic SPA removal safety: edit #spa-card, remove it, undo cleanly
      await page.locator('#spa-card').click();
      await page.locator('[data-testid="wis-style-input-background-color"]').fill('#fde047');
      await page.locator('#spa-remove-btn').click();
      await expect(page.locator('#spa-card')).toHaveCount(0);
      await page.locator('[data-testid="wis-edit-undo"]').click();
      expect(pageErrors).toEqual([]);

      // Modal <dialog> editing
      await page.locator('#open-dialog-btn').click();
      await page.locator('[data-testid="wis-inspect-pick-btn"]').click();
      await page.locator('#dialog-text').click();
      await page.locator('[data-testid="wis-style-input-color"]').fill('#7c3aed');
      expect(await page.evaluate(() => document.getElementById('dialog-text')!.style.color)).toBe(
        'rgb(124, 58, 237)',
      );
      await page.locator('#close-dialog-btn').click();

      // Reload restores clean page state
      await page.reload({ waitUntil: 'domcontentloaded' });
      expect(await page.evaluate(() => document.getElementById('dialog-text')!.style.color)).toBe(
        '',
      );

      // Mobile 375x812 responsive viewport check
      await page.setViewportSize({ width: 375, height: 812 });
      await toggleExtensionOnTab(sw, baseUrl);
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
