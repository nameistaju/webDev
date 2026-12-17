import type { DesignMdIndexEntry, DesignMdReferenceDoc } from '@wis/shared-types';
import {
  BUNDLED_DESIGN_MD_INDEX,
  buildDesignMdAttribution,
  searchDesignMdIndex,
} from '@wis/shared-utils';
import fs from 'node:fs/promises';
import path from 'node:path';
import { CompanionSecurityError, resolveApprovedOutputDirectory } from './security.js';

const RAW_GITHUB_BASE = 'https://raw.githubusercontent.com/Josephbadigar/design-md/main';
const SAFE_REF_ID_RE = /^[a-zA-Z0-9._-]{2,80}$/;
const FETCH_TIMEOUT_MS = 8_000;

function assertValidReferenceId(id: string): string {
  const trimmed = id.trim();
  if (!SAFE_REF_ID_RE.test(trimmed) || trimmed.includes('..')) {
    throw new CompanionSecurityError(
      'INVALID_REFERENCE_ID',
      'Invalid design-md reference id.',
      400,
    );
  }
  return trimmed;
}

async function getCacheDir(approvedRootDir: string): Promise<string> {
  return resolveApprovedOutputDirectory(approvedRootDir, 'design-md-cache', 'design-md-cache');
}

export async function loadDesignMdIndex(
  approvedRootDir: string,
  options?: { readonly allowNetworkFetch?: boolean },
): Promise<{
  readonly entries: readonly DesignMdIndexEntry[];
  readonly sourceMode: 'cached-local' | 'github-raw' | 'bundled-offline-index';
}> {
  const cacheDir = await getCacheDir(approvedRootDir);
  const indexCachePath = path.join(cacheDir, 'index.json');

  // 1. Check local cache first
  try {
    const raw = JSON.parse(await fs.readFile(indexCachePath, 'utf8')) as unknown;
    if (Array.isArray(raw) && raw.length > 0) {
      return { entries: raw as DesignMdIndexEntry[], sourceMode: 'cached-local' };
    }
  } catch {
    // Cache miss
  }

  // 2. Optional single-file index fetch (never downloads full repository)
  if (options?.allowNetworkFetch) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`${RAW_GITHUB_BASE}/index.json`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as unknown;
        if (Array.isArray(json) && json.length > 0) {
          const normalized: DesignMdIndexEntry[] = [];
          for (const item of json.slice(0, 400)) {
            if (typeof item !== 'object' || item === null) continue;
            const rec = item as Record<string, unknown>;
            const domain =
              typeof rec['domain'] === 'string'
                ? rec['domain']
                : typeof rec['slug'] === 'string'
                  ? rec['slug']
                  : typeof rec['id'] === 'string'
                    ? rec['id']
                    : '';
            if (!domain || !SAFE_REF_ID_RE.test(domain)) continue;
            normalized.push({
              id: domain,
              brand:
                typeof rec['brand'] === 'string'
                  ? rec['brand']
                  : typeof rec['name'] === 'string'
                    ? rec['name']
                    : domain,
              domain,
              category: typeof rec['category'] === 'string' ? rec['category'] : 'general',
              styleTags: Array.isArray(rec['tags'])
                ? rec['tags'].filter((t): t is string => typeof t === 'string')
                : [],
              primaryColors: Array.isArray(rec['colors'])
                ? rec['colors'].filter((c): c is string => typeof c === 'string')
                : [],
              fontFamilies: Array.isArray(rec['fonts'])
                ? rec['fonts'].filter((f): f is string => typeof f === 'string')
                : [],
              layoutTraits: ['flex', 'grid'],
              density: 'balanced',
              pathInRepo: `design-md/${domain}/DESIGN.md`,
              summary:
                typeof rec['summary'] === 'string'
                  ? rec['summary']
                  : typeof rec['description'] === 'string'
                    ? rec['description']
                    : `Reference DESIGN.md for ${domain}`,
            });
          }
          if (normalized.length > 0) {
            await fs.writeFile(indexCachePath, JSON.stringify(normalized, null, 2), 'utf8');
            return { entries: normalized, sourceMode: 'github-raw' };
          }
        }
      }
    } catch {
      // Gracefully fall back to bundled offline index
    } finally {
      clearTimeout(timer);
    }
  }

  return { entries: BUNDLED_DESIGN_MD_INDEX, sourceMode: 'bundled-offline-index' };
}

export async function searchDesignMdCatalog(
  approvedRootDir: string,
  options?: {
    readonly query?: string;
    readonly category?: string;
    readonly limit?: number;
    readonly allowNetworkFetch?: boolean;
  },
): Promise<{
  readonly entries: readonly DesignMdIndexEntry[];
  readonly sourceMode: 'cached-local' | 'github-raw' | 'bundled-offline-index';
}> {
  const loaded = await loadDesignMdIndex(approvedRootDir, {
    ...(options?.allowNetworkFetch !== undefined
      ? { allowNetworkFetch: options.allowNetworkFetch }
      : {}),
  });
  return {
    entries: searchDesignMdIndex(loaded.entries, options),
    sourceMode: loaded.sourceMode,
  };
}

export async function getDesignMdReferenceDocument(
  approvedRootDir: string,
  rawId: string,
  options?: { readonly allowNetworkFetch?: boolean },
): Promise<DesignMdReferenceDoc | null> {
  const safeId = assertValidReferenceId(rawId);
  const { entries } = await loadDesignMdIndex(approvedRootDir, { allowNetworkFetch: false });
  const entry =
    entries.find((e) => e.id.toLowerCase() === safeId.toLowerCase()) ??
    BUNDLED_DESIGN_MD_INDEX.find((e) => e.id.toLowerCase() === safeId.toLowerCase());

  if (!entry) {
    return null;
  }

  const cacheDir = await getCacheDir(approvedRootDir);
  const docCachePath = path.join(cacheDir, `${entry.id}.json`);

  // 1. Return cached local copy if present
  try {
    const cached = JSON.parse(await fs.readFile(docCachePath, 'utf8')) as DesignMdReferenceDoc;
    if (cached?.markdown && cached?.attribution) {
      return {
        ...cached,
        attribution: { ...cached.attribution, sourceMode: 'cached-local' },
      };
    }
  } catch {
    // Cache miss
  }

  // 2. Fetch single DESIGN.md file from GitHub raw when network fetch is permitted
  if (options?.allowNetworkFetch !== false) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const url = `${RAW_GITHUB_BASE}/${entry.pathInRepo}`;
      const res = await fetch(url, {
        headers: { Accept: 'text/plain, text/markdown' },
        signal: controller.signal,
      });
      if (res.ok) {
        const markdown = await res.text();
        if (markdown.trim().length > 0) {
          const doc: DesignMdReferenceDoc = {
            entry,
            markdown,
            attribution: buildDesignMdAttribution(entry, 'github-raw'),
          };
          await fs.writeFile(docCachePath, JSON.stringify(doc, null, 2), 'utf8');
          return doc;
        }
      }
    } catch {
      // Offline / unavailable: fall through to local summary fallback
    } finally {
      clearTimeout(timer);
    }
  }

  // 3. Offline local summary document (clearly marked bundled-offline-index)
  const offlineMarkdown = [
    `# ${entry.brand} (\`${entry.domain}\`) — Offline Reference Summary`,
    ``,
    `> Full remote \`DESIGN.md\` was not fetched (offline or unreachable). Showing local catalog metadata only.`,
    ``,
    `- **Category:** ${entry.category}`,
    `- **Style Tags:** ${entry.styleTags.join(', ')}`,
    `- **Primary Colors:** ${entry.primaryColors.join(', ')}`,
    `- **Font Families:** ${entry.fontFamilies.join(', ')}`,
    `- **Layout Traits:** ${entry.layoutTraits.join(', ')}`,
    `- **Density:** ${entry.density}`,
    `- **Summary:** ${entry.summary}`,
  ].join('\n');

  return {
    entry,
    markdown: offlineMarkdown,
    attribution: buildDesignMdAttribution(entry, 'bundled-offline-index'),
  };
}
