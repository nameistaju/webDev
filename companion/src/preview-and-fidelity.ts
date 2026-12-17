import type {
  ClonedAssetItem,
  ExtractedPageIR,
  ViewportFidelityComparison,
  VisualFidelityReport,
} from '@wis/shared-types';
import { chromium, type Browser, type Page } from 'playwright';

async function comparePngDataUrlsViaCanvas(
  page: Page,
  origUrl: string,
  reconUrl: string,
): Promise<{
  readonly origW: number;
  readonly origH: number;
  readonly reconW: number;
  readonly reconH: number;
  readonly changedPixels: number;
  readonly diffPct: number;
  readonly diffDataUrl: string;
}> {
  return page.evaluate(
    async ({ aUrl, bUrl }) => {
      const loadImg = (url: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('Failed to load screenshot PNG'));
          img.src = url;
        });

      const [imgA, imgB] = await Promise.all([loadImg(aUrl), loadImg(bUrl)]);
      const w = Math.max(1, Math.min(imgA.width, imgB.width));
      const h = Math.max(1, Math.min(imgA.height, imgB.height));

      const canvasA = document.createElement('canvas');
      canvasA.width = w;
      canvasA.height = h;
      const ctxA = canvasA.getContext('2d')!;
      ctxA.drawImage(imgA, 0, 0, w, h, 0, 0, w, h);

      const canvasB = document.createElement('canvas');
      canvasB.width = w;
      canvasB.height = h;
      const ctxB = canvasB.getContext('2d')!;
      ctxB.drawImage(imgB, 0, 0, w, h, 0, 0, w, h);

      const dataA = ctxA.getImageData(0, 0, w, h).data;
      const dataB = ctxB.getImageData(0, 0, w, h).data;
      const diffCanvas = document.createElement('canvas');
      diffCanvas.width = w;
      diffCanvas.height = h;
      const diffCtx = diffCanvas.getContext('2d')!;
      const outImg = diffCtx.createImageData(w, h);

      let changed = 0;
      const total = w * h;
      for (let i = 0; i < total; i += 1) {
        const off = i * 4;
        const delta = Math.max(
          Math.abs((dataA[off] ?? 0) - (dataB[off] ?? 0)),
          Math.abs((dataA[off + 1] ?? 0) - (dataB[off + 1] ?? 0)),
          Math.abs((dataA[off + 2] ?? 0) - (dataB[off + 2] ?? 0)),
        );
        if (delta > 28) {
          changed += 1;
          outImg.data[off] = 244;
          outImg.data[off + 1] = 63;
          outImg.data[off + 2] = 94;
          outImg.data[off + 3] = 255;
        } else {
          outImg.data[off] = Math.round((dataA[off] ?? 0) * 0.25);
          outImg.data[off + 1] = Math.round((dataA[off + 1] ?? 0) * 0.25);
          outImg.data[off + 2] = Math.round((dataA[off + 2] ?? 0) * 0.25);
          outImg.data[off + 3] = 255;
        }
      }

      diffCtx.putImageData(outImg, 0, 0);
      return {
        origW: imgA.width,
        origH: imgA.height,
        reconW: imgB.width,
        reconH: imgB.height,
        changedPixels: changed,
        diffPct: Number(((changed / total) * 100).toFixed(2)),
        diffDataUrl: diffCanvas.toDataURL('image/png'),
      };
    },
    { aUrl: origUrl, bUrl: reconUrl },
  );
}

export async function runVisualFidelityCheck(options: {
  readonly primaryOriginalPage: ExtractedPageIR | undefined;
  readonly standalonePreviewHtml: string;
  readonly rebuildWithBoost: (spacingBoost: number) => string;
  readonly assets: readonly ClonedAssetItem[];
  readonly unsupportedBehaviors: readonly string[];
  readonly signal?: AbortSignal;
}): Promise<{
  readonly report: VisualFidelityReport;
  readonly finalPreviewHtml: string;
  readonly correctionPassApplied: boolean;
}> {
  const missingAssets = options.assets
    .filter((a) => a.status === 'blocked' || a.status === 'failed')
    .map((a) => `${a.sourceUrl} (${a.reason ?? a.status})`);

  const origDesktop = options.primaryOriginalPage?.desktopScreenshotDataUrl;
  const origMobile = options.primaryOriginalPage?.mobileScreenshotDataUrl;

  if (!origDesktop || options.signal?.aborted) {
    return {
      finalPreviewHtml: options.standalonePreviewHtml,
      correctionPassApplied: false,
      report: {
        majorMismatches: [],
        missingAssets,
        missingSections: [],
        responsiveDifferences: [],
        unsupportedBehaviors: options.unsupportedBehaviors,
        honestyNote:
          'Visual reconstruction is a structural and stylistic approximation; pixel matching is omitted when baseline screenshots were not captured.',
      },
    };
  }

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    // Strict SSRF & egress isolation: fidelity renderer operates solely on local data/blob/about resources.
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
        await route.continue();
        return;
      }
      await route.abort('blockedbyclient');
    });

    const evaluateHtml = async (html: string, correctionApplied: boolean) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      const reconDesktopBuf = await page.screenshot({ type: 'png' });
      const reconDesktop = `data:image/png;base64,${reconDesktopBuf.toString('base64')}`;
      const deskCmp = await comparePngDataUrlsViaCanvas(page, origDesktop, reconDesktop);

      const desktop: ViewportFidelityComparison = {
        viewportName: 'Desktop',
        width: 1280,
        height: 800,
        originalWidth: deskCmp.origW,
        originalHeight: deskCmp.origH,
        reconstructedWidth: deskCmp.reconW,
        reconstructedHeight: deskCmp.reconH,
        pixelDiffPercentage: deskCmp.diffPct,
        changedPixels: deskCmp.changedPixels,
        correctionPassApplied: correctionApplied,
        originalScreenshotDataUrl: origDesktop,
        reconstructedScreenshotDataUrl: reconDesktop,
        diffScreenshotDataUrl: deskCmp.diffDataUrl,
      };

      let mobile: ViewportFidelityComparison | undefined;
      if (origMobile) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(80);
        const reconMobileBuf = await page.screenshot({ type: 'png' });
        const reconMobile = `data:image/png;base64,${reconMobileBuf.toString('base64')}`;
        const mobCmp = await comparePngDataUrlsViaCanvas(page, origMobile, reconMobile);
        mobile = {
          viewportName: 'Mobile',
          width: 390,
          height: 844,
          originalWidth: mobCmp.origW,
          originalHeight: mobCmp.origH,
          reconstructedWidth: mobCmp.reconW,
          reconstructedHeight: mobCmp.reconH,
          pixelDiffPercentage: mobCmp.diffPct,
          changedPixels: mobCmp.changedPixels,
          correctionPassApplied: correctionApplied,
          originalScreenshotDataUrl: origMobile,
          reconstructedScreenshotDataUrl: reconMobile,
          diffScreenshotDataUrl: mobCmp.diffDataUrl,
        };
      }

      return { desktop, mobile };
    };

    let finalHtml = options.standalonePreviewHtml;
    let firstPass = await evaluateHtml(finalHtml, false);
    let correctionPassApplied = false;

    // Single bounded CSS alignment pass when initial pixel diff > 35%
    if (
      firstPass.desktop.pixelDiffPercentage !== null &&
      firstPass.desktop.pixelDiffPercentage > 35 &&
      !options.signal?.aborted
    ) {
      const candidateHtml = options.rebuildWithBoost(1.1);
      const secondPass = await evaluateHtml(candidateHtml, true);
      if (
        secondPass.desktop.pixelDiffPercentage !== null &&
        secondPass.desktop.pixelDiffPercentage <= firstPass.desktop.pixelDiffPercentage
      ) {
        finalHtml = candidateHtml;
        firstPass = secondPass;
        correctionPassApplied = true;
      }
    }

    const majorMismatches: string[] = [];
    if (
      firstPass.desktop.pixelDiffPercentage !== null &&
      firstPass.desktop.pixelDiffPercentage > 25
    ) {
      majorMismatches.push(
        `Desktop screenshot pixel delta is ${firstPass.desktop.pixelDiffPercentage}% (typography fallback fonts, custom scripts, or uncollected remote assets can shift layout rendering).`,
      );
    }

    const responsiveDifferences: string[] = [];
    if (
      firstPass.mobile?.pixelDiffPercentage !== null &&
      firstPass.mobile?.pixelDiffPercentage !== undefined &&
      firstPass.mobile.pixelDiffPercentage > 25
    ) {
      responsiveDifferences.push(
        `Mobile (390×844) pixel delta measured ${firstPass.mobile.pixelDiffPercentage}%.`,
      );
    }

    return {
      finalPreviewHtml: finalHtml,
      correctionPassApplied,
      report: {
        desktop: firstPass.desktop,
        ...(firstPass.mobile ? { mobile: firstPass.mobile } : {}),
        majorMismatches,
        missingAssets,
        missingSections: [],
        responsiveDifferences,
        unsupportedBehaviors: options.unsupportedBehaviors,
        honestyNote:
          'Pixel difference percentage measures visual surface divergence at a fixed viewport, not semantic completeness or runtime functional parity.',
      },
    };
  } catch {
    return {
      finalPreviewHtml: options.standalonePreviewHtml,
      correctionPassApplied: false,
      report: {
        majorMismatches: ['Visual comparison capture failed during preview verification pass.'],
        missingAssets,
        missingSections: [],
        responsiveDifferences: [],
        unsupportedBehaviors: options.unsupportedBehaviors,
        honestyNote:
          'Visual reconstruction fidelity could not be measured numerically; inspect generated preview and clone-report.json.',
      },
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => undefined);
    }
  }
}
