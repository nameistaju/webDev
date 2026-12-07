import type { AssetCategory } from '@wis/shared-types';

const RASTER_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp']);
const SVG_EXTENSIONS = new Set(['svg', 'svgz']);
const ICON_EXTENSIONS = new Set(['ico', 'icns']);
const FONT_EXTENSIONS = new Set(['woff2', 'woff', 'ttf', 'otf', 'eot', 'sfnt']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'ogv', 'mov', 'm4v', 'm3u8', 'mpd']);
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'oga', 'opus', 'weba']);
const THREE_D_EXTENSIONS = new Set(['glb', 'gltf', 'obj', 'fbx', 'stl', 'usdz', '3ds']);
const DOCUMENT_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'csv',
  'zip',
  'tar',
  'gz',
  'tgz',
  '7z',
  'rar',
  'txt',
  'rtf',
  'epub',
  'dmg',
  'apk',
]);

const NON_DOWNLOAD_LINK_EXTENSIONS = new Set(['html', 'htm', 'php', 'asp', 'aspx', 'jsp']);

export function classifyByExtensionOrMime(
  extension: string | null,
  mimeType: string | null,
  fallback?: AssetCategory,
): AssetCategory | null {
  const mime = mimeType?.split(';')[0]?.trim().toLowerCase() ?? '';

  if (mime === 'image/svg+xml' || (extension && SVG_EXTENSIONS.has(extension))) {
    return 'svg';
  }
  if (
    mime === 'image/x-icon' ||
    mime === 'image/vnd.microsoft.icon' ||
    (extension && ICON_EXTENSIONS.has(extension))
  ) {
    return 'icon';
  }
  if (
    (extension && RASTER_EXTENSIONS.has(extension)) ||
    (mime.startsWith('image/') && !mime.includes('svg') && !mime.includes('icon'))
  ) {
    return 'raster-image';
  }
  if (
    (extension && FONT_EXTENSIONS.has(extension)) ||
    mime.startsWith('font/') ||
    mime.includes('fontobject') ||
    mime.includes('font-woff') ||
    mime.includes('x-font')
  ) {
    return 'font';
  }
  if ((extension && VIDEO_EXTENSIONS.has(extension)) || mime.startsWith('video/')) {
    return 'video';
  }
  if ((extension && AUDIO_EXTENSIONS.has(extension)) || mime.startsWith('audio/')) {
    return 'audio';
  }
  if (
    (extension && THREE_D_EXTENSIONS.has(extension)) ||
    mime === 'model/gltf-binary' ||
    mime === 'model/gltf+json'
  ) {
    return '3d-model';
  }
  if (
    (extension && DOCUMENT_EXTENSIONS.has(extension)) ||
    mime === 'application/pdf' ||
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime.startsWith('application/vnd.openxmlformats-officedocument')
  ) {
    return 'document';
  }
  return fallback ?? null;
}

export function classifyDownloadableLink(
  resolvedUrl: string,
  extension: string | null,
  mimeType: string | null,
  hasDownloadAttr: boolean,
): AssetCategory | null {
  if (!resolvedUrl || (extension && NON_DOWNLOAD_LINK_EXTENSIONS.has(extension))) {
    return null;
  }

  const byType = classifyByExtensionOrMime(extension, mimeType);
  if (byType) return byType;

  // Accept explicit <a download> links only when they do not look like bare page navigation routes.
  if (hasDownloadAttr) {
    try {
      const parsed = new URL(resolvedUrl);
      if (parsed.protocol === 'blob:' || parsed.protocol === 'data:') {
        return 'document';
      }
      if (extension) {
        return 'document';
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function isFaviconLinkRel(relValue: string | null | undefined): boolean {
  if (!relValue) return false;
  const tokens = relValue.toLowerCase().split(/\s+/);
  return (
    tokens.includes('icon') ||
    tokens.includes('apple-touch-icon') ||
    tokens.includes('apple-touch-icon-precomposed') ||
    tokens.includes('mask-icon')
  );
}

const ICON_CLASS_PATTERN =
  /\b(icon|fa|fas|far|fab|fa-[a-z0-9-]+|bi|bi-[a-z0-9-]+|material-icons|material-symbols|lucide|remixicon|ri-[a-z0-9-]+)\b/i;

const ICON_FONT_FAMILY_PATTERN =
  /(font\s*awesome|bootstrap-icons|material\s*(icons|symbols)|ionicons|remixicon|icomoon|feather)/i;

export function isLikelySvgIcon(
  svg: SVGElement,
  renderedWidth: number,
  renderedHeight: number,
): boolean {
  if (renderedWidth > 0 && renderedHeight > 0 && renderedWidth <= 40 && renderedHeight <= 40) {
    return true;
  }
  const className = svg.getAttribute('class') ?? '';
  return ICON_CLASS_PATTERN.test(className);
}

export function isLikelyIconFontElement(el: Element, fontFamily: string): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag !== 'i' && tag !== 'span') return false;
  const className = typeof el.className === 'string' ? el.className : '';
  if (!ICON_CLASS_PATTERN.test(className)) return false;
  return ICON_FONT_FAMILY_PATTERN.test(fontFamily);
}
