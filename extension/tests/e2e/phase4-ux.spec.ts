import { createServer, type Server } from 'node:http';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');
const screenshotDir =
  'C:/Users/bantu/.gemini/antigravity/brain/891b271b-1bb6-412e-a8d5-5b6e175954f6/scratch/ux-screenshots';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const LARGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="#4f46e5"/><circle cx="320" cy="240" r="140" fill="#a855f7"/></svg>`;
const SMALL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" fill="#10b981"/></svg>`;

function buildTriangleGlb(): Buffer {
  const bin = Buffer.alloc(44);
  [0, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0].forEach((v, i) => bin.writeFloatLE(v, i * 4));
  bin.writeUInt16LE(0, 36);
  bin.writeUInt16LE(1, 38);
  bin.writeUInt16LE(2, 40);

  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'WIS-UX-E2E' },
    scenes: [{ nodes: [0] }],
    scene: 0,
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: 44 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
      { buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: 'VEC3',
        max: [0.5, 0.5, 0],
        min: [-0.5, -0.5, 0],
      },
      { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
    ],
  });

  const jsonBuf = Buffer.from(json, 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const paddedJsonLen = jsonBuf.length + jsonPad;
  const totalLen = 12 + 8 + paddedJsonLen + 8 + 44;
  const glb = Buffer.alloc(totalLen);
  glb.writeUInt32LE(0x46546c67, 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(totalLen, 8);
  glb.writeUInt32LE(paddedJsonLen, 12);
  glb.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(glb, 20);
  for (let i = 0; i < jsonPad; i += 1) glb[20 + jsonBuf.length + i] = 0x20;
  const binOff = 20 + paddedJsonLen;
  glb.writeUInt32LE(44, binOff);
  glb.writeUInt32LE(0x004e4942, binOff + 4);
  bin.copy(glb, binOff + 8);
  return glb;
}

const VALID_GLB = buildTriangleGlb();

let server: Server;
let baseUrl = '';
const tempUserDirs: string[] = [];

async function launchExtensionContext(): Promise<{ context: BrowserContext; sw: Worker }> {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'wis-ux-e2e-'));
  tempUserDirs.push(userDataDir);
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${distPath}`,
      `--load-extension=${distPath}`,
      '--no-sandbox',
    ],
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  return { context, sw };
}

test.afterAll(async () => {
  await Promise.all(
    tempUserDirs.map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)),
  );
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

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
  await mkdir(screenshotDir, { recursive: true });
  await new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/ux-showcase') {
        const longName =
          'very-long-marketing-hero-banner-asset-filename-that-must-truncate-cleanly-without-breaking-card-width-2026.png';
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body style="font-family: system-ui; padding: 32px; background: #f8fafc;">
          <main style="max-width: 720px; margin: 0 auto;">
            <h1>Studio UX Verification Page</h1>
            <img src="/assets/large-hero.svg" width="640" height="480" alt="Large vector hero" />
            <img src="/assets/${longName}" width="120" height="80" alt="Long filename asset" />
            <img src="/assets/${longName}" width="120" height="80" alt="Duplicate long filename asset" />
            <img src="/assets/badge-small.svg" width="32" height="32" alt="Small icon badge" />
            <a href="/assets/showcase.glb">3D Showcase Model</a>
          </main>
        </body></html>`);
      } else if (reqUrl === '/large-collection') {
        const imgs = Array.from({ length: 170 }, (_, i) => {
          return `<img src="/assets/item-${i}.png" width="80" height="80" alt="Collection item ${i}" />`;
        }).join('\n');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body><main>${imgs}</main></body></html>`);
      } else if (reqUrl.endsWith('.svg')) {
        res.setHeader('Content-Type', 'image/svg+xml');
        res.end(reqUrl.includes('large') ? LARGE_SVG : SMALL_SVG);
      } else if (reqUrl.endsWith('.png')) {
        res.setHeader('Content-Type', 'image/png');
        res.end(TINY_PNG);
      } else if (reqUrl === '/assets/showcase.glb') {
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.end(VALID_GLB);
      } else {
        res.statusCode = 404;
        res.end('Not found');
      }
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

test.describe('Phase 4 UX Addendum — Workspace, Asset Library & Multi-Viewport Verification', () => {
  test('verifies detached workspace, smart placement, bulk bar, detail drawer, 3D viewer, themes, and desktop screenshots', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(`${baseUrl}/ux-showcase`, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, `${baseUrl}/ux-showcase`);
      await expect(page.locator('[data-testid="wis-toolbar"]')).toBeVisible();
      await page.screenshot({ path: path.join(screenshotDir, 'ux-toolbar-expanded-dark.png') });

      // Open Assets -> detached sibling workspace opens above compact toolbar without overlapping
      await page.locator('[data-testid="wis-tool-assets"]').click();
      const ws = page.locator('[data-testid="wis-workspace"]');
      const tb = page.locator('[data-testid="wis-toolbar"]');
      await expect(ws).toBeVisible();
      await expect(page.locator('[data-testid="wis-assets-summary"]')).toContainText(
        'of 4 assets',
        {
          timeout: 10000,
        },
      );

      const wsBox = (await ws.boundingBox())!;
      const tbBox = (await tb.boundingBox())!;
      expect(wsBox.y).toBeGreaterThanOrEqual(12);
      expect(wsBox.x).toBeGreaterThanOrEqual(12);
      expect(wsBox.x + wsBox.width).toBeLessThanOrEqual(1280 - 12);
      // Workspace expands cleanly above compact toolbar (non-overlapping)
      expect(wsBox.y + wsBox.height).toBeLessThanOrEqual(tbBox.y);

      await page.screenshot({ path: path.join(screenshotDir, 'ux-assets-workspace-dark.png') });

      // Test format chips & dimension filters
      await page.locator('[data-testid="wis-assets-fmt-png"]').click();
      await expect(page.locator('[data-testid="wis-asset-item-0"]')).toContainText(
        'very-long-marketing',
      );
      // Verify long filename does not widen card outside container
      const longCardBox = (await page.locator('[data-testid="wis-asset-item-0"]').boundingBox())!;
      expect(longCardBox.width).toBeLessThanOrEqual(wsBox.width);

      await page.locator('[data-testid="wis-assets-fmt-all"]').click();
      await page.locator('[data-testid="wis-assets-dim-large"]').click();
      await expect(page.locator('[data-testid="wis-asset-item-0"]')).toContainText(
        'large-hero.svg',
      );
      await page.locator('[data-testid="wis-assets-dim-all"]').click();

      // Bulk selection bar & Copy selected URLs
      await page.locator('[data-testid="wis-assets-select-all"]').click();
      await expect(page.locator('[data-testid="wis-assets-bulk-bar"]')).toContainText('4 assets');

      // Click 3D model card -> opens right-hand Detail Drawer with embedded interactive Three.js viewer
      await page.locator('[data-testid="wis-assets-cat-3d-model"]').click();
      await page.locator('[data-testid="wis-asset-open-detail-0"]').click();
      await expect(page.locator('[data-testid="wis-asset-detail-drawer"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText('Meshes: 1');
      await page.screenshot({ path: path.join(screenshotDir, 'ux-assets-detail-3d-dark.png') });

      // Light theme verification
      await page.locator('[data-testid="wis-assets-cat-all"]').click();
      await page.locator('[data-testid="wis-asset-detail-close"]').click();
      await page.locator('[data-testid="wis-theme-toggle"]').click();
      await expect(ws).toHaveAttribute('data-theme', 'light');
      await page.screenshot({ path: path.join(screenshotDir, 'ux-assets-workspace-light.png') });

      // Verify 1366x768 & 1920x1080 responsive fitting
      for (const vp of [
        { width: 1366, height: 768 },
        { width: 1920, height: 1080 },
      ]) {
        await page.setViewportSize(vp);
        const rWs = (await ws.boundingBox())!;
        expect(rWs.x + rWs.width).toBeLessThanOrEqual(vp.width);
        expect(rWs.y + rWs.height).toBeLessThanOrEqual(vp.height);
      }

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('handles large asset collection windowing and mobile (375x812) without horizontal overflow', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto(`${baseUrl}/large-collection`, { waitUntil: 'domcontentloaded' });

      await toggleExtensionOnTab(sw, `${baseUrl}/large-collection`);
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-workspace"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-assets-summary"]')).toContainText('170 of 170', {
        timeout: 15000,
      });

      // Windowed virtualization caps initial DOM cards to 60 and offers Load more
      const initialCards = await page.locator('[data-testid^="wis-asset-item-"]').count();
      expect(initialCards).toBe(60);
      await expect(page.locator('[data-testid="wis-assets-load-more"]')).toBeVisible();

      const wsBox = (await page.locator('[data-testid="wis-workspace"]').boundingBox())!;
      expect(wsBox.x).toBeGreaterThanOrEqual(0);
      expect(wsBox.x + wsBox.width).toBeLessThanOrEqual(375);

      // Verify no horizontal overflow inside workspace scroll list
      const noHorizontalOverflow = await page.evaluate(() => {
        const host = document.querySelector('web-inspector-studio-host');
        const sr = host?.shadowRoot;
        const scroller = sr?.querySelector(
          '[data-testid="wis-assets-list-scroll"]',
        ) as HTMLElement | null;
        return scroller ? scroller.scrollWidth <= scroller.clientWidth + 2 : false;
      });
      expect(noHorizontalOverflow).toBe(true);

      await page.screenshot({ path: path.join(screenshotDir, 'ux-assets-mobile-375.png') });
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
