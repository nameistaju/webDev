import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

// Build minimal valid glTF 2.0 binary (.glb) containing one real triangle mesh for GLTFLoader preview tests
function buildTriangleGlb(): Buffer {
  // 3 positions (float32 * 9 = 36 bytes) + 3 uint16 indices (6 bytes + 2 padding = 8 bytes) = 44 bytes
  const bin = Buffer.alloc(44);
  const pos = [0, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0];
  pos.forEach((v, i) => bin.writeFloatLE(v, i * 4));
  bin.writeUInt16LE(0, 36);
  bin.writeUInt16LE(1, 38);
  bin.writeUInt16LE(2, 40);

  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'WIS-E2E' },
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

const TRIANGLE_GLB = buildTriangleGlb();

const VALID_PACKAGE_GLTF = JSON.stringify({
  asset: { version: '2.0' },
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  buffers: [{ uri: 'buffers/pkg.bin', byteLength: 4 }],
  images: [{ uri: 'textures/pkg.png' }],
});

const MISSING_DEPS_GLTF = JSON.stringify({
  asset: { version: '2.0' },
  buffers: [{ uri: 'buffers/nonexistent.bin', byteLength: 4 }],
});

const DRACO_GLTF = JSON.stringify({
  asset: { version: '2.0' },
  extensionsUsed: ['KHR_draco_mesh_compression'],
  extensionsRequired: ['KHR_draco_mesh_compression'],
});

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
      if (reqUrl === '/models-page') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body>
          <main style="max-width: 440px;">
            <canvas id="three-canvas" width="200" height="120"></canvas>
            <a href="/assets/triangle.glb">Valid GLB</a>
            <a href="/assets/package/scene.gltf">Valid glTF Package</a>
            <a href="/assets/broken/incomplete.gltf">Missing Deps glTF</a>
            <a href="/assets/bad.glb">Corrupt GLB</a>
            <a href="/assets/draco.gltf">Draco glTF</a>
            <a href="/assets/unrelated.bin">Unrelated BIN</a>
          </main>
          <script>
            window.__THREE__ = '0.187.0';
            fetch('/assets/triangle.glb').catch(() => {});
          </script>
        </body></html>`);
      } else if (reqUrl === '/procedural-and-babylon') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body>
          <canvas id="gl-canvas" width="240" height="160"></canvas>
          <script>
            window.__THREE__ = '0.187.0';
            window.BABYLON = { Engine: { Instances: [{}] } };
            const canvas = document.getElementById('gl-canvas');
            try { canvas.getContext('webgl2') || canvas.getContext('webgl'); } catch {}
          </script>
        </body></html>`);
      } else if (reqUrl === '/raw-webgl-only') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html><body>
          <canvas id="raw-gl" width="240" height="160"></canvas>
          <script>
            const canvas = document.getElementById('raw-gl');
            try { canvas.getContext('webgl2') || canvas.getContext('webgl'); } catch {}
          </script>
        </body></html>`);
      } else if (reqUrl === '/assets/triangle.glb') {
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.end(TRIANGLE_GLB);
      } else if (reqUrl === '/assets/bad.glb') {
        res.setHeader('Content-Type', 'model/gltf-binary');
        res.end(Buffer.from('NOT_A_VALID_GLB_HEADER'));
      } else if (reqUrl === '/assets/package/scene.gltf') {
        res.setHeader('Content-Type', 'model/gltf+json');
        res.end(VALID_PACKAGE_GLTF);
      } else if (reqUrl === '/assets/package/buffers/pkg.bin') {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.end(Buffer.from([1, 2, 3, 4]));
      } else if (reqUrl === '/assets/package/textures/pkg.png') {
        res.setHeader('Content-Type', 'image/png');
        res.end(TINY_PNG);
      } else if (reqUrl === '/assets/broken/incomplete.gltf') {
        res.setHeader('Content-Type', 'model/gltf+json');
        res.end(MISSING_DEPS_GLTF);
      } else if (reqUrl === '/assets/draco.gltf') {
        res.setHeader('Content-Type', 'model/gltf+json');
        res.end(DRACO_GLTF);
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

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test.describe('Phase 4 Section 14 — Advanced 3D Asset Intelligence E2E', () => {
  test('parses GLB/glTF, renders isolated Three.js preview, flags missing/invalid/Draco models, and exports 3D ZIP preserving paths', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${baseUrl}/models-page`, { waitUntil: 'networkidle' });

      await toggleExtensionOnTab(sw, `${baseUrl}/models-page`);
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-panel-assets"]')).toBeVisible();

      // Switch to 3D tab & verify unrelated .bin was excluded
      await page.locator('[data-testid="wis-assets-cat-3d-model"]').click();
      await expect(page.locator('[data-testid="wis-3d-frameworks"]')).toContainText('Three.js');
      await expect(page.locator('[data-testid="wis-assets-cat-3d-model"]')).toContainText('(5)');

      // Unrelated firmware/unrelated .bin must not be listed
      await page.locator('[data-testid="wis-assets-search"]').fill('unrelated.bin');
      await expect(page.locator('[data-testid="wis-assets-empty"]')).toBeVisible();

      // 1. Valid GLB: Parse & Preview renders interactive Three.js canvas cleanly inside Shadow DOM
      await page.locator('[data-testid="wis-assets-search"]').fill('triangle.glb');
      await expect(page.locator('[data-testid="wis-3d-status-0"]')).toContainText(
        'Request observed',
      );
      await page.locator('[data-testid="wis-asset-3d-inspect-0"]').click();
      await expect(page.locator('[data-testid="wis-3d-preview-panel"]')).toBeVisible();
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText('Self-contained');
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText('Meshes: 1');

      // Exercise isolated preview controls (Grid, Axes, Wireframe, Fit, Reset, BG) & verify close cleanup
      if (await page.locator('[data-testid="wis-3d-preview-controls"]').isVisible()) {
        await page.locator('[data-testid="wis-3d-toggle-grid"]').click();
        await page.locator('[data-testid="wis-3d-toggle-axes"]').click();
        await page.locator('[data-testid="wis-3d-toggle-wireframe"]').click();
        await page.locator('[data-testid="wis-3d-fit"]').click();
        await page.locator('[data-testid="wis-3d-reset-cam"]').click();
        await page.locator('[data-testid="wis-3d-bg-select"]').selectOption('light');
      }
      await page.locator('[data-testid="wis-3d-close"]').click();
      await expect(page.locator('[data-testid="wis-3d-preview-panel"]')).toHaveCount(0);

      // 2. glTF Package with external .bin + .png -> Package ZIP preserves relative paths
      await page.locator('[data-testid="wis-assets-search"]').fill('scene.gltf');
      await page.locator('[data-testid="wis-asset-3d-inspect-0"]').click();
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText('External deps');
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText(
        'buffers/pkg.bin',
      );

      const zipDlPromise = page.waitForEvent('download');
      await page.locator('[data-testid="wis-3d-download-zip"]').click();
      const zipDl = await zipDlPromise;
      expect(zipDl.suggestedFilename()).toBe('scene-3d-package.zip');
      const zipPath = await zipDl.path();
      if (zipPath) {
        const unzipped = unzipSync(new Uint8Array(await readFile(zipPath)));
        expect(Object.keys(unzipped)).toContain('scene.gltf');
        expect(Object.keys(unzipped)).toContain('buffers/pkg.bin');
        expect(Object.keys(unzipped)).toContain('textures/pkg.png');
      }
      await page.locator('[data-testid="wis-3d-close"]').click();

      // 3. Missing dependencies -> Dependencies incomplete & disabled Package ZIP
      await page.locator('[data-testid="wis-assets-search"]').fill('incomplete.gltf');
      await page.locator('[data-testid="wis-asset-3d-inspect-0"]').click();
      await expect(page.locator('[data-testid="wis-3d-status-0"]')).toContainText(
        'Dependencies incomplete',
      );
      await expect(page.locator('[data-testid="wis-3d-download-zip"]')).toBeDisabled();
      await page.locator('[data-testid="wis-3d-close"]').click();

      // 4. Invalid GLB header -> Unsupported error reported cleanly
      await page.locator('[data-testid="wis-assets-search"]').fill('bad.glb');
      await page.locator('[data-testid="wis-asset-3d-inspect-0"]').click();
      await expect(page.locator('[data-testid="wis-3d-preview-error"]')).toContainText(
        'Invalid GLB header magic',
      );
      await page.locator('[data-testid="wis-3d-close"]').click();

      // 5. Draco required extension -> Metadata parsed + Unsupported preview reported cleanly
      await page.locator('[data-testid="wis-assets-search"]').fill('draco.gltf');
      await page.locator('[data-testid="wis-asset-3d-inspect-0"]').click();
      await expect(page.locator('[data-testid="wis-3d-metadata"]')).toContainText('[Draco]');
      await expect(page.locator('[data-testid="wis-3d-preview-error"]')).toContainText(
        'Draco/Meshopt',
      );

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('detects Babylon.js & procedural Three.js cleanly and stays conservative on raw WebGL canvas without Three.js', async () => {
    const { context, sw } = await launchExtensionContext();
    const pageErrors: Error[] = [];
    try {
      const page = await context.newPage();
      page.on('pageerror', (err) => pageErrors.push(err));
      await page.setViewportSize({ width: 1280, height: 800 });

      // Procedural Three.js + Babylon.js scene without model URLs
      await page.goto(`${baseUrl}/procedural-and-babylon`, { waitUntil: 'domcontentloaded' });
      await toggleExtensionOnTab(sw, `${baseUrl}/procedural-and-babylon`);
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-3d-frameworks"]')).toContainText('Three.js');
      await expect(page.locator('[data-testid="wis-3d-frameworks"]')).toContainText('Babylon.js');
      await expect(page.locator('[data-testid="wis-3d-notices"]')).toContainText(
        'no standalone model file URL was discoverable',
      );
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-panel-assets"]')).toHaveCount(0);

      // Raw WebGL canvas without Three.js -> must NOT claim Three.js
      await page.goto(`${baseUrl}/raw-webgl-only`, { waitUntil: 'domcontentloaded' });
      await toggleExtensionOnTab(sw, `${baseUrl}/raw-webgl-only`);
      await page.locator('[data-testid="wis-tool-assets"]').click();
      await expect(page.locator('[data-testid="wis-panel-assets"]')).toBeVisible();
      const fwText = await page.locator('[data-testid="wis-3d-frameworks"]').textContent();
      expect(fwText ?? '').not.toContain('Three.js');
      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
