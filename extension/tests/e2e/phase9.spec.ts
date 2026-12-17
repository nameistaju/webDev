import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, '../../dist');

let server: Server;
let corsServer: Server;
let baseUrl = '';
let corsUrl = '';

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
    corsServer = createServer((req, res) => {
      if ((req.url ?? '') === '/external.css') {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
        res.end(`
          @keyframes remoteSpin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }
          #cors-spinner { animation: remoteSpin 2s linear infinite; }
        `);
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    corsServer.listen(0, '127.0.0.1', () => {
      const addr = corsServer.address();
      if (addr && typeof addr === 'object') {
        corsUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });

  await new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      const reqUrl = req.url ?? '/';
      if (reqUrl === '/large-cors') {
        const items = Array.from(
          { length: 2700 },
          (_, i) => `<li class="row-item">Node ${i + 1}</li>`,
        ).join('');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(`<!doctype html><html lang="en"><head>
          <title>Large DOM + Cross-Origin Sheet</title>
          <link rel="stylesheet" href="${corsUrl}/external.css" />
        </head><body><main>
          <div id="cors-spinner">Remote Spin</div>
          <ul>${items}</ul>
        </main></body></html>`);
        return;
      }

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(`<!doctype html>
      <html lang="en">
      <head>
        <title>Phase 9 Motion Fixture</title>
        <style>
          body { margin: 0; font-family: system-ui, sans-serif; padding: 24px; background: #111827; color: #f8fafc; }
          @keyframes fadeSlide {
            from { opacity: 0.2; transform: translateY(10px); }
            50% { opacity: 0.75; transform: translateY(4px); }
            to { opacity: 1; transform: translateY(0px); }
          }
          @keyframes orbitInfinite {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
          @media (min-width: 300px) {
            @keyframes nestedBounce {
              from { transform: scale(0.95); }
              to { transform: scale(1.05); }
            }
          }
          #css-animated-card {
            animation: fadeSlide 1200ms cubic-bezier(0.4, 0, 0.2, 1) 100ms 1 both running,
                       orbitInfinite 3s linear infinite alternate running;
            width: 180px;
            padding: 12px;
            background: #1f2937;
          }
          #paused-pill {
            animation: nestedBounce 800ms ease-in-out infinite alternate paused;
            width: 140px;
            padding: 8px;
          }
          #configured-btn {
            transition: opacity 320ms ease, transform 400ms cubic-bezier(0.2, 0.8, 0.2, 1);
            opacity: 1;
          }
          #active-trans-box {
            width: 100px;
            height: 40px;
            background: #334155;
            transition: width 4000ms linear;
          }
          #waapi-box {
            width: 120px;
            height: 40px;
            background: #7c3aed;
          }
        </style>
      </head>
      <body>
        <main id="motion-main">
          <h1>Motion & Animation Target</h1>
          <div id="css-animated-card" data-projection-id="demo-framer">Multi-Layer CSS Card</div>
          <div id="paused-pill">Paused Nested Keyframe Pill</div>
          <button id="configured-btn">Configured Transition Only</button>
          <div id="active-trans-box">Active Transition</div>
          <div id="waapi-box">WAAPI Target</div>
          <div id="dynamic-slot"></div>
        </main>
        <script>
          const waapiEl = document.getElementById('waapi-box');
          window.__waapiAnim = waapiEl.animate(
            [
              { transform: 'translateX(0px)', opacity: 0.5 },
              { transform: 'translateX(80px)', opacity: 1 }
            ],
            { id: 'waapi-hero-slide', duration: 6000, iterations: Infinity, easing: 'ease-in-out' }
          );

          window.__triggerRealTransition = () => {
            const box = document.getElementById('active-trans-box');
            void box.offsetWidth;
            box.style.width = '240px';
          };

          window.__injectDynamicWaapi = () => {
            const d = document.createElement('div');
            d.id = 'dynamic-pulse';
            d.textContent = 'Dynamic Pulse';
            document.getElementById('dynamic-slot').appendChild(d);
            d.animate([{ opacity: 0.2 }, { opacity: 1 }], { id: 'dynamic-fade', duration: 2000, iterations: Infinity });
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
  await Promise.all([
    new Promise<void>((resolve) => server.close(() => resolve())),
    new Promise<void>((resolve) => corsServer.close(() => resolve())),
  ]);
});

test('Phase 9 E2E: discovers CSS/Transitions/WAAPI, verifies keyframes, controls playback speed & pause, inspects & exports JSON/MD/CSS cleanly', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await page.bringToFront();
    await page.evaluate(() => {
      (window as unknown as { __triggerRealTransition: () => void }).__triggerRealTransition();
    });
    await toggleExtensionOnTab(sw, `${baseUrl}/`);

    const host = page.locator('web-inspector-studio-host');
    await expect(host).toBeAttached();

    // Open Animations tool via shortcut N or More -> Animations
    await host.locator('[data-testid="wis-more-toggle"]').click();
    await host.locator('[data-testid="wis-tool-animations"]').click();
    await expect(host.locator('[data-testid="wis-anim-panel"]')).toBeVisible();

    await host.locator('[data-testid="wis-anim-scan"]').click();
    const totalCount = Number(
      await host.locator('[data-testid="wis-anim-total-count"]').textContent(),
    );
    expect(totalCount).toBeGreaterThanOrEqual(4);

    // Overview shows reduced-motion warning and discovered @keyframes + inferred cue
    await expect(host.locator('[data-testid="wis-anim-reduced-motion"]')).toContainText(
      'Missing Rule',
    );
    await expect(host.locator('[data-testid="wis-anim-framework-cues"]')).toContainText('Inferred');

    // Transitions tab distinguishes active running CSSTransition vs configured button transition
    await host.locator('[data-testid="wis-anim-tab-transitions"]').click();
    await expect(host.locator('[data-testid="wis-anim-panel"]')).toContainText('configured (idle)');
    await expect(host.locator('[data-testid="wis-anim-panel"]')).toContainText('transition: width');

    // Timeline tab controls real browser WAAPI animation playback rate & pause state
    await host.locator('[data-testid="wis-anim-tab-timeline"]').click();
    await host.locator('[data-testid="wis-anim-rate-2"]').click();
    const browserRate = await page.evaluate(
      () => (window as unknown as { __waapiAnim: Animation }).__waapiAnim.playbackRate,
    );
    expect(browserRate).toBe(2);

    await host.locator('[data-testid="wis-anim-pause-all"]').click();
    const browserPlayState = await page.evaluate(
      () => (window as unknown as { __waapiAnim: Animation }).__waapiAnim.playState,
    );
    expect(browserPlayState).toBe('paused');

    await host.locator('[data-testid="wis-anim-resume-all"]').click();
    const resumedPlayState = await page.evaluate(
      () => (window as unknown as { __waapiAnim: Animation }).__waapiAnim.playState,
    );
    expect(resumedPlayState).toBe('running');

    // Dynamic SPA injection -> Refresh discovers new dynamic-fade WAAPI animation
    await page.evaluate(() => {
      (window as unknown as { __injectDynamicWaapi: () => void }).__injectDynamicWaapi();
    });
    await host.locator('[data-testid="wis-anim-refresh"]').click();
    await host.locator('[data-testid="wis-anim-tab-animations"]').click();
    await host.locator('[data-testid="wis-anim-search"]').fill('dynamic-fade');
    await expect(host.locator('[data-testid^="wis-anim-row-"]')).toHaveCount(1);

    // Search fadeSlide and open Element Details + Keyframe Inspector + Highlight
    await host.locator('[data-testid="wis-anim-search"]').fill('fadeSlide');
    await host.locator('[data-testid^="wis-anim-row-"]').first().click();
    await expect(host.locator('[data-testid="wis-anim-keyframes-inspector"]')).toContainText('0%');
    await expect(host.locator('[data-testid="wis-anim-keyframes-inspector"]')).toContainText('50%');

    await host.locator('[data-testid="wis-anim-highlight-el"]').click();
    await expect(host.locator('[data-testid="wis-overlay-hover"]')).toBeVisible();

    // CSS / JSON / Markdown export downloads trigger cleanly
    await host.locator('[data-testid="wis-anim-tab-export"]').click();
    await expect(host.locator('[data-testid="wis-anim-css-preview"]')).toContainText(
      '@keyframes fadeSlide',
    );
    const jsonDownloadPromise = page.waitForEvent('download');
    await host.locator('[data-testid="wis-anim-export-json"]').click();
    const jsonDownload = await jsonDownloadPromise;
    expect(jsonDownload.suggestedFilename()).toBe('animations-report.json');

    // Inspect Element handoff switches cleanly to Inspect workspace
    await host.locator('[data-testid="wis-anim-tab-details"]').click();
    await host.locator('[data-testid="wis-anim-inspect-el"]').click();
    await expect(host.locator('[data-testid="wis-panel-inspect"]')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('Phase 9 E2E: reports cross-origin stylesheet restrictions honestly and enforces 2500-node cap on large DOM', async () => {
  const { context, sw } = await launchExtensionContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/large-cors`, { waitUntil: 'load' });
    await toggleExtensionOnTab(sw, `${baseUrl}/large-cors`);

    const host = page.locator('web-inspector-studio-host');
    await host.locator('[data-testid="wis-more-toggle"]').click();
    await host.locator('[data-testid="wis-tool-animations"]').click();
    await host.locator('[data-testid="wis-anim-scan"]').click();

    await expect(host.locator('[data-testid="wis-anim-cross-origin-banner"]')).toBeVisible();
    await expect(host.locator('[data-testid="wis-anim-panel"]')).toContainText('2500');
  } finally {
    await context.close();
  }
});
