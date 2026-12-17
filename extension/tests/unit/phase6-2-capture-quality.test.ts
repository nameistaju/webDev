import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createIndexedDbCaptureStore } from '../../src/background/capture-store.js';
import { handleExtensionMessage, type BackgroundAdapter } from '../../src/background/controller.js';
import {
  buildCaptureFilename,
  clampJpegQuality,
  computeSafeCanvasDimensions,
  downloadDataUrlFile,
  encodeCanvasToDataUrl,
  executePageCapture,
  exportCapturesZip,
  fileExtensionForMime,
  findFixedAndStickyElements,
  parseImageDimensionsFromBytes,
  readActualScrollPosition,
  restoreFixedElements,
  setFixedElementsVisibility,
  waitForVisibleImagesAndFonts,
} from '../../src/modules/capture-engine/index.js';
import { compareVisualImages } from '../../src/modules/visual-comparison-engine/index.js';

function createPngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false); // IHDR length
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // 'IHDR'
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

function createPngDataUrl(width: number, height: number): string {
  const bytes = createPngBytes(width, height);
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}

function createJpegBytes(width: number, height: number): Uint8Array {
  // Minimal SOI + SOF0 marker bytes containing height & width
  const bytes = new Uint8Array(12);
  bytes[0] = 0xff;
  bytes[1] = 0xd8; // SOI
  bytes[2] = 0xff;
  bytes[3] = 0xc0; // SOF0
  bytes[4] = 0x00;
  bytes[5] = 0x0b; // segment length
  bytes[6] = 8; // precision
  bytes[7] = (height >> 8) & 0xff;
  bytes[8] = height & 0xff;
  bytes[9] = (width >> 8) & 0xff;
  bytes[10] = width & 0xff;
  return bytes;
}

interface DrawCallRecord {
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
  readonly dx: number;
  readonly dy: number;
  readonly dw: number;
  readonly dh: number;
  readonly targetWidth: number;
  readonly targetHeight: number;
}

function installCanvasTestHarness(options?: { readonly supportJpeg?: boolean }) {
  const drawCalls: DrawCallRecord[] = [];
  const fillCalls: { fillStyle: string; w: number; h: number }[] = [];
  const encodedCalls: { mime: string; quality?: unknown }[] = [];

  const proto = HTMLCanvasElement.prototype;
  const origGetContext = proto.getContext;
  const origToDataURL = proto.toDataURL;

  vi.spyOn(proto, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
    kind: string,
  ) {
    if (kind !== '2d') return null;
    const getCanvasDims = () => ({ w: this.width, h: this.height });
    const ctx = {
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'low',
      fillStyle: '#000000',
      fillRect(_x: number, _y: number, w: number, h: number) {
        fillCalls.push({ fillStyle: String(this.fillStyle), w, h });
      },
      drawImage(
        _img: unknown,
        a1: number,
        a2: number,
        a3?: number,
        a4?: number,
        a5?: number,
        a6?: number,
        a7?: number,
        a8?: number,
      ) {
        if (typeof a8 === 'number') {
          const dims = getCanvasDims();
          drawCalls.push({
            sx: a1,
            sy: a2,
            sw: a3!,
            sh: a4!,
            dx: a5!,
            dy: a6!,
            dw: a7!,
            dh: a8,
            targetWidth: dims.w,
            targetHeight: dims.h,
          });
        }
      },
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: () => undefined,
    };
    return ctx as unknown as CanvasRenderingContext2D;
  });

  vi.spyOn(proto, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
    mime = 'image/png',
    quality?: unknown,
  ) {
    encodedCalls.push({ mime, quality });
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    if (mime === 'image/jpeg' && options?.supportJpeg !== false) {
      return `data:image/jpeg;base64,${Buffer.from(createJpegBytes(w, h)).toString('base64')}`;
    }
    return createPngDataUrl(w, h);
  });

  const origCreateImageBitmap = globalThis.createImageBitmap;
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async (blob: Blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const dims = parseImageDimensionsFromBytes(bytes, blob.type || 'image/png') ?? {
        width: 100,
        height: 100,
      };
      return {
        width: dims.width,
        height: dims.height,
        close: vi.fn(),
      };
    }),
  );

  return {
    drawCalls,
    fillCalls,
    encodedCalls,
    restore: () => {
      vi.stubGlobal('createImageBitmap', origCreateImageBitmap);
      proto.getContext = origGetContext;
      proto.toDataURL = origToDataURL;
    },
  };
}

describe('Phase 6.2 Viewport DPR Accuracy & Region Cropping', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div>Test surface</div>';
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(16);
      return 1;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([1, 1.25, 1.5, 2])(
    'preserves physical viewport resolution and crops region accurately at DPR %s without double scaling',
    async (dpr) => {
      const harness = installCanvasTestHarness();
      try {
        const cssW = 1280;
        const cssH = 800;
        const physW = Math.round(cssW * dpr);
        const physH = Math.round(cssH * dpr);

        Object.defineProperty(window, 'innerWidth', { value: cssW, configurable: true });
        Object.defineProperty(window, 'innerHeight', { value: cssH, configurable: true });
        Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
        Object.defineProperty(document.documentElement, 'scrollWidth', {
          value: cssW,
          configurable: true,
        });
        Object.defineProperty(document.documentElement, 'scrollHeight', {
          value: cssH,
          configurable: true,
        });

        const rawPng = createPngDataUrl(physW, physH);

        // 1. Visible viewport PNG preserves original Chrome bytes without canvas re-encode
        const vis = await executePageCapture(
          document,
          window,
          { mode: 'visible', hideStudioUi: false, fixedHeaderHandling: 'keep-all', format: 'png' },
          { captureVisibleTab: () => Promise.resolve(rawPng) },
        );
        expect(vis.artifact.width).toBe(physW);
        expect(vis.artifact.height).toBe(physH);
        expect(vis.artifact.devicePixelRatio).toBe(dpr);
        expect(vis.artifact.dataUrl).toBe(rawPng);
        expect(vis.artifact.isComplete).toBe(true);
        expect(vis.artifact.downscaled).toBe(false);

        // 2. Region crop maps CSS rect -> physical pixels via bitmap ratio, never double DPR
        const region = { x: 100, y: 80, width: 200, height: 120 };
        const reg = await executePageCapture(
          document,
          window,
          {
            mode: 'region',
            hideStudioUi: false,
            fixedHeaderHandling: 'keep-all',
            format: 'png',
            region,
          },
          { captureVisibleTab: () => Promise.resolve(rawPng) },
        );
        expect(reg.artifact.width).toBe(Math.round(region.width * dpr));
        expect(reg.artifact.height).toBe(Math.round(region.height * dpr));
        expect(reg.artifact.downscaled).toBe(false);
        expect(reg.artifact.backend).toBe('extension-tab');
      } finally {
        harness.restore();
      }
    },
  );
});

describe('Phase 6.2 Full-Page Stitching, Fixed Elements, Lazy Images & Cancellation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses controlled overlap, actual fractional scroll readback, top/bottom fixed element visibility, and restores all styles', async () => {
    const harness = installCanvasTestHarness();
    let currentScrollY = 0;

    try {
      const cssW = 1000;
      const cssH = 800;
      const totalH = 2005; // Fractional non-multiple of viewport
      const dpr = 2;

      document.body.innerHTML = `
        <header id="top-hdr" style="position: fixed; top: 0; left: 0; width: 1000px; height: 50px; transition: opacity 0.2s;">Top</header>
        <footer id="bot-ftr" style="position: fixed; bottom: 0; left: 0; width: 1000px; height: 40px;">Footer</footer>
      `;

      const hdr = document.getElementById('top-hdr')!;
      const ftr = document.getElementById('bot-ftr')!;
      vi.spyOn(hdr, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        width: 1000,
        height: 50,
        right: 1000,
        bottom: 50,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      vi.spyOn(ftr, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 760,
        width: 1000,
        height: 40,
        right: 1000,
        bottom: 800,
        x: 0,
        y: 760,
        toJSON: () => ({}),
      });

      Object.defineProperty(window, 'innerWidth', { value: cssW, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: cssH, configurable: true });
      Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
      Object.defineProperty(document.documentElement, 'scrollWidth', {
        value: cssW,
        configurable: true,
      });
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        value: totalH,
        configurable: true,
      });
      Object.defineProperty(window, 'scrollY', {
        get: () => currentScrollY,
        configurable: true,
      });
      Object.defineProperty(window, 'scrollX', { get: () => 0, configurable: true });
      vi.spyOn(window, 'scrollTo').mockImplementation(
        (opts?: ScrollToOptions | number, yArg?: number) => {
          const nextY = typeof opts === 'number' ? (yArg ?? 0) : (opts?.top ?? 0);
          // Simulate slight fractional browser rounding (0.5px drift)
          currentScrollY = Math.max(
            0,
            Math.min(totalH - cssH, Math.round(nextY - (nextY > 0 ? 0.5 : 0))),
          );
        },
      );
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(16);
        return 1;
      });

      const sliceHeaderVis: string[] = [];
      const sliceFooterVis: string[] = [];
      let callCount = 0;

      const res = await executePageCapture(
        document,
        window,
        {
          mode: 'full-page',
          hideStudioUi: false,
          fixedHeaderHandling: 'hide-after-first',
          tileOverlapPx: 48,
        },
        {
          captureVisibleTab: () => {
            callCount += 1;
            sliceHeaderVis.push(hdr.style.visibility || 'visible');
            sliceFooterVis.push(ftr.style.visibility || 'visible');
            return Promise.resolve(createPngDataUrl(cssW * dpr, cssH * dpr));
          },
        },
      );

      expect(callCount).toBe(3); // offsets: 0, 752, 1205
      // Slice 0 shows top header, hides fixed footer; Slice 1 hides both; Last slice restores fixed footer!
      expect(sliceHeaderVis).toEqual(['visible', 'hidden', 'hidden']);
      expect(sliceFooterVis).toEqual(['hidden', 'hidden', 'visible']);
      // All styles & initial scroll position restored cleanly afterward
      expect(hdr.style.visibility).toBe('');
      expect(hdr.style.transition).toBe('opacity 0.2s');
      expect(ftr.style.visibility).toBe('');
      expect(currentScrollY).toBe(0);

      // Final full-page resolution preserved cleanly at 2x DPR (no width narrowing!)
      expect(res.artifact.width).toBe(2000);
      expect(res.artifact.height).toBe(4010);
      expect(res.artifact.downscaled).toBe(false);
      expect(res.artifact.isComplete).toBe(true);

      // Verify overlap cropping skipped already-covered source pixels cleanly
      const sliceStitchCalls = harness.drawCalls.filter((d) => d.targetHeight === 4010);
      expect(sliceStitchCalls).toHaveLength(3);
      expect(sliceStitchCalls[0]!.sy).toBe(0);
      expect(sliceStitchCalls[0]!.dy).toBe(0);
      expect(sliceStitchCalls[1]!.sy).toBeGreaterThan(0);
      expect(sliceStitchCalls[1]!.dy).toBe(sliceStitchCalls[0]!.sh);
    } finally {
      harness.restore();
    }
  });

  it('awaits lazy images up to bounded timeout without hanging on broken/slow images', async () => {
    document.body.innerHTML = `<img id="lazy-ok" src="about:blank" /><img id="lazy-slow" src="https://slow.invalid/1.png" />`;
    const okImg = document.getElementById('lazy-ok') as HTMLImageElement;
    const slowImg = document.getElementById('lazy-slow') as HTMLImageElement;

    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    vi.spyOn(okImg, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 300,
      left: 0,
      right: 200,
      width: 200,
      height: 200,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    });
    vi.spyOn(slowImg, 'getBoundingClientRect').mockReturnValue({
      top: 200,
      bottom: 400,
      left: 0,
      right: 200,
      width: 200,
      height: 200,
      x: 0,
      y: 200,
      toJSON: () => ({}),
    });
    Object.defineProperty(okImg, 'complete', { value: false, configurable: true });
    Object.defineProperty(slowImg, 'complete', { value: false, configurable: true });

    setTimeout(() => {
      okImg.dispatchEvent(new Event('load'));
    }, 15);

    const waited = await waitForVisibleImagesAndFonts(document, window, undefined, 80);
    expect(waited.timedOutCount).toBe(1);
  });

  it('restores scroll position, fixed elements, and Studio UI cleanly when aborted mid-capture', async () => {
    const harness = installCanvasTestHarness();
    let scrollY = 125;
    let uiVisible = true;
    try {
      document.body.innerHTML = `<header id="hdr" style="position: fixed; top: 0; width: 500px; height: 40px;">Hdr</header>`;
      const hdr = document.getElementById('hdr')!;
      vi.spyOn(hdr, 'getBoundingClientRect').mockReturnValue({
        top: 0,
        bottom: 40,
        left: 0,
        right: 500,
        width: 500,
        height: 40,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });
      Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
      Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
      Object.defineProperty(document.documentElement, 'scrollWidth', {
        value: 800,
        configurable: true,
      });
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        value: 2400,
        configurable: true,
      });
      Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true });
      Object.defineProperty(window, 'scrollX', { get: () => 0, configurable: true });
      vi.spyOn(window, 'scrollTo').mockImplementation(
        (opts?: ScrollToOptions | number, yArg?: number) => {
          scrollY = typeof opts === 'number' ? (yArg ?? 0) : (opts?.top ?? 0);
        },
      );
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(16);
        return 1;
      });

      const controller = new AbortController();
      let grabs = 0;

      await expect(
        executePageCapture(
          document,
          window,
          { mode: 'full-page', hideStudioUi: true, fixedHeaderHandling: 'hide-after-first' },
          {
            signal: controller.signal,
            setStudioUiVisible: (v) => {
              uiVisible = v;
            },
            captureVisibleTab: () => {
              grabs += 1;
              if (grabs === 2) {
                controller.abort();
              }
              return Promise.resolve(createPngDataUrl(800, 600));
            },
          },
        ),
      ).rejects.toMatchObject({ name: 'AbortError' });

      expect(scrollY).toBe(125);
      expect(uiVisible).toBe(true);
      expect(hdr.style.visibility).toBe('');
    } finally {
      harness.restore();
    }
  });

  it('classifies and restores fixed top/bottom handles cleanly via setFixedElementsVisibility', () => {
    document.body.innerHTML = `<div id="f" style="position: sticky; top: 0;">Sticky</div>`;
    const f = document.getElementById('f')!;
    vi.spyOn(f, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 40,
      left: 0,
      right: 100,
      width: 100,
      height: 40,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const handles = findFixedAndStickyElements(document, window);
    setFixedElementsVisibility(handles, { top: false, bottom: false, floating: false });
    expect(f.style.visibility).toBe('hidden');
    restoreFixedElements(handles);
    expect(f.style.visibility).toBe('');
    expect(readActualScrollPosition({ kind: 'window', element: null } as never, window).left).toBe(
      window.scrollX,
    );
  });
});

describe('Phase 6.2 Encoding, Oversize Memory Safety & Export Integrity', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('encodes JPEG with white background compositing, preserves PNG alpha, clamps quality, and writes correct ZIP extensions', async () => {
    const harness = installCanvasTestHarness({ supportJpeg: true });
    try {
      expect(clampJpegQuality(undefined)).toBe(0.92);
      expect(clampJpegQuality(0.01)).toBe(0.1);
      expect(clampJpegQuality(1.5)).toBe(1);
      expect(fileExtensionForMime('image/png')).toBe('png');
      expect(fileExtensionForMime('image/jpeg')).toBe('jpg');
      expect(buildCaptureFilename('Hero Card', 'image/jpeg')).toBe('hero-card.jpg');

      const canvas = document.createElement('canvas');
      canvas.width = 400;
      canvas.height = 300;
      const jpeg = encodeCanvasToDataUrl(canvas, 'jpeg', 0.85);
      expect(jpeg.mimeType).toBe('image/jpeg');
      expect(harness.fillCalls[0]?.fillStyle).toBe('#ffffff');
      expect(harness.encodedCalls.at(-1)).toEqual({ mime: 'image/jpeg', quality: 0.85 });

      const pngBytes = createPngBytes(400, 300);
      expect(parseImageDimensionsFromBytes(pngBytes, 'image/png')).toEqual({
        width: 400,
        height: 300,
      });

      const jpegBytes = createJpegBytes(800, 600);
      expect(parseImageDimensionsFromBytes(jpegBytes, 'image/jpeg')).toEqual({
        width: 800,
        height: 600,
      });

      // Verify ZIP export writes untouched bytes & matching extensions + revokes object URL
      const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-zip');
      const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      let capturedZipBlob: Blob | null = null;
      createUrlSpy.mockImplementation((obj: Blob | MediaSource) => {
        capturedZipBlob = obj as Blob;
        return 'blob:mock-zip';
      });
      vi.useFakeTimers();

      const pngDataUrl = createPngDataUrl(400, 300);
      const jpegDataUrl = `data:image/jpeg;base64,${Buffer.from(jpegBytes).toString('base64')}`;
      const count = await exportCapturesZip(document, [
        {
          metadata: {
            id: 'c1',
            label: 'Alpha',
            mode: 'visible',
            url: 'https://example.com',
            title: 'A',
            width: 400,
            height: 300,
            viewportWidth: 400,
            viewportHeight: 300,
            devicePixelRatio: 1,
            byteSize: 24,
            createdAt: '2026-12-07T00:00:00Z',
            sliceCount: 1,
            downscaled: false,
            fixedElementsHidden: 0,
            scrollContainerSelector: null,
            limitations: [],
            mimeType: 'image/png',
          },
          mimeType: 'image/png',
          dataUrl: pngDataUrl,
          thumbnailDataUrl: pngDataUrl,
        },
        {
          metadata: {
            id: 'c2',
            label: 'Beta',
            mode: 'visible',
            url: 'https://example.com',
            title: 'B',
            width: 800,
            height: 600,
            viewportWidth: 800,
            viewportHeight: 600,
            devicePixelRatio: 1,
            byteSize: 12,
            createdAt: '2026-12-07T00:01:00Z',
            sliceCount: 1,
            downscaled: false,
            fixedElementsHidden: 0,
            scrollContainerSelector: null,
            limitations: [],
            mimeType: 'image/jpeg',
          },
          mimeType: 'image/jpeg',
          dataUrl: jpegDataUrl,
          thumbnailDataUrl: pngDataUrl,
        },
      ]);

      expect(count).toBe(2);
      expect(capturedZipBlob).not.toBeNull();
      const zippedBuf = new Uint8Array(await capturedZipBlob!.arrayBuffer());
      const entries = unzipSync(zippedBuf);
      expect(Object.keys(entries)).toContain('captures/alpha.png');
      expect(Object.keys(entries)).toContain('captures/beta.jpg');
      expect(entries['captures/alpha.png']).toEqual(pngBytes);
      expect(entries['captures/beta.jpg']).toEqual(jpegBytes);

      downloadDataUrlFile(document, pngDataUrl, 'alpha.png');
      vi.advanceTimersByTime(1500);
      expect(revokeSpy).toHaveBeenCalledTimes(2);
      vi.useRealTimers();
    } finally {
      harness.restore();
    }
  });

  it('refuses silent downscaling on huge pages in strict mode and supports explicit scaled alternative', async () => {
    const harness = installCanvasTestHarness();
    try {
      const cssW = 1280;
      const cssH = 900;
      const dpr = 2; // physical slice: 2560 x 1800 -> max unscaled height = 16384 (42M / 2560 = 16406, capped at 16384)
      const hugeScrollH = 12_000; // 24,000 physical px (> 16,384 limit!)
      let scrollY = 0;

      document.body.innerHTML = '<main>Huge Page</main>';
      Object.defineProperty(window, 'innerWidth', { value: cssW, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: cssH, configurable: true });
      Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
      Object.defineProperty(document.documentElement, 'scrollWidth', {
        value: cssW,
        configurable: true,
      });
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        value: hugeScrollH,
        configurable: true,
      });
      Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true });
      Object.defineProperty(window, 'scrollX', { get: () => 0, configurable: true });
      vi.spyOn(window, 'scrollTo').mockImplementation(
        (opts?: ScrollToOptions | number, yArg?: number) => {
          scrollY = typeof opts === 'number' ? (yArg ?? 0) : (opts?.top ?? 0);
        },
      );
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(16);
        return 1;
      });

      const strictRes = await executePageCapture(
        document,
        window,
        {
          mode: 'full-page',
          hideStudioUi: false,
          fixedHeaderHandling: 'keep-all',
          oversizeHandling: 'strict',
        },
        { captureVisibleTab: () => Promise.resolve(createPngDataUrl(cssW * dpr, cssH * dpr)) },
      );

      expect(strictRes.artifact.width).toBe(2560); // Unscaled native width preserved!
      expect(strictRes.artifact.height).toBe(16_384);
      expect(strictRes.artifact.downscaled).toBe(false);
      expect(strictRes.artifact.exceededSafeLimits).toBe(true);
      expect(strictRes.artifact.isComplete).toBe(false);
      expect(strictRes.artifact.intendedWidth).toBe(2560);
      expect(strictRes.artifact.intendedHeight).toBe(24_000);
      expect(strictRes.artifact.suggestedScale).toBeLessThan(1);

      const expectedScaled = computeSafeCanvasDimensions(2560, 24_000);
      const scaledRes = await executePageCapture(
        document,
        window,
        {
          mode: 'full-page',
          hideStudioUi: false,
          fixedHeaderHandling: 'keep-all',
          oversizeHandling: 'downscale',
        },
        { captureVisibleTab: () => Promise.resolve(createPngDataUrl(cssW * dpr, cssH * dpr)) },
      );

      expect(scaledRes.artifact.downscaled).toBe(true);
      expect(scaledRes.artifact.width).toBe(expectedScaled.width);
      expect(scaledRes.artifact.height).toBe(expectedScaled.height);
    } finally {
      harness.restore();
    }
  });

  it('guards visual comparison against OOM pixel allocation and maps IndexedDB quota errors to QUOTA_EXCEEDED', async () => {
    const harness = installCanvasTestHarness();
    try {
      await expect(
        compareVisualImages(
          {
            id: 'b',
            label: 'Base',
            source: 'uploaded-file',
            width: 5000,
            height: 10000,
            byteSize: 100,
            createdAt: '2026-12-07T00:00:00Z',
            dataUrl: createPngDataUrl(5000, 10000),
          },
          {
            id: 'c',
            label: 'Cand',
            source: 'uploaded-file',
            width: 5000,
            height: 10000,
            byteSize: 100,
            createdAt: '2026-12-07T00:00:00Z',
            dataUrl: createPngDataUrl(5000, 10000),
          },
        ),
      ).rejects.toThrow(/exceed safe browser pixel budget/i);
    } finally {
      harness.restore();
    }

    // IndexedDB QuotaExceededError mapping test
    const fakeIdb: IDBFactory = {
      open: () => {
        const req: Record<string, unknown> = {
          result: {
            objectStoreNames: { contains: () => true },
            transaction: (_name: string, mode: string) => ({
              objectStore: () =>
                mode === 'readonly'
                  ? {
                      getAll: () => {
                        const r: Record<string, unknown> = { result: [] };
                        queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
                        return r;
                      },
                    }
                  : {
                      put: () => {
                        const r: Record<string, unknown> = {
                          error: new DOMException('Quota exceeded', 'QuotaExceededError'),
                        };
                        queueMicrotask(() => (r.onerror as (() => void) | undefined)?.());
                        return r;
                      },
                    },
              set oncomplete(fn: () => void) {
                queueMicrotask(fn);
              },
            }),
          },
        };
        queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
        return req as unknown as IDBOpenDBRequest;
      },
    } as unknown as IDBFactory;

    const store = createIndexedDbCaptureStore(fakeIdb);
    const sampleRec = {
      metadata: {
        id: 'q1',
        label: 'Quota Test',
        mode: 'visible' as const,
        url: 'https://example.com',
        title: 'Q',
        width: 100,
        height: 100,
        viewportWidth: 100,
        viewportHeight: 100,
        devicePixelRatio: 1,
        byteSize: 100,
        createdAt: '2026-12-07T00:00:00Z',
        sliceCount: 1,
        downscaled: false,
        fixedElementsHidden: 0,
        scrollContainerSelector: null,
        limitations: [],
      },
      mimeType: 'image/png' as const,
      dataUrl: 'data:image/png;base64,AAAA',
      thumbnailDataUrl: 'data:image/png;base64,AAAA',
    };

    await expect(store.saveCapture(sampleRec)).rejects.toThrow(/storage quota exceeded/i);

    const adapter: BackgroundAdapter = {
      storage: { get: () => Promise.resolve({}), set: () => Promise.resolve() },
      captureStore: store,
      queryActiveTab: () => Promise.resolve(undefined),
      sendTabCommand: () => Promise.resolve(undefined),
      injectContentScript: () => Promise.resolve(),
      setTabWarningBadge: () => Promise.resolve(),
      clearTabBadge: () => Promise.resolve(),
      probe3DRuntime: () => Promise.resolve(null),
    };
    const ctrlRes = await handleExtensionMessage(adapter, {
      type: 'CAPTURE_STORAGE_SAVE',
      requestId: 'qreq',
      payload: { record: sampleRec },
    });
    expect(ctrlRes).toMatchObject({ ok: false, error: { code: 'QUOTA_EXCEEDED' } });
  });
});
