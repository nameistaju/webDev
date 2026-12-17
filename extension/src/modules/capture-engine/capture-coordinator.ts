import type {
  CaptureArtifact,
  CaptureImageFormat,
  CaptureOptions,
  CaptureProgress,
  CaptureRegionRect,
} from '@wis/shared-types';
import {
  computeMaxUnscaledHeight,
  computeSafeCanvasDimensions,
  createThumbnailDataUrl,
  createThumbnailFromDataUrl,
  cropCanvasRegion,
  decodeDataUrlToCanvas,
  encodeCanvasToDataUrl,
  estimateDataUrlByteSize,
  measureDataUrlDimensions,
  SAFE_CAPTURE_MAX_WIDTH,
} from './image-codec.js';
import {
  computeVerticalSliceOffsets,
  detectPrimaryScrollTarget,
  findFixedAndStickyElements,
  readActualScrollPosition,
  restoreFixedElements,
  scrollTargetTo,
  setFixedElementsVisibility,
  waitForVisibleImagesAndFonts,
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
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const format: CaptureImageFormat = options.format === 'jpeg' ? 'jpeg' : 'png';
  const quality = options.quality;
  const oversizeHandling = options.oversizeHandling ?? 'strict';

  const scrollTarget = detectPrimaryScrollTarget(doc, win);
  const fixedHandles =
    options.mode === 'full-page' && options.fixedHeaderHandling === 'hide-after-first'
      ? findFixedAndStickyElements(doc, win)
      : [];

  const rootStyle = doc.documentElement.style;
  const prevScrollBehavior = rootStyle.scrollBehavior;
  const elStyle = scrollTarget.element?.style;
  const prevElScrollBehavior = elStyle?.scrollBehavior ?? '';
  const limitations: string[] = [];

  if (scrollTarget.kind === 'element' && scrollTarget.selector) {
    limitations.push(
      `Scrolled inner container (${scrollTarget.selector}) because window document did not scroll.`,
    );
  }

  let fixedTouched = false;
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

    const dpr = Math.max(0.5, win.devicePixelRatio || 1);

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

      let finalDataUrl = rawDataUrl;
      let finalMime: 'image/png' | 'image/jpeg' = rawDataUrl.startsWith('data:image/jpeg')
        ? 'image/jpeg'
        : 'image/png';
      let outWidth = Math.max(1, Math.round(win.innerWidth * dpr));
      let outHeight = Math.max(1, Math.round(win.innerHeight * dpr));
      let thumbnailDataUrl = rawDataUrl;

      if (options.mode === 'visible' && format === 'png' && finalMime === 'image/png') {
        const measured = await measureDataUrlDimensions(rawDataUrl);
        outWidth = measured.width;
        outHeight = measured.height;
        const backingScale = outWidth / Math.max(1, win.innerWidth);
        if (Math.abs(backingScale - dpr) > 0.15) {
          limitations.push(
            `Chrome captureVisibleTab produced ${outWidth}×${outHeight} px (${backingScale.toFixed(2)}x backing scale while window.devicePixelRatio=${dpr}x). Use High-Res Companion for true isolated HiDPI rendering.`,
          );
        }
        thumbnailDataUrl = await createThumbnailFromDataUrl(rawDataUrl);
      } else {
        let canvas = await decodeDataUrlToCanvas(rawDataUrl);
        try {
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
            // Map CSS pixels using exact captured-pixel-to-CSS-viewport ratio to prevent DPR double scaling.
            const scaleX = canvas.width / Math.max(1, win.innerWidth);
            const scaleY = canvas.height / Math.max(1, win.innerHeight);
            const cropped = cropCanvasRegion(
              canvas,
              rect.x * scaleX,
              rect.y * scaleY,
              rect.width * scaleX,
              rect.height * scaleY,
            );
            canvas.width = 0;
            canvas.height = 0;
            canvas = cropped;
          }

          outWidth = canvas.width;
          outHeight = canvas.height;
          const encoded = encodeCanvasToDataUrl(canvas, format, quality);
          finalDataUrl = encoded.dataUrl;
          finalMime = encoded.mimeType;
          thumbnailDataUrl = createThumbnailDataUrl(canvas);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      const id =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cap-${Date.now().toString(36)}`;

      const elapsedMs = Math.max(
        1,
        Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
        ),
      );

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
        mimeType: finalMime,
        backend: 'extension-tab',
        isComplete: true,
        exceededSafeLimits: false,
        intendedWidth: outWidth,
        intendedHeight: outHeight,
        captureDurationMs: elapsedMs,
        memoryEstimateBytes: outWidth * outHeight * 4,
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

    // Full-page streaming scroll and stitch mode
    rootStyle.scrollBehavior = 'instant';
    if (elStyle) {
      elStyle.scrollBehavior = 'instant';
    }
    const overlapPx =
      scrollTarget.scrollHeight > scrollTarget.clientHeight ? (options.tileOverlapPx ?? 48) : 0;
    const allOffsets = computeVerticalSliceOffsets(
      scrollTarget.scrollHeight,
      scrollTarget.clientHeight,
      overlapPx,
      36,
    );

    const maxCapturedCssBottom =
      (allOffsets[allOffsets.length - 1] ?? 0) + scrollTarget.clientHeight;
    let isComplete = maxCapturedCssBottom >= scrollTarget.scrollHeight - 2;
    if (!isComplete) {
      limitations.push(
        `Very tall page capped at ${allOffsets.length} slices (${maxCapturedCssBottom} of ${scrollTarget.scrollHeight} CSS px height) to protect browser memory.`,
      );
    }

    let stitchedCanvas: HTMLCanvasElement | null = null;
    let stitchCtx: CanvasRenderingContext2D | null = null;
    let scaleX = dpr;
    let scaleY = dpr;
    let cropSourceX = 0;
    let cropSourceY = 0;
    let targetRawWidth = Math.round(win.innerWidth * dpr);
    let targetRawHeight = Math.round(scrollTarget.scrollHeight * dpr);
    let stitchScale = 1;
    let canvasWidth = targetRawWidth;
    let canvasHeight = targetRawHeight;
    let downscaled = false;
    let exceededSafeLimits = false;
    let suggestedScale: number | undefined;
    let coveredDocBottomPx = 0;
    let capturedSliceCount = 0;
    let lazyTimedOutTotal = 0;
    let activeOffsets = allOffsets;

    try {
      for (let i = 0; i < activeOffsets.length; i += 1) {
        throwIfAborted(hooks.signal);
        const offsetY = activeOffsets[i] ?? 0;

        if (fixedHandles.length > 0) {
          fixedTouched = true;
          const isFirst = i === 0;
          const isLast = i === activeOffsets.length - 1;
          setFixedElementsVisibility(fixedHandles, {
            top: isFirst,
            bottom: activeOffsets.length === 1 || (isLast && isComplete),
            floating: activeOffsets.length === 1,
          });
        }

        scrollTargetTo(scrollTarget, scrollTarget.initialScrollLeft, offsetY);
        report({
          stage: 'capturing-slices',
          currentSlice: i + 1,
          totalSlices: activeOffsets.length,
          message: `Capturing slice ${i + 1} of ${activeOffsets.length}…`,
        });

        await waitTwoAnimationFrames(win);
        throwIfAborted(hooks.signal);
        const lazyWait = await waitForVisibleImagesAndFonts(doc, win, hooks.signal, 750);
        lazyTimedOutTotal += lazyWait.timedOutCount;
        await waitForPaintAndSettle(win, i === 0 ? 40 : 100);
        throwIfAborted(hooks.signal);

        const actualScroll = readActualScrollPosition(scrollTarget, win);
        const sliceUrl = await hooks.captureVisibleTab();
        throwIfAborted(hooks.signal);

        const sliceCanvas = await decodeDataUrlToCanvas(sliceUrl);
        try {
          capturedSliceCount += 1;
          if (!stitchedCanvas || !stitchCtx) {
            scaleX = sliceCanvas.width / Math.max(1, win.innerWidth);
            scaleY = sliceCanvas.height / Math.max(1, win.innerHeight);
            if (Math.abs(scaleX - dpr) > 0.15) {
              limitations.push(
                `Chrome captureVisibleTab produced ${sliceCanvas.width}×${sliceCanvas.height} px tiles (${scaleX.toFixed(2)}x backing scale while window.devicePixelRatio=${dpr}x).`,
              );
            }
            cropSourceX =
              scrollTarget.kind === 'element'
                ? Math.round(scrollTarget.targetRect.left * scaleX)
                : 0;
            cropSourceY =
              scrollTarget.kind === 'element'
                ? Math.round(scrollTarget.targetRect.top * scaleY)
                : 0;
            targetRawWidth =
              scrollTarget.kind === 'element'
                ? Math.round(scrollTarget.targetRect.width * scaleX)
                : sliceCanvas.width;
            targetRawHeight = Math.round(scrollTarget.scrollHeight * scaleY);

            const maxUnscaledHeight = computeMaxUnscaledHeight(
              Math.min(targetRawWidth, SAFE_CAPTURE_MAX_WIDTH),
            );
            const scaledProposal = computeSafeCanvasDimensions(targetRawWidth, targetRawHeight);

            if (scaledProposal.downscaled) {
              exceededSafeLimits = true;
              if (oversizeHandling === 'downscale') {
                stitchScale = scaledProposal.scale;
                canvasWidth = scaledProposal.width;
                canvasHeight = scaledProposal.height;
                downscaled = true;
                limitations.push(
                  `Full-page stitch scaled from ${targetRawWidth}×${targetRawHeight} to ${canvasWidth}×${canvasHeight} px to fit within single-canvas memory bounds.`,
                );
              } else {
                // Strict default: preserve 100% physical sharpness without silent width narrowing.
                stitchScale = 1;
                downscaled = false;
                suggestedScale = scaledProposal.scale;
                canvasWidth = Math.min(targetRawWidth, SAFE_CAPTURE_MAX_WIDTH);
                canvasHeight = Math.min(targetRawHeight, maxUnscaledHeight);
                if (targetRawHeight > canvasHeight || targetRawWidth > canvasWidth) {
                  isComplete = false;
                  const safeCssHeight = canvasHeight / Math.max(0.1, scaleY);
                  activeOffsets = activeOffsets.filter(
                    (off, idx) => idx === 0 || off < safeCssHeight,
                  );
                  limitations.push(
                    `Page (${targetRawWidth}×${targetRawHeight} px) exceeds single-canvas safe bounds; captured at full 1:1 native sharpness up to ${canvasWidth}×${canvasHeight} px without silent downscaling. Use Scaled Alternative (${scaledProposal.width}×${scaledProposal.height} px) for full height.`,
                  );
                }
              }
            } else {
              canvasWidth = targetRawWidth;
              canvasHeight = targetRawHeight;
            }

            stitchedCanvas = document.createElement('canvas');
            stitchedCanvas.width = canvasWidth;
            stitchedCanvas.height = canvasHeight;
            stitchCtx = stitchedCanvas.getContext('2d');
            if (!stitchCtx) {
              throw new Error('2D canvas context unavailable for stitching');
            }
            stitchCtx.imageSmoothingEnabled = downscaled;
            if (downscaled) {
              stitchCtx.imageSmoothingQuality = 'high';
            }
          }

          const sliceSrcW =
            scrollTarget.kind === 'element'
              ? Math.max(1, Math.min(sliceCanvas.width - cropSourceX, targetRawWidth))
              : sliceCanvas.width;
          const sliceSrcH =
            scrollTarget.kind === 'element'
              ? Math.max(
                  1,
                  Math.min(
                    sliceCanvas.height - cropSourceY,
                    Math.round(scrollTarget.clientHeight * scaleY),
                  ),
                )
              : sliceCanvas.height;

          const sliceDocTopPx = Math.max(0, Math.round(actualScroll.top * scaleY));
          const overlapPhysicalPx = i === 0 ? 0 : Math.max(0, coveredDocBottomPx - sliceDocTopPx);
          const unscaledMaxReach = Math.ceil(canvasHeight / Math.max(0.05, stitchScale));
          const remainingDestUnscaled = Math.max(
            0,
            unscaledMaxReach - (sliceDocTopPx + overlapPhysicalPx),
          );
          const drawSrcH = Math.max(
            0,
            Math.min(sliceSrcH - overlapPhysicalPx, remainingDestUnscaled),
          );

          if (drawSrcH > 0) {
            const destY = Math.round((sliceDocTopPx + overlapPhysicalPx) * stitchScale);
            const destW = Math.max(1, Math.min(canvasWidth, Math.round(sliceSrcW * stitchScale)));
            const destH = Math.max(
              1,
              Math.min(canvasHeight - destY, Math.round(drawSrcH * stitchScale)),
            );
            stitchCtx.drawImage(
              sliceCanvas,
              cropSourceX,
              cropSourceY + overlapPhysicalPx,
              Math.min(sliceSrcW, sliceCanvas.width - cropSourceX),
              drawSrcH,
              0,
              destY,
              destW,
              destH,
            );
            coveredDocBottomPx = Math.max(
              coveredDocBottomPx,
              sliceDocTopPx + overlapPhysicalPx + drawSrcH,
            );
          }
        } finally {
          sliceCanvas.width = 0;
          sliceCanvas.height = 0;
        }
      }

      if (!stitchedCanvas) {
        throw new Error('No screenshot slices captured');
      }

      if (lazyTimedOutTotal > 0) {
        limitations.push(
          `${lazyTimedOutTotal} lazy image(s) did not finish loading within the 750ms per-slice timeout.`,
        );
      }

      report({
        stage: 'stitching',
        currentSlice: capturedSliceCount,
        totalSlices: activeOffsets.length,
        message: 'Encoding final full-page screenshot…',
      });

      const encoded = encodeCanvasToDataUrl(stitchedCanvas, format, quality);
      const thumbnailDataUrl = createThumbnailDataUrl(stitchedCanvas);
      const finalWidth = stitchedCanvas.width;
      const finalHeight = stitchedCanvas.height;
      stitchedCanvas.width = 0;
      stitchedCanvas.height = 0;
      stitchedCanvas = null;

      const id =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `cap-${Date.now().toString(36)}`;

      const elapsedMs = Math.max(
        1,
        Math.round(
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt,
        ),
      );

      const artifact: CaptureArtifact = {
        id,
        label: options.label?.trim() || buildCaptureLabel('full-page', doc.title),
        mode: 'full-page',
        url: win.location.href,
        title: doc.title || win.location.hostname || 'Untitled page',
        width: finalWidth,
        height: finalHeight,
        viewportWidth: win.innerWidth,
        viewportHeight: win.innerHeight,
        devicePixelRatio: dpr,
        byteSize: estimateDataUrlByteSize(encoded.dataUrl),
        createdAt: new Date().toISOString(),
        sliceCount: capturedSliceCount,
        downscaled,
        fixedElementsHidden: fixedHandles.length,
        scrollContainerSelector: scrollTarget.selector,
        limitations,
        mimeType: encoded.mimeType,
        backend: 'extension-tab',
        isComplete,
        exceededSafeLimits,
        intendedWidth: targetRawWidth,
        intendedHeight: targetRawHeight,
        ...(suggestedScale !== undefined ? { suggestedScale } : {}),
        captureDurationMs: elapsedMs,
        memoryEstimateBytes: finalWidth * finalHeight * 4,
        dataUrl: encoded.dataUrl,
      };

      report({
        stage: 'complete',
        currentSlice: capturedSliceCount,
        totalSlices: capturedSliceCount,
        message: isComplete ? 'Full-page capture complete.' : 'Partial native capture complete.',
      });
      return { artifact, thumbnailDataUrl };
    } finally {
      if (stitchedCanvas) {
        stitchedCanvas.width = 0;
        stitchedCanvas.height = 0;
      }
    }
  } finally {
    if (fixedTouched) {
      restoreFixedElements(fixedHandles);
    }
    scrollTargetTo(scrollTarget, scrollTarget.initialScrollLeft, scrollTarget.initialScrollTop);
    if (prevScrollBehavior) {
      rootStyle.scrollBehavior = prevScrollBehavior;
    } else {
      rootStyle.removeProperty('scroll-behavior');
    }
    if (elStyle) {
      if (prevElScrollBehavior) {
        elStyle.scrollBehavior = prevElScrollBehavior;
      } else {
        elStyle.removeProperty('scroll-behavior');
      }
    }
    if (uiHidden && hooks.setStudioUiVisible) {
      hooks.setStudioUiVisible(true);
    }
  }
}
