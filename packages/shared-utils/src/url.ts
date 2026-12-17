const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'devtools://',
  'edge://',
  'about:',
  'view-source:',
  'data:',
  'javascript:',
] as const;

const RESTRICTED_ORIGINS = [
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
  'https://microsoftedge.microsoft.com/addons',
] as const;

export function isRestrictedBrowserUrl(url: string | undefined): boolean {
  if (!url) return true;
  const normalized = url.trim().toLowerCase();
  if (!normalized) return true;

  if (RESTRICTED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }

  return RESTRICTED_ORIGINS.some((origin) => normalized.startsWith(origin));
}

export interface NormalizedTargetUrlResult {
  readonly valid: boolean;
  readonly normalizedUrl: string;
  readonly origin: string | null;
  readonly error?: string;
}

export function validateAndNormalizeTargetUrl(raw: string): NormalizedTargetUrlResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      origin: null,
      error: 'Enter a target website URL (e.g. https://example.com).',
    };
  }
  if (isRestrictedBrowserUrl(trimmed)) {
    return {
      valid: false,
      normalizedUrl: trimmed,
      origin: null,
      error: 'Browser internal or restricted URLs cannot be inspected or cloned.',
    };
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: trimmed,
        origin: null,
        error: `Unsupported URL protocol "${parsed.protocol}". Use http:// or https://.`,
      };
    }
    if (!parsed.hostname) {
      return {
        valid: false,
        normalizedUrl: trimmed,
        origin: null,
        error: 'Target URL is missing a valid hostname.',
      };
    }
    parsed.hash = '';
    return {
      valid: true,
      normalizedUrl: parsed.href,
      origin: parsed.origin,
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: trimmed,
      origin: null,
      error: 'Invalid URL syntax. Check scheme and hostname.',
    };
  }
}
