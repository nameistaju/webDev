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
