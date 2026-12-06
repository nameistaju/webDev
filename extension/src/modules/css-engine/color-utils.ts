export interface ParsedColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  readonly hex: string;
  readonly rgb: string;
  readonly hsl: string;
}

const NAMED_COLORS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  cyan: [0, 255, 255, 1],
  magenta: [255, 0, 255, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
  silver: [192, 192, 192, 1],
  navy: [0, 0, 128, 1],
  teal: [0, 128, 128, 1],
  purple: [128, 0, 128, 1],
  orange: [255, 165, 0, 1],
  rebeccapurple: [102, 51, 153, 1],
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function clampAlpha(n: number): number {
  return Math.max(0, Math.min(1, Math.round(n * 1000) / 1000));
}

function toHexPair(n: number): string {
  return clampByte(n).toString(16).padStart(2, '0').toUpperCase();
}

export function rgbToHex(r: number, g: number, b: number, a: number = 1): string {
  const base = `#${toHexPair(r)}${toHexPair(g)}${toHexPair(b)}`;
  if (a < 1) {
    return `${base}${toHexPair(a * 255)}`;
  }
  return base;
}

export function formatRgb(r: number, g: number, b: number, a: number = 1): string {
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);
  const ca = clampAlpha(a);
  if (ca < 1) {
    return `rgba(${cr}, ${cg}, ${cb}, ${ca})`;
  }
  return `rgb(${cr}, ${cg}, ${cb})`;
}

export function rgbToHsl(
  r: number,
  g: number,
  b: number,
  a: number = 1,
): { readonly h: number; readonly s: number; readonly l: number; readonly css: string } {
  const nr = clampByte(r) / 255;
  const ng = clampByte(g) / 255;
  const nb = clampByte(b) / 255;

  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    if (max === nr) {
      h = (ng - nb) / delta + (ng < nb ? 6 : 0);
    } else if (max === ng) {
      h = (nb - nr) / delta + 2;
    } else {
      h = (nr - ng) / delta + 4;
    }
    h *= 60;
  }

  const rh = Math.round(h);
  const rs = Math.round(s * 100);
  const rl = Math.round(l * 100);
  const ca = clampAlpha(a);
  const css = ca < 1 ? `hsla(${rh}, ${rs}%, ${rl}%, ${ca})` : `hsl(${rh}, ${rs}%, ${rl}%)`;
  return { h: rh, s: rs, l: rl, css };
}

function hslToRgbValues(hDeg: number, sPct: number, lPct: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const s = Math.max(0, Math.min(100, sPct)) / 100;
  const l = Math.max(0, Math.min(100, lPct)) / 100;

  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }

  const hue2rgb = (p: number, q: number, tInput: number): number => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    clampByte(hue2rgb(p, q, h) * 255),
    clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function buildParsedColor(r: number, g: number, b: number, a: number): ParsedColor {
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);
  const ca = clampAlpha(a);
  return {
    r: cr,
    g: cg,
    b: cb,
    a: ca,
    hex: rgbToHex(cr, cg, cb, ca),
    rgb: formatRgb(cr, cg, cb, ca),
    hsl: rgbToHsl(cr, cg, cb, ca).css,
  };
}

export function parseCssColor(raw: string | undefined | null): ParsedColor | null {
  if (!raw) return null;
  const input = raw.trim().toLowerCase();
  if (
    !input ||
    input === 'none' ||
    input === 'inherit' ||
    input === 'initial' ||
    input === 'unset'
  ) {
    return null;
  }

  const named = NAMED_COLORS[input];
  if (named) {
    return buildParsedColor(named[0], named[1], named[2], named[3]);
  }

  // Hex (#RGB, #RGBA, #RRGGBB, #RRGGBBAA)
  if (input.startsWith('#')) {
    const hex = input.slice(1);
    if (/^[0-9a-f]{3}$/.test(hex) || /^[0-9a-f]{4}$/.test(hex)) {
      const r = Number.parseInt(hex.charAt(0) + hex.charAt(0), 16);
      const g = Number.parseInt(hex.charAt(1) + hex.charAt(1), 16);
      const b = Number.parseInt(hex.charAt(2) + hex.charAt(2), 16);
      const a = hex.length === 4 ? Number.parseInt(hex.charAt(3) + hex.charAt(3), 16) / 255 : 1;
      return buildParsedColor(r, g, b, a);
    }
    if (/^[0-9a-f]{6}$/.test(hex) || /^[0-9a-f]{8}$/.test(hex)) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return buildParsedColor(r, g, b, a);
    }
    return null;
  }

  // rgb() / rgba() (comma or space/slash syntax)
  const rgbMatch = input.match(/^rgba?\(([^)]+)\)$/);
  if (rgbMatch?.[1]) {
    const parts = rgbMatch[1]
      .replace(/\//g, ' ')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (parts.length >= 3) {
      const parseChannel = (token: string): number =>
        token.endsWith('%') ? (Number.parseFloat(token) / 100) * 255 : Number.parseFloat(token);
      const r = parseChannel(parts[0]!);
      const g = parseChannel(parts[1]!);
      const b = parseChannel(parts[2]!);
      const a = parts[3]
        ? parts[3].endsWith('%')
          ? Number.parseFloat(parts[3]) / 100
          : Number.parseFloat(parts[3])
        : 1;
      if ([r, g, b, a].every((v) => Number.isFinite(v))) {
        return buildParsedColor(r, g, b, a);
      }
    }
    return null;
  }

  // hsl() / hsla()
  const hslMatch = input.match(/^hsla?\(([^)]+)\)$/);
  if (hslMatch?.[1]) {
    const parts = hslMatch[1]
      .replace(/\//g, ' ')
      .split(/[\s,]+/)
      .filter(Boolean);
    if (parts.length >= 3) {
      const h = Number.parseFloat(parts[0]!);
      const s = Number.parseFloat(parts[1]!);
      const l = Number.parseFloat(parts[2]!);
      const a = parts[3]
        ? parts[3].endsWith('%')
          ? Number.parseFloat(parts[3]) / 100
          : Number.parseFloat(parts[3])
        : 1;
      if ([h, s, l, a].every((v) => Number.isFinite(v))) {
        const [r, g, b] = hslToRgbValues(h, s, l);
        return buildParsedColor(r, g, b, a);
      }
    }
  }

  return null;
}

const COLOR_TOKEN_REGEX = /(#[0-9a-fA-F]{3,8}\b|rgba?\([^)]+\)|hsla?\([^)]+\))/g;

export function extractColorTokens(cssValue: string): readonly ParsedColor[] {
  const matches = cssValue.match(COLOR_TOKEN_REGEX);
  if (!matches) {
    const single = parseCssColor(cssValue);
    return single ? [single] : [];
  }
  const results: ParsedColor[] = [];
  for (const token of matches) {
    const parsed = parseCssColor(token);
    if (parsed) results.push(parsed);
  }
  return results;
}

export function extractGradients(cssValue: string): readonly string[] {
  const result: string[] = [];
  const lower = cssValue.toLowerCase();
  const prefixes = [
    'linear-gradient(',
    'radial-gradient(',
    'conic-gradient(',
    'repeating-linear-gradient(',
    'repeating-radial-gradient(',
  ];

  let idx = 0;
  while (idx < lower.length) {
    let earliestIdx = -1;
    for (const prefix of prefixes) {
      const found = lower.indexOf(prefix, idx);
      if (found !== -1 && (earliestIdx === -1 || found < earliestIdx)) {
        earliestIdx = found;
      }
    }
    if (earliestIdx === -1) break;

    let depth = 0;
    let end = earliestIdx;
    for (; end < cssValue.length; end += 1) {
      const ch = cssValue[end];
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          end += 1;
          break;
        }
      }
    }
    result.push(cssValue.slice(earliestIdx, end).trim());
    idx = end;
  }

  return result;
}
