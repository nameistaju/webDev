const UNSAFE_FILENAME_RE = /[<>:"/\\|?*]+/g;

function stripControlChars(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i];
    }
  }
  return out;
}

export function sanitizeDownloadFilename(rawName: string, fallback = 'download'): string {
  const leaf = rawName.replaceAll('\\', '/').split('/').pop() ?? '';
  const cleaned = stripControlChars(leaf)
    .replace(UNSAFE_FILENAME_RE, '-')
    .replace(/\s+/g, '-')
    .replace(/^\.+/, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }

  if (cleaned.length <= 128) {
    return cleaned;
  }

  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleaned.length - 1 && cleaned.length - lastDot <= 12) {
    const ext = cleaned.slice(lastDot);
    const stem = cleaned.slice(0, 128 - ext.length).replace(/-+$/, '');
    return `${stem || fallback}${ext}`;
  }
  return cleaned.slice(0, 128);
}

export interface DownloadBlobOptions {
  readonly fallbackName?: string;
  readonly revokeDelayMs?: number;
}

export function downloadBlob(
  doc: Document,
  filename: string,
  blob: Blob,
  options?: DownloadBlobOptions,
): boolean {
  const shadowMount = doc.querySelector('web-inspector-studio-host')?.shadowRoot?.firstElementChild;
  const targetParent = shadowMount ?? doc.body ?? doc.documentElement;
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof URL.revokeObjectURL !== 'function' ||
    !targetParent
  ) {
    return false;
  }

  let objectUrl: string;
  try {
    objectUrl = URL.createObjectURL(blob);
  } catch {
    return false;
  }

  const anchor = doc.createElement('a');
  anchor.href = objectUrl;
  anchor.download = sanitizeDownloadFilename(filename, options?.fallbackName ?? 'download');
  anchor.rel = 'noopener';
  anchor.style.display = 'none';

  let succeeded = false;
  try {
    targetParent.appendChild(anchor);
    anchor.click();
    succeeded = true;
    return true;
  } catch {
    return false;
  } finally {
    anchor.remove();
    if (succeeded) {
      const delay = options?.revokeDelayMs ?? 1500;
      setTimeout(() => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore revocation errors if window is already unloading
        }
      }, delay);
    } else {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function downloadTextBlob(
  doc: Document,
  filename: string,
  content: string,
  mimeType: string,
  fallbackName = 'export.txt',
): boolean {
  const blob = new Blob([content], { type: mimeType });
  return downloadBlob(doc, filename, blob, { fallbackName });
}
