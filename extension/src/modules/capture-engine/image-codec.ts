import type { CaptureMetadata, StoredCaptureRecord } from '@wis/shared-types';
import { zipSync, strToU8 } from 'fflate';

export const SAFE_CAPTURE_MAX_WIDTH = 4096;
export const SAFE_CAPTURE_MAX_HEIGHT = 16384;
export const SAFE_CAPTURE_MAX_PIXELS = 42_000_000;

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

export async function dataUrlToBytes(dataUrl: string): Promise<Uint8Array> {
  const blob = dataUrlToBlob(dataUrl);
  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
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
  const sx = Math.max(0, Math.min(sourceCanvas.width - 1, Math.round(x)));
  const sy = Math.max(0, Math.min(sourceCanvas.height - 1, Math.round(y)));
  const sw = Math.max(1, Math.min(sourceCanvas.width - sx, Math.round(width)));
  const sh = Math.max(1, Math.min(sourceCanvas.height - sy, Math.round(height)));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable for cropping');
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

export async function copyImageDataUrlToClipboard(dataUrl: string): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('Clipboard image writing is not supported in this browser context');
  }
  const blob = dataUrlToBlob(dataUrl);
  await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })]);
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
  const objectUrl = URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  try {
    anchor.click();
    return true;
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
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
    let candidateName = `${base}.png`;
    let suffix = 2;
    while (usedNames.has(candidateName)) {
      candidateName = `${base}-${suffix}.png`;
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
  const objectUrl = URL.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = zipFilename;
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  try {
    anchor.click();
    return records.length;
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}
