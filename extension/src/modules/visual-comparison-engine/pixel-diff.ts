import type {
  DimensionNormalizationStrategy,
  VisualComparisonResult,
  VisualDiffBoundingBox,
  VisualDiffImageRef,
  VisualDiffMetrics,
} from '@wis/shared-types';
import {
  decodeDataUrlToCanvas,
  estimateDataUrlByteSize,
  measureDataUrlDimensions,
  SAFE_CAPTURE_MAX_PIXELS,
} from '../capture-engine/image-codec.js';

export interface NormalizedCanvasDimensions {
  readonly width: number;
  readonly height: number;
  readonly matched: boolean;
}

export function computeNormalizedDimensions(
  baselineWidth: number,
  baselineHeight: number,
  candidateWidth: number,
  candidateHeight: number,
  strategy: DimensionNormalizationStrategy,
): NormalizedCanvasDimensions {
  const matched = baselineWidth === candidateWidth && baselineHeight === candidateHeight;
  if (matched) {
    return { width: baselineWidth, height: baselineHeight, matched: true };
  }
  if (strategy === 'pad-max') {
    return {
      width: Math.max(1, baselineWidth, candidateWidth),
      height: Math.max(1, baselineHeight, candidateHeight),
      matched: false,
    };
  }
  return {
    width: Math.max(1, Math.min(baselineWidth, candidateWidth)),
    height: Math.max(1, Math.min(baselineHeight, candidateHeight)),
    matched: false,
  };
}

export function computePixelDiffBuffers(
  baselineRgba: Uint8ClampedArray,
  candidateRgba: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 24,
): {
  readonly totalPixels: number;
  readonly changedPixels: number;
  readonly changedPercentage: number;
  readonly meanColorDelta: number;
  readonly maxColorDelta: number;
  readonly diffRegions: readonly VisualDiffBoundingBox[];
  readonly diffRgba: Uint8ClampedArray;
} {
  const pixelCount = Math.max(0, width * height);
  const diffRgba = new Uint8ClampedArray(pixelCount * 4);
  if (pixelCount === 0) {
    return {
      totalPixels: 0,
      changedPixels: 0,
      changedPercentage: 0,
      meanColorDelta: 0,
      maxColorDelta: 0,
      diffRegions: [],
      diffRgba,
    };
  }

  // Group changed pixels into coarse 32x32 grid cells for fast bounding-box overlays
  const cellSize = 32;
  const cols = Math.max(1, Math.ceil(width / cellSize));
  const rows = Math.max(1, Math.ceil(height / cellSize));
  const cellCounts = new Uint32Array(cols * rows);

  let changedPixels = 0;
  let totalDelta = 0;
  let maxDelta = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const offset = i * 4;
    const dr = Math.abs((baselineRgba[offset] ?? 0) - (candidateRgba[offset] ?? 0));
    const dg = Math.abs((baselineRgba[offset + 1] ?? 0) - (candidateRgba[offset + 1] ?? 0));
    const db = Math.abs((baselineRgba[offset + 2] ?? 0) - (candidateRgba[offset + 2] ?? 0));
    const da = Math.abs((baselineRgba[offset + 3] ?? 0) - (candidateRgba[offset + 3] ?? 0));
    const pixelDelta = Math.max(dr, dg, db, da);

    totalDelta += pixelDelta;
    if (pixelDelta > maxDelta) {
      maxDelta = pixelDelta;
    }

    if (pixelDelta > threshold) {
      changedPixels += 1;
      // High-visibility magenta-violet highlight proportional to intensity
      diffRgba[offset] = 244;
      diffRgba[offset + 1] = Math.min(180, Math.round(pixelDelta * 0.45));
      diffRgba[offset + 2] = 255;
      diffRgba[offset + 3] = 255;

      const x = i % width;
      const y = Math.floor(i / width);
      const cellIdx = Math.floor(y / cellSize) * cols + Math.floor(x / cellSize);
      if (cellIdx < cellCounts.length) {
        cellCounts[cellIdx] = (cellCounts[cellIdx] ?? 0) + 1;
      }
    } else {
      // Dimmed baseline context for visual spatial orientation
      diffRgba[offset] = Math.round((baselineRgba[offset] ?? 0) * 0.25);
      diffRgba[offset + 1] = Math.round((baselineRgba[offset + 1] ?? 0) * 0.25);
      diffRgba[offset + 2] = Math.round((baselineRgba[offset + 2] ?? 0) * 0.28);
      diffRgba[offset + 3] = 255;
    }
  }

  const diffRegions: VisualDiffBoundingBox[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const count = cellCounts[r * cols + c] ?? 0;
      if (count > 0) {
        const x = c * cellSize;
        const y = r * cellSize;
        diffRegions.push({
          x,
          y,
          width: Math.min(cellSize, width - x),
          height: Math.min(cellSize, height - y),
          changedPixels: count,
        });
      }
    }
  }

  // Sort most active regions first and cap list size
  diffRegions.sort((a, b) => b.changedPixels - a.changedPixels);

  return {
    totalPixels: pixelCount,
    changedPixels,
    changedPercentage: Number(((changedPixels / pixelCount) * 100).toFixed(2)),
    meanColorDelta: Number((totalDelta / pixelCount).toFixed(2)),
    maxColorDelta: maxDelta,
    diffRegions: diffRegions.slice(0, 24),
    diffRgba,
  };
}

function drawNormalizedCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetWidth: number,
  targetHeight: number,
  strategy: DimensionNormalizationStrategy,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable for normalization');

  if (strategy === 'pad-max') {
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(sourceCanvas, 0, 0);
    return canvas;
  }

  const copyW = Math.min(sourceCanvas.width, targetWidth);
  const copyH = Math.min(sourceCanvas.height, targetHeight);
  ctx.drawImage(sourceCanvas, 0, 0, copyW, copyH, 0, 0, copyW, copyH);
  return canvas;
}

export async function compareVisualImages(
  baseline: VisualDiffImageRef,
  candidate: VisualDiffImageRef,
  options?: {
    readonly threshold?: number;
    readonly strategy?: DimensionNormalizationStrategy;
    readonly label?: string;
  },
): Promise<VisualComparisonResult> {
  const threshold = options?.threshold ?? 24;
  const strategy: DimensionNormalizationStrategy = options?.strategy ?? 'crop-common';

  const [baseCanvasRaw, candCanvasRaw] = await Promise.all([
    decodeDataUrlToCanvas(baseline.dataUrl),
    decodeDataUrlToCanvas(candidate.dataUrl),
  ]);

  const dims = computeNormalizedDimensions(
    baseCanvasRaw.width,
    baseCanvasRaw.height,
    candCanvasRaw.width,
    candCanvasRaw.height,
    strategy,
  );

  if (dims.width * dims.height > SAFE_CAPTURE_MAX_PIXELS) {
    baseCanvasRaw.width = 0;
    baseCanvasRaw.height = 0;
    candCanvasRaw.width = 0;
    candCanvasRaw.height = 0;
    throw new Error(
      `Comparison dimensions (${dims.width}×${dims.height} px) exceed safe browser pixel budget (${SAFE_CAPTURE_MAX_PIXELS.toLocaleString()} px). Capture a viewport or smaller region instead.`,
    );
  }

  let normBase: HTMLCanvasElement | null = null;
  let normCand: HTMLCanvasElement | null = null;
  let diffCanvas: HTMLCanvasElement | null = null;
  let metrics: VisualDiffMetrics;
  let diffDataUrl: string;

  try {
    normBase = drawNormalizedCanvas(baseCanvasRaw, dims.width, dims.height, strategy);
    normCand = drawNormalizedCanvas(candCanvasRaw, dims.width, dims.height, strategy);
    const baseCtx = normBase.getContext('2d');
    const candCtx = normCand.getContext('2d');
    if (!baseCtx || !candCtx) {
      throw new Error('2D canvas context unavailable for pixel diff');
    }

    const baseData = baseCtx.getImageData(0, 0, dims.width, dims.height);
    const candData = candCtx.getImageData(0, 0, dims.width, dims.height);
    const computed = computePixelDiffBuffers(
      baseData.data,
      candData.data,
      dims.width,
      dims.height,
      threshold,
    );

    diffCanvas = document.createElement('canvas');
    diffCanvas.width = dims.width;
    diffCanvas.height = dims.height;
    const diffCtx = diffCanvas.getContext('2d');
    if (!diffCtx) {
      throw new Error('2D canvas context unavailable for diff map output');
    }
    const diffImageData = diffCtx.createImageData(dims.width, dims.height);
    diffImageData.data.set(computed.diffRgba);
    diffCtx.putImageData(diffImageData, 0, 0);
    diffDataUrl = diffCanvas.toDataURL('image/png');

    metrics = {
      comparedWidth: dims.width,
      comparedHeight: dims.height,
      baselineWidth: baseline.width,
      baselineHeight: baseline.height,
      candidateWidth: candidate.width,
      candidateHeight: candidate.height,
      dimensionsMatched: dims.matched,
      normalizationStrategy: strategy,
      threshold,
      totalPixels: computed.totalPixels,
      changedPixels: computed.changedPixels,
      changedPercentage: computed.changedPercentage,
      meanColorDelta: computed.meanColorDelta,
      maxColorDelta: computed.maxColorDelta,
      diffRegions: computed.diffRegions,
    };
  } finally {
    baseCanvasRaw.width = 0;
    baseCanvasRaw.height = 0;
    candCanvasRaw.width = 0;
    candCanvasRaw.height = 0;
    if (normBase) {
      normBase.width = 0;
      normBase.height = 0;
    }
    if (normCand) {
      normCand.width = 0;
      normCand.height = 0;
    }
    if (diffCanvas) {
      diffCanvas.width = 0;
      diffCanvas.height = 0;
    }
  }

  const id =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `diff-${Date.now().toString(36)}`;

  return {
    id,
    label: options?.label?.trim() || `${baseline.label} vs ${candidate.label}`,
    baseline,
    candidate,
    metrics,
    diffDataUrl,
    createdAt: new Date().toISOString(),
  };
}

export async function readLocalImageFileAsRef(file: File): Promise<VisualDiffImageRef> {
  const mime = file.type.toLowerCase();
  if (mime !== 'image/png' && mime !== 'image/jpeg' && !/\.(png|jpe?g)$/i.test(file.name)) {
    throw new Error('Only PNG and JPEG images are supported for local visual comparison.');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Uploaded image exceeds 20 MB local comparison limit.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file as data URL'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read local image file'));
    reader.readAsDataURL(file);
  });

  const { width, height } = await measureDataUrlDimensions(dataUrl);

  return {
    id:
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `upload-${Date.now().toString(36)}`,
    label: file.name,
    source: 'uploaded-file',
    width,
    height,
    byteSize: file.size || estimateDataUrlByteSize(dataUrl),
    createdAt: new Date().toISOString(),
    dataUrl,
  };
}
