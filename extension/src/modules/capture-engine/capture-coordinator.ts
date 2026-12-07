import type {
  CaptureArtifact,
  CaptureOptions,
  CaptureProgress,
  CaptureRegionRect,
} from '@wis/shared-types';
import {
  computeSafeCanvasDimensions,
  createThumbnailDataUrl,
  cropCanvasRegion,
  decodeDataUrlToCanvas,
  estimateDataUrlByteSize,
} from './image-codec.js';
import {
  computeVerticalSliceOffsets,
  detectPrimaryScrollTarget,
  findFixedAndStickyElements,
  hideFixedElements,
  restoreFixedElements,
  scrollTargetTo,
} from './scroll-stitcher.js';

export interface CaptureExecutionHooks {
  readonly captureVisibleTab: () => Promise<string>;
  readonly setStudioUiVisible?: (visible: boolean) => void;
  readonly onProgress?: (progress: CaptureProgress) => void;
  readonly signal?: AbortSignal;
}

async function waitTwoAnimationFrames(win: Window): Promise<void> {
  await new Promise<void>((resolve) => {
    win.requestAnimationFrame(() => {
      win.requestAnimationFrame(() => resolve());
    });
  });
}

async function waitForPaintAndSettle(win: Window, ms = 110): Promise<void> {
  await waitTwoAnimationFrames(win);
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Capture cancelled', 'AbortError');
  }
}

export function buildCaptureLabel(mode: CaptureOptions['mode'], title: string): string {
  const cleanTitle = title.trim().slice(0, 36) || 'Page';
  const modeLabel = mode === 'full-page' ? 'Full Page' : mode === 'region' ? 'Region' : 'Viewport';
  return `${cleanTitle} · ${modeLabel}`;
}

export async function executePageCapture(
  doc: Document,
  win: Window,
  options: CaptureOptions,
  hooks: CaptureExecutionHooks,
): Promise<{
  readonly artifact: CaptureArtifact;
  readonly thumbnailDataUrl: string;
}> {
  const scrollTarget = detectPrimaryScrollTarget(doc, win);
  const fixedHandles =
    options.mode === 'full-page' && options.fixedHeaderHandling === 'hide-after-first'
      ? findFixedAndStickyElements(doc, win)
      : [];

  const rootStyle = doc.documentElement.style;
  const prevScrollBehavior = rootStyle.scrollBehavior;
  const limitations: string[] = [];

  if (scrollTarget.kind === 'element' && scrollTarget.selector) {
    limitations.push(
      `Scrolled inner container (${scrollTarget.selector}) because window document did not scroll.`,
    );
  }

  let fixedCurrentlyHidden = false;
  let uiHidden = false;

  const report = (progress: CaptureProgress) => {
    hooks.onProgress?.(progress);
  };

  try {
    throwIfAborted(hooks.signal);
    report({
      stage: 'preparing',
      currentSlice: 0,
      totalSlices: 1,
      message: 'Preparing page surface…',
    });

    if (options.hideStudioUi && hooks.setStudioUiVisible) {
      hooks.setStudioUiVisible(false);
      uiHidden = true;
      await waitTwoAnimationFrames(win);
    }

    const dpr = Math.max(1, win.devicePixelRatio || 1);

    if (options.mode === 'visible' || options.mode === 'region') {
      throwIfAborted(hooks.signal);
      report({
        stage: 'capturing-slices',
        currentSlice: 1,
        totalSlices: 1,
        message: 'Capturing visible browser viewport…',
      });
      const rawDataUrl = await hooks.captureVisibleTab();
      throwIfAborted(hooks.signal);

      let canvas = await decodeDataUrlToCanvas(rawDataUrl);
      let outWidth = canvas.width;
      let outHeight = canvas.height;

      if (options.mode === 'region') {
        const rect: CaptureRegionRect | undefined = options.region;
        if (!rect || rect.width < 4 || rect.height < 4) {
          throw new Error('Selected capture region is too small');
        }
        report({
          stage: 'cropping',
          currentSlice: 1,
          totalSlices: 1,
          message: 'Cropping selected region…',
        });
        const scaleX = canvas.width / Math.max(1, win.innerWidth);
        const scaleY = canvas.height / Math.max(1, win.innerHeight);
        canvas = cropCanvasRegion(
          canvas,
          rect.x * scaleX,
          rect.y * scaleY,
          rect.width * scaleX,
          rect.height * scaleY,
        );
        outWidth = canvas.width;
        outHeight = canvas.height;
      }

      const finalDataUrl = canvas.toDataURL('image/png');
      const thumbnailDataUrl = createThumbnailDataUrl(canvas);
      const id =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cap-${Date.now().toString(36)}`;

      const artifact: CaptureArtifact = {
        id,
        label: options.label?.trim() || buildCaptureLabel(options.mode, doc.title),
        mode: options.mode,
        url: win.location.href,
        title: doc.title || win.location.hostname || 'Untitled page',
        width: outWidth,
        height: outHeight,
        viewportWidth: win.innerWidth,
        viewportHeight: win.innerHeight,
        devicePixelRatio: dpr,
        byteSize: estimateDataUrlByteSize(finalDataUrl),
        createdAt: new Date().toISOString(),
        sliceCount: 1,
        downscaled: false,
        fixedElementsHidden: 0,
        scrollContainerSelector: null,
        limitations,
        mimeType: 'image/png',
        dataUrl: finalDataUrl,
      };
      report({
        stage: 'complete',
        currentSlice: 1,
        totalSlices: 1,
        message: 'Capture complete.',
      });
      return { artifact, thumbnailDataUrl };
    }

    // Full-page scroll and stitch mode
    rootStyle.scrollBehavior = 'instant';
    const offsets = computeVerticalSliceOffsets(
      scrollTarget.scrollHeight,
      scrollTarget.clientHeight,
    );
    if (scrollTarget.scrollHeight > scrollTarget.clientHeight * 24) {
      limitations.push(
        `Very tall page capped at ${offsets.length} viewport slices (${scrollTarget.clientHeight * 24} CSS px height) to protect browser canvas memory.`,
      );
    }

    const slices: { readonly offsetY: number; readonly canvas: HTMLCanvasElement }[] = [];
    for (let i = 0; i < offsets.length; i += 1) {
      throwIfAborted(hooks.signal);
      const offsetY = offsets[i] ?? 0;

      if (i === 1 && fixedHandles.length > 0 && !fixedCurrentlyHidden) {
        hideFixedElements(fixedHandles);
        fixedCurrentlyHidden = true;
      }

      scrollTargetTo(scrollTarget, scrollTarget.initialScrollLeft, offsetY);
      report({
        stage: 'capturing-slices',
        currentSlice: i + 1,
        totalSlices: offsets.length,
        message: `Capturing slice ${i + 1} of ${offsets.length}…`,
      });
      await waitForPaintAndSettle(win, i === 0 ? 50 : 120);
      throwIfAborted(hooks.signal);

      const sliceUrl = await hooks.captureVisibleTab();
      throwIfAborted(hooks.signal);
      const sliceCanvas = await decodeDataUrlToCanvas(sliceUrl);
      slices.push({ offsetY, canvas: sliceCanvas });
    }

    report({
      stage: 'stitching',
      currentSlice: offsets.length,
      totalSlices: offsets.length,
      message: `Stitching ${slices.length} slice(s)…`,
    });

    const firstCanvas = slices[0]?.canvas;
    if (!firstCanvas) {
      throw new Error('No screenshot slices captured');
    }

    const scaleX = firstCanvas.width / Math.max(1, win.innerWidth);
    const scaleY = firstCanvas.height / Math.max(1, win.innerHeight);

    const cropSourceX =
      scrollTarget.kind === 'element' ? Math.round(scrollTarget.targetRect.left * scaleX) : 0;
    const cropSourceY =
      scrollTarget.kind === 'element' ? Math.round(scrollTarget.targetRect.top * scaleY) : 0;
    const targetRawWidth =
      scrollTarget.kind === 'element'
        ? Math.round(scrollTarget.targetRect.width * scaleX)
        : firstCanvas.width;
    const targetRawHeight = Math.round(scrollTarget.scrollHeight * scaleY);

    const safeDims = computeSafeCanvasDimensions(targetRawWidth, targetRawHeight);
    if (safeDims.downscaled) {
      limitations.push(
        `Full-page stitch downscaled from ${targetRawWidth}×${targetRawHeight} to ${safeDims.width}×${safeDims.height} px within browser canvas limits.`,
      );
    }

    const stitchedCanvas = document.createElement('canvas');
    stitchedCanvas.width = safeDims.width;
    stitchedCanvas.height = safeDims.height;
    const ctx = stitchedCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('2D canvas context unavailable for stitching');
    }

    for (const slice of slices) {
      const sliceSrcW =
        scrollTarget.kind === 'element'
          ? Math.min(slice.canvas.width - cropSourceX, targetRawWidth)
          : slice.canvas.width;
      const sliceSrcH =
        scrollTarget.kind === 'element'
          ? Math.min(
              slice.canvas.height - cropSourceY,
              Math.round(scrollTarget.clientHeight * scaleY),
            )
          : slice.canvas.height;
      const destY = Math.round(slice.offsetY * scaleY * safeDims.scale);
      const destW = Math.round(sliceSrcW * safeDims.scale);
      const destH = Math.round(sliceSrcH * safeDims.scale);

      ctx.drawImage(
        slice.canvas,
        cropSourceX,
        cropSourceY,
        sliceSrcW,
        sliceSrcH,
        0,
        destY,
        destW,
        destH,
      );
      // Help GC release intermediate slice surfaces promptly
      slice.canvas.width = 0;
      slice.canvas.height = 0;
    }

    const finalDataUrl = stitchedCanvas.toDataURL('image/png');
    const thumbnailDataUrl = createThumbnailDataUrl(stitchedCanvas);
    stitchedCanvas.width = 0;
    stitchedCanvas.height = 0;

    const id =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cap-${Date.now().toString(36)}`;

    const artifact: CaptureArtifact = {
      id,
      label: options.label?.trim() || buildCaptureLabel('full-page', doc.title),
      mode: 'full-page',
      url: win.location.href,
      title: doc.title || win.location.hostname || 'Untitled page',
      width: safeDims.width,
      height: safeDims.height,
      viewportWidth: win.innerWidth,
      viewportHeight: win.innerHeight,
      devicePixelRatio: dpr,
      byteSize: estimateDataUrlByteSize(finalDataUrl),
      createdAt: new Date().toISOString(),
      sliceCount: slices.length,
      downscaled: safeDims.downscaled,
      fixedElementsHidden: fixedHandles.length,
      scrollContainerSelector: scrollTarget.selector,
      limitations,
      mimeType: 'image/png',
      dataUrl: finalDataUrl,
    };

    report({
      stage: 'complete',
      currentSlice: slices.length,
      totalSlices: slices.length,
      message: 'Full-page capture complete.',
    });
    return { artifact, thumbnailDataUrl };
  } finally {
    if (fixedCurrentlyHidden) {
      restoreFixedElements(fixedHandles);
    }
    scrollTargetTo(scrollTarget, scrollTarget.initialScrollLeft, scrollTarget.initialScrollTop);
    if (prevScrollBehavior) {
      rootStyle.scrollBehavior = prevScrollBehavior;
    } else {
      rootStyle.removeProperty('scroll-behavior');
    }
    if (uiHidden && hooks.setStudioUiVisible) {
      hooks.setStudioUiVisible(true);
    }
  }
}
