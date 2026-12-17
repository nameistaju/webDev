import type { CompanionCaptureRequest, CompanionCaptureResult } from '@wis/shared-types';
import { chromium, type Browser } from 'playwright';
import { installSsrfRouteGuard, navigateAndWaitBounded } from './crawler.js';
import { scrollPageForLazyAssets } from './extractor.js';
import { validateNetworkDestination } from './security.js';

const MAX_PLAYWRIGHT_PHYSICAL_HEIGHT = 16_384;

function parseImageBufferDimensions(
  bytes: Buffer,
  mimeType: 'image/png' | 'image/jpeg',
): { readonly width: number; readonly height: number } | null {
  if (mimeType === 'image/png') {
    if (
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return {
        width: bytes.readUInt32BE(16),
        height: bytes.readUInt32BE(20),
      };
    }
    return null;
  }

  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (offset + 3 >= bytes.length) break;
    const segLen = bytes.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 8 < bytes.length) {
      return {
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segLen;
  }
  return null;
}

export async function capturePageWithPlaywright(
  request: CompanionCaptureRequest,
  signal?: AbortSignal,
): Promise<CompanionCaptureResult> {
  const startedAt = Date.now();
  const allowPrivate = Boolean(request.allowPrivateNetworks);
  const viewportWidth = Math.max(320, Math.min(2560, Math.round(request.viewportWidth || 1440)));
  const viewportHeight = Math.max(320, Math.min(2400, Math.round(request.viewportHeight || 900)));
  const deviceScaleFactor = Math.max(
    1,
    Math.min(3, Math.round((request.deviceScaleFactor || 2) * 100) / 100),
  );
  const format = request.format === 'jpeg' ? 'jpeg' : 'png';
  const quality = Math.max(10, Math.min(100, Math.round(request.quality ?? 92)));
  const mode = request.mode === 'full-page' ? 'full-page' : 'visible';

  const validatedStart = await validateNetworkDestination(request.url, {
    allowPrivateNetworks: allowPrivate,
  });

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: viewportWidth, height: viewportHeight },
      deviceScaleFactor,
    });
    await installSsrfRouteGuard(context, allowPrivate);
    const page = await context.newPage();

    const nav = await navigateAndWaitBounded(
      page,
      validatedStart.toString(),
      'networkidle',
      allowPrivate,
      signal,
    );

    const limitations: string[] = [
      'Captured in an isolated Playwright Chromium session; active-tab edits or authenticated session cookies from your main browser profile are not included.',
    ];
    if (nav.status && nav.status >= 400) {
      limitations.push(`Initial navigation returned HTTP ${nav.status}.`);
    }

    if (mode === 'full-page') {
      await scrollPageForLazyAssets(page);
    }

    // Bounded font + image decode readiness wait before final screenshot
    await page
      .evaluate(async () => {
        try {
          await Promise.race([
            document.fonts?.ready ?? Promise.resolve(),
            new Promise((r) => setTimeout(r, 300)),
          ]);
        } catch {
          // ignore
        }
        const imgs = Array.from(document.querySelectorAll('img')).slice(0, 200);
        await Promise.race([
          Promise.all(
            imgs.map((img) => {
              if (img.complete) return Promise.resolve();
              return new Promise<void>((resolve) => {
                img.addEventListener('load', () => resolve(), { once: true });
                img.addEventListener('error', () => resolve(), { once: true });
              });
            }),
          ),
          new Promise<void>((resolve) => setTimeout(resolve, 900)),
        ]);
      })
      .catch(() => undefined);

    const docMetrics = await page.evaluate(() => ({
      title: document.title || location.hostname || 'Untitled page',
      scrollWidth: Math.max(document.documentElement.scrollWidth, window.innerWidth),
      scrollHeight: Math.max(document.documentElement.scrollHeight, window.innerHeight),
    }));

    const maxSafeCssHeight = Math.max(
      viewportHeight,
      Math.floor(MAX_PLAYWRIGHT_PHYSICAL_HEIGHT / deviceScaleFactor),
    );
    let isComplete = true;
    let useFullPage = mode === 'full-page';
    let clip: { x: number; y: number; width: number; height: number } | undefined;

    if (
      mode === 'full-page' &&
      docMetrics.scrollHeight * deviceScaleFactor > MAX_PLAYWRIGHT_PHYSICAL_HEIGHT
    ) {
      isComplete = false;
      useFullPage = false;
      clip = { x: 0, y: 0, width: viewportWidth, height: maxSafeCssHeight };
      limitations.push(
        `Full-page height (${docMetrics.scrollHeight} CSS px at ${deviceScaleFactor}x DPR) exceeds ${MAX_PLAYWRIGHT_PHYSICAL_HEIGHT} physical px safety cap; captured unscaled top ${maxSafeCssHeight} CSS px.`,
      );
    }

    const rawBuffer = await page.screenshot({
      type: format,
      ...(format === 'jpeg' ? { quality } : {}),
      fullPage: useFullPage,
      ...(clip ? { clip } : {}),
      animations: 'disabled',
      timeout: 25_000,
    });

    const mimeType: 'image/png' | 'image/jpeg' = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const parsedDims = parseImageBufferDimensions(rawBuffer, mimeType);
    const width = parsedDims?.width ?? Math.round(viewportWidth * deviceScaleFactor);
    const height =
      parsedDims?.height ??
      Math.round(
        (mode === 'full-page' ? docMetrics.scrollHeight : viewportHeight) * deviceScaleFactor,
      );

    const dataUrl = `data:${mimeType};base64,${rawBuffer.toString('base64')}`;

    return {
      url: nav.finalUrl,
      title: docMetrics.title,
      mode,
      width,
      height,
      viewportWidth,
      viewportHeight,
      deviceScaleFactor,
      mimeType,
      byteSize: rawBuffer.byteLength,
      isComplete,
      downscaled: false,
      captureDurationMs: Math.max(1, Date.now() - startedAt),
      limitations,
      dataUrl,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
