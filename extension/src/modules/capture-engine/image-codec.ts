import type { CaptureImageFormat, CaptureMetadata, StoredCaptureRecord } from '@wis/shared-types';
import { zipSync, strToU8 } from 'fflate';
import { downloadBlob } from '../shared/download.js';

export const SAFE_CAPTURE_MAX_WIDTH = 4096;
export const SAFE_CAPTURE_MAX_HEIGHT = 16384;
export const SAFE_CAPTURE_MAX_PIXELS = 42_000_000;

export function clampJpegQuality(quality?: number): number {
  if (typeof quality !== 'number' || !Number.isFinite(quality)) return 0.92;
  return Math.min(1, Math.max(0.1, Number(quality.toFixed(2))));
}

export function fileExtensionForMime(mimeType?: string): 'png' | 'jpg' {
  return mimeType === 'image/jpeg' || mimeType === 'jpeg' ? 'jpg' : 'png';
}

export function buildCaptureFilename(label: string, mimeType?: string): string {
  return `${sanitizeCaptureFilename(label)}.${fileExtensionForMime(mimeType)}`;
}

export function computeMaxUnscaledHeight(
  targetWidth: number,
  maxHeight = SAFE_CAPTURE_MAX_HEIGHT,
  maxPixels = SAFE_CAPTURE_MAX_PIXELS,
): number {
  const safeW = Math.max(1, Math.floor(targetWidth));
  return Math.max(1, Math.min(maxHeight, Math.floor(maxPixels / safeW)));
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid image data URL');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mimeType = mimeMatch?.[1] ?? 'image/png';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function estimateDataUrlByteSize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

export function parseImageDimensionsFromBytes(
  bytes: Uint8Array,
  mimeType: string,
): { readonly width: number; readonly height: number } | null {
  if (mimeType.includes('png')) {
    if (
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const width = view.getUint32(16, false);
      const height = view.getUint32(20, false);
      if (width > 0 && height > 0) return { width, height };
    }
    return null;
  }

  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) {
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
      const segLen = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
      if (segLen < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 8 < bytes.length) {
        const height = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0);
        const width = ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0);
        if (width > 0 && height > 0) return { width, height };
      }
      offset += 2 + segLen;
    }
  }
  return null;
}

export async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const blob = dataUrlToBlob(dataUrl);
  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}

export async function measureDataUrlDimensions(
  dataUrl: string,
): Promise<{ readonly width: number; readonly height: number }> {
  const header = dataUrl.slice(0, Math.max(0, dataUrl.indexOf(',')));
  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const mimeType = mimeMatch?.[1] ?? 'image/png';
  const blob = dataUrlToBlob(dataUrl);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parsed = parseImageDimensionsFromBytes(bytes, mimeType);
  if (parsed) return parsed;

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      return { width: bitmap.width, height: bitmap.height };
    } finally {
      bitmap.close?.();
    }
  }

  const canvas = await decodeDataUrlToCanvas(dataUrl);
  const dims = { width: canvas.width, height: canvas.height };
  canvas.width = 0;
  canvas.height = 0;
  return dims;
}

export async function createThumbnailFromDataUrl(dataUrl: string, maxWidth = 360): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width <= 0 || bitmap.height <= 0) return dataUrl;
      const scale = Math.min(1, maxWidth / bitmap.width);
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
      const targetHeight = Math.max(1, Math.min(480, Math.round(bitmap.height * scale)));
      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = targetWidth;
      thumbCanvas.height = targetHeight;
      const ctx = thumbCanvas.getContext('2d');
      if (!ctx) return dataUrl;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const sourceCropHeight = Math.min(bitmap.height, Math.round(targetHeight / scale));
      ctx.drawImage(bitmap, 0, 0, bitmap.width, sourceCropHeight, 0, 0, targetWidth, targetHeight);
      const thumb = thumbCanvas.toDataURL('image/png');
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
      return thumb;
    } finally {
      bitmap.close?.();
    }
  }
  const canvas = await decodeDataUrlToCanvas(dataUrl);
  try {
    return createThumbnailDataUrl(canvas, maxWidth);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function encodeCanvasToDataUrl(
  canvas: HTMLCanvasElement,
  format: CaptureImageFormat,
  quality?: number,
): { readonly dataUrl: string; readonly mimeType: 'image/png' | 'image/jpeg' } {
  if (format === 'jpeg') {
    const q = clampJpegQuality(quality);
    const scratch = document.createElement('canvas');
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    const sCtx = scratch.getContext('2d');
    if (sCtx) {
      // Composite transparent regions onto white before encoding JPEG (avoids black alpha artifacts).
      sCtx.fillStyle = '#ffffff';
      sCtx.fillRect(0, 0, scratch.width, scratch.height);
      sCtx.imageSmoothingEnabled = false;
      sCtx.drawImage(canvas, 0, 0);
      const jpegUrl = scratch.toDataURL('image/jpeg', q);
      scratch.width = 0;
      scratch.height = 0;
      return {
        dataUrl: jpegUrl,
        mimeType: jpegUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png',
      };
    }
  }
  const pngUrl = canvas.toDataURL('image/png');
  return {
    dataUrl: pngUrl,
    mimeType: 'image/png',
  };
}

export async function decodeDataUrlToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  const blob = dataUrlToBlob(dataUrl);
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D canvas context unavailable');
      ctx.drawImage(bitmap, 0, 0);
      return canvas;
    } finally {
      if (typeof bitmap.close === 'function') {
        bitmap.close();
      }
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('2D canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0);
      resolve(canvas);
    };
    img.onerror = () => reject(new Error('Unable to decode captured image data URL'));
    img.src = dataUrl;
  });
}

export function createThumbnailDataUrl(sourceCanvas: HTMLCanvasElement, maxWidth = 360): string {
  if (sourceCanvas.width <= 0 || sourceCanvas.height <= 0) {
    return sourceCanvas.toDataURL('image/png');
  }
  const scale = Math.min(1, maxWidth / sourceCanvas.width);
  const targetWidth = Math.max(1, Math.round(sourceCanvas.width * scale));
  const targetHeight = Math.max(1, Math.min(480, Math.round(sourceCanvas.height * scale)));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = targetWidth;
  thumbCanvas.height = targetHeight;
  const ctx = thumbCanvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');
  const sourceCropHeight = Math.min(sourceCanvas.height, Math.round(targetHeight / scale));
  ctx.drawImage(
    sourceCanvas,
    0,
    0,
    sourceCanvas.width,
    sourceCropHeight,
    0,
    0,
    targetWidth,
    targetHeight,
  );
  return thumbCanvas.toDataURL('image/png');
}

export function computeSafeCanvasDimensions(
  targetWidth: number,
  targetHeight: number,
): {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly downscaled: boolean;
} {
  let scale = 1;
  if (targetWidth > SAFE_CAPTURE_MAX_WIDTH) {
    scale = Math.min(scale, SAFE_CAPTURE_MAX_WIDTH / targetWidth);
  }
  if (targetHeight > SAFE_CAPTURE_MAX_HEIGHT) {
    scale = Math.min(scale, SAFE_CAPTURE_MAX_HEIGHT / targetHeight);
  }
  const projectedArea = targetWidth * scale * (targetHeight * scale);
  if (projectedArea > SAFE_CAPTURE_MAX_PIXELS) {
    scale *= Math.sqrt(SAFE_CAPTURE_MAX_PIXELS / projectedArea);
  }
  return {
    width: Math.max(1, Math.floor(targetWidth * scale)),
    height: Math.max(1, Math.floor(targetHeight * scale)),
    scale,
    downscaled: scale < 0.999,
  };
}

export function cropCanvasRegion(
  sourceCanvas: HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number,
): HTMLCanvasElement {
  const sx = Math.max(0, Math.min(sourceCanvas.width - 1, Math.floor(x)));
  const sy = Math.max(0, Math.min(sourceCanvas.height - 1, Math.floor(y)));
  const ex = Math.min(sourceCanvas.width, Math.max(sx + 1, Math.round(x + width)));
  const ey = Math.min(sourceCanvas.height, Math.max(sy + 1, Math.round(y + height)));
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable for cropping');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

export async function copyImageDataUrlToClipboard(dataUrl: string): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('Clipboard image writing is not supported in this browser context');
  }
  let blob = dataUrlToBlob(dataUrl);
  if (blob.type !== 'image/png') {
    const canvas = await decodeDataUrlToCanvas(dataUrl);
    try {
      blob = dataUrlToBlob(canvas.toDataURL('image/png'));
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

export function sanitizeCaptureFilename(label: string, fallback = 'capture'): string {
  const clean = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

export function downloadDataUrlFile(doc: Document, dataUrl: string, filename: string): boolean {
  const blob = dataUrlToBlob(dataUrl);
  return downloadBlob(doc, filename, blob, { fallbackName: 'capture.png' });
}

export async function exportCapturesZip(
  doc: Document,
  records: readonly StoredCaptureRecord[],
  zipFilename = 'web-inspector-captures.zip',
): Promise<number> {
  if (records.length === 0) return 0;
  const entries: Record<string, Uint8Array> = {};
  const manifest: CaptureMetadata[] = [];

  const usedNames = new Set<string>();
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec) continue;
    manifest.push(rec.metadata);
    const base = sanitizeCaptureFilename(rec.metadata.label, `capture-${i + 1}`);
    const ext = fileExtensionForMime(rec.mimeType ?? rec.metadata.mimeType);
    let candidateName = `${base}.${ext}`;
    let suffix = 2;
    while (usedNames.has(candidateName)) {
      candidateName = `${base}-${suffix}.${ext}`;
      suffix += 1;
    }
    usedNames.add(candidateName);
    entries[`captures/${candidateName}`] = await dataUrlToBytes(rec.dataUrl);
  }

  entries['captures-manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  const zipped = zipSync(entries, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy.buffer], { type: 'application/zip' });
  return downloadBlob(doc, zipFilename, blob, { fallbackName: 'web-inspector-captures.zip' })
    ? records.length
    : 0;
}
