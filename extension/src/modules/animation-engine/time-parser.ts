/**
 * Splits a comma-separated CSS property list while ignoring commas inside nested parentheses
 * such as cubic-bezier(0.4, 0, 0.2, 1) or steps(4, end).
 */
export function splitCssCommaList(raw: string): readonly string[] {
  const input = raw.trim();
  if (!input) return [];

  const parts: string[] = [];
  let depth = 0;
  let current = '';

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    if (ch === '(') {
      depth += 1;
      current += ch;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

export function pickCssLayerValue(
  layers: readonly string[],
  index: number,
  fallback: string,
): string {
  if (layers.length === 0) return fallback;
  return layers[index % layers.length] ?? fallback;
}

export function parseCssTimeToMs(raw: string | null | undefined, fallbackMs: number = 0): number {
  if (!raw) return fallbackMs;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'auto' || trimmed === 'normal') return fallbackMs;
  if (trimmed.endsWith('ms')) {
    const n = Number.parseFloat(trimmed.slice(0, -2));
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallbackMs;
  }
  if (trimmed.endsWith('s')) {
    const n = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(n) ? Math.round(n * 1000 * 100) / 100 : fallbackMs;
  }
  const bare = Number.parseFloat(trimmed);
  return Number.isFinite(bare) ? Math.round(bare * 100) / 100 : fallbackMs;
}

export function parseCssIterationCount(raw: string | null | undefined): number | 'infinite' {
  if (!raw) return 1;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'infinite') return 'infinite';
  const n = Number.parseFloat(trimmed);
  if (!Number.isFinite(n) || n < 0) return 1;
  return Math.round(n * 100) / 100;
}

export function normalizeKeyframeOffset(rawKeyText: string): {
  readonly offset: number | null;
  readonly offsetLabel: string;
} {
  const cleaned = rawKeyText.trim();
  const normalized = cleaned.toLowerCase();
  if (normalized === 'from') return { offset: 0, offsetLabel: '0% (from)' };
  if (normalized === 'to') return { offset: 1, offsetLabel: '100% (to)' };

  const match = /^(\d+(?:\.\d+)?)%$/.exec(normalized);
  if (match && match[1]) {
    const pct = Number.parseFloat(match[1]);
    return {
      offset: Math.max(0, Math.min(1, pct / 100)),
      offsetLabel: `${pct}%`,
    };
  }

  return { offset: null, offsetLabel: cleaned || 'unknown' };
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'auto';
  if (ms === 0) return '0ms';
  if (Math.abs(ms) >= 1000 && Math.abs(ms) % 100 === 0) {
    return `${Math.round((ms / 1000) * 100) / 100}s`;
  }
  return `${Math.round(ms * 10) / 10}ms`;
}
