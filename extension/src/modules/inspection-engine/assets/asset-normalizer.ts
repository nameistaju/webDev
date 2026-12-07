import type { AssetOriginRelation } from '@wis/shared-types';

const UNSAFE_PROTOCOLS = new Set(['javascript:', 'vbscript:', 'file:']);
const UNSAFE_DATA_MIME_TOKENS = ['text/html', 'application/xhtml', 'javascript'];

export interface NormalizedAssetUrl {
  readonly originalUrl: string;
  readonly resolvedUrl: string;
  readonly dedupKey: string;
  readonly filename: string;
  readonly extension: string | null;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
  readonly originRelation: AssetOriginRelation;
}

export function isUnsafeAssetUrl(raw: string): boolean {
  const noCtrl = Array.from(raw)
    .filter((ch) => ch.charCodeAt(0) >= 32 && ch.charCodeAt(0) !== 127)
    .join('');
  const trimmed = noCtrl.trim().toLowerCase();
  if (!trimmed) return true;
  if (UNSAFE_PROTOCOLS.has(trimmed.slice(0, trimmed.indexOf(':') + 1))) return true;
  if (trimmed.startsWith('data:')) {
    const header = trimmed
      .slice(5, trimmed.indexOf(',') === -1 ? trimmed.length : trimmed.indexOf(','))
      .trim();
    if (UNSAFE_DATA_MIME_TOKENS.some((token) => header.includes(token))) {
      return true;
    }
  }
  return false;
}

function parseDataUriDetails(dataUrl: string): {
  readonly mimeType: string | null;
  readonly byteSize: number | null;
  readonly extension: string | null;
} {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    return { mimeType: null, byteSize: null, extension: null };
  }
  const meta = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const parts = meta.split(';');
  const mimeType = parts[0]?.trim().toLowerCase() || null;
  const isBase64 = parts.some((p) => p.trim().toLowerCase() === 'base64');

  let byteSize: number | null;
  try {
    if (isBase64) {
      const clean = payload.replace(/\s+/g, '');
      const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
      byteSize = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
    } else {
      const decoded = decodeURIComponent(payload);
      byteSize = new TextEncoder().encode(decoded).byteLength;
    }
  } catch {
    byteSize = null;
  }

  const ext = mimeToExtension(mimeType);
  return { mimeType, byteSize, extension: ext };
}

export function mimeToExtension(mimeType: string | null | undefined): string | null {
  if (!mimeType) return null;
  const clean = mimeType.split(';')[0]?.trim().toLowerCase();
  switch (clean) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/avif':
      return 'avif';
    case 'image/gif':
      return 'gif';
    case 'image/bmp':
      return 'bmp';
    case 'image/svg+xml':
      return 'svg';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return 'ico';
    case 'font/woff2':
    case 'application/font-woff2':
      return 'woff2';
    case 'font/woff':
    case 'application/font-woff':
      return 'woff';
    case 'font/ttf':
    case 'application/x-font-ttf':
      return 'ttf';
    case 'font/otf':
    case 'application/x-font-opentype':
      return 'otf';
    case 'application/vnd.ms-fontobject':
      return 'eot';
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'video/ogg':
      return 'ogv';
    case 'audio/mpeg':
    case 'audio/mp3':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/ogg':
      return 'oga';
    case 'audio/flac':
      return 'flac';
    case 'audio/aac':
      return 'aac';
    case 'application/pdf':
      return 'pdf';
    case 'application/zip':
    case 'application/x-zip-compressed':
      return 'zip';
    default:
      return null;
  }
}

export function extractExtensionFromPath(pathname: string): string | null {
  const base = pathname.split('/').pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === base.length - 1) return null;
  const ext = base.slice(dotIdx + 1).toLowerCase();
  if (!/^[a-z0-9]{1,8}$/.test(ext)) return null;
  return ext;
}

export function sanitizeFilename(raw: string, fallback = 'asset'): string {
  const noCtrl = Array.from(raw)
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('');
  const cleaned = noCtrl
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || fallback;
}

export function extractFilenameFromUrl(
  resolvedUrl: string,
  fallbackBase: string,
  ext: string | null,
): string {
  if (resolvedUrl.startsWith('data:')) {
    return ext ? `${fallbackBase}.${ext}` : fallbackBase;
  }
  try {
    const parsed = new URL(resolvedUrl);
    const segment = decodeURIComponent(parsed.pathname.split('/').pop() ?? '').trim();
    if (segment && !segment.endsWith('/')) {
      return sanitizeFilename(segment, ext ? `${fallbackBase}.${ext}` : fallbackBase);
    }
  } catch {
    // Fall back below
  }
  return ext ? `${fallbackBase}.${ext}` : fallbackBase;
}

export function resolveAssetUrl(
  rawUrl: string | undefined | null,
  baseUrl: string,
  pageOrigin: string,
): NormalizedAssetUrl | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === '#' || isUnsafeAssetUrl(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseUrl);
  } catch {
    return null;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'data:') {
    const info = parseDataUriDetails(trimmed);
    const filename = extractFilenameFromUrl(trimmed, 'embedded-asset', info.extension);
    return {
      originalUrl: trimmed,
      resolvedUrl: trimmed,
      dedupKey: trimmed,
      filename,
      extension: info.extension,
      mimeType: info.mimeType,
      byteSize: info.byteSize,
      originRelation: 'data',
    };
  }

  if (protocol === 'blob:') {
    const filename = extractFilenameFromUrl(parsed.href, 'blob-asset', null);
    return {
      originalUrl: trimmed,
      resolvedUrl: parsed.href,
      dedupKey: parsed.href,
      filename,
      extension: null,
      mimeType: null,
      byteSize: null,
      originRelation: 'blob',
    };
  }

  if (protocol !== 'http:' && protocol !== 'https:') {
    return null;
  }

  const extension = extractExtensionFromPath(parsed.pathname);
  // Keep fragment only for SVG sprite references (.svg#icon-id); strip noise hashes on non-SVG URLs.
  if (extension !== 'svg') {
    parsed.hash = '';
  }

  const resolvedUrl = parsed.href;
  const originRelation: AssetOriginRelation =
    pageOrigin && parsed.origin === pageOrigin ? 'same-origin' : 'cross-origin';
  const filename = extractFilenameFromUrl(resolvedUrl, 'asset', extension);

  return {
    originalUrl: trimmed,
    resolvedUrl,
    dedupKey: resolvedUrl,
    filename,
    extension,
    mimeType: null,
    byteSize: null,
    originRelation,
  };
}

export function extractCssUrlTokens(cssValue: string | undefined | null): readonly string[] {
  if (!cssValue || cssValue === 'none') return [];
  const results: string[] = [];
  const lower = cssValue.toLowerCase();
  let cursor = 0;

  while (cursor < cssValue.length) {
    const idx = lower.indexOf('url(', cursor);
    if (idx === -1) break;

    let pos = idx + 4;
    while (pos < cssValue.length && /\s/.test(cssValue[pos]!)) pos += 1;

    const quote = cssValue[pos] === '"' || cssValue[pos] === "'" ? cssValue[pos]! : null;
    if (quote) {
      pos += 1;
      const start = pos;
      while (pos < cssValue.length) {
        if (cssValue[pos] === '\\') {
          pos += 2;
          continue;
        }
        if (cssValue[pos] === quote) break;
        pos += 1;
      }
      const token = cssValue.slice(start, pos).trim();
      if (token) results.push(token);
      const closeIdx = cssValue.indexOf(')', pos);
      cursor = closeIdx === -1 ? cssValue.length : closeIdx + 1;
    } else {
      const start = pos;
      let depth = 1;
      while (pos < cssValue.length && depth > 0) {
        if (cssValue[pos] === '(') depth += 1;
        else if (cssValue[pos] === ')') depth -= 1;
        if (depth > 0) pos += 1;
      }
      const token = cssValue.slice(start, pos).trim();
      if (token) results.push(token);
      cursor = pos + 1;
    }
  }

  return results;
}

export function parseSrcsetCandidates(srcset: string | undefined | null): readonly string[] {
  if (!srcset || !srcset.trim()) return [];
  const urls: string[] = [];
  let remaining = srcset.trim();

  while (remaining.length > 0) {
    remaining = remaining.replace(/^[,\s]+/, '');
    if (!remaining) break;

    if (remaining.toLowerCase().startsWith('data:')) {
      // Data URIs contain one metadata comma; the candidate delimiter is whitespace after base64/payload.
      const wsIdx = remaining.search(/\s/);
      if (wsIdx === -1) {
        urls.push(remaining);
        break;
      }
      urls.push(remaining.slice(0, wsIdx));
      const nextComma = remaining.indexOf(',', wsIdx);
      if (nextComma === -1) break;
      remaining = remaining.slice(nextComma + 1);
      continue;
    }

    // Match URL token without splitting inside CDN transform paths such as /w_300,c_fill/hero.jpg
    const endIdx = remaining.search(/\s|,(?=\s|https?:|\/|data:|$)/i);
    if (endIdx === -1) {
      urls.push(remaining);
      break;
    }
    const candidateUrl = remaining.slice(0, endIdx).trim();
    if (candidateUrl) urls.push(candidateUrl);

    if (remaining[endIdx] === ',') {
      remaining = remaining.slice(endIdx + 1);
    } else {
      const nextComma = remaining.indexOf(',', endIdx);
      if (nextComma === -1) break;
      remaining = remaining.slice(nextComma + 1);
    }
  }

  return urls;
}

export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
