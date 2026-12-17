import type { ColorEntry, ColorExtractionResult } from '@wis/shared-types';
import { Check, Copy, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

interface ColorsPanelProps {
  readonly data: ColorExtractionResult | null;
  readonly isDark: boolean;
  readonly preferredColorFormat?: 'hex' | 'rgb' | 'hsl' | 'oklch';
  readonly onRescan: () => void;
}

type CopyMode = 'hex' | 'rgb' | 'hsl' | 'oklch';

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

function rgbaToOklch({ r, g, b, a }: Rgba): string {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(A * A + B * B);
  let H = (Math.atan2(B, A) * 180) / Math.PI;
  if (H < 0) H += 360;
  const lStr = (Math.max(0, Math.min(1, L)) * 100).toFixed(1).replace(/\.0$/, '');
  const cStr = C.toFixed(3).replace(/\.?0+$/, '') || '0';
  const hStr = C < 0.0005 ? '0' : H.toFixed(1).replace(/\.0$/, '');
  return a < 0.99
    ? `oklch(${lStr}% ${cStr} ${hStr} / ${a.toFixed(2).replace(/\.?0+$/, '')})`
    : `oklch(${lStr}% ${cStr} ${hStr})`;
}

function parseHexToRgba(hex: string): Rgba | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3 || clean.length === 4) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16);
    const g = Number.parseInt(clean[1]! + clean[1]!, 16);
    const b = Number.parseInt(clean[2]! + clean[2]!, 16);
    const a = clean.length === 4 ? Number.parseInt(clean[3]! + clean[3]!, 16) / 255 : 1;
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b, a };
  }
  if (clean.length === 6 || clean.length === 8) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    const a = clean.length === 8 ? Number.parseInt(clean.slice(6, 8), 16) / 255 : 1;
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b, a };
  }
  return null;
}

function relativeLuminance({ r, g, b }: Rgba): number {
  const toLinear = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(a: Rgba, b: Rgba): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function getReadableOverlayText(hex: string, isDark: boolean): string {
  const parsed = parseHexToRgba(hex);
  if (!parsed) return isDark ? '#ffffff' : '#18181b';
  if (parsed.a < 0.45) return isDark ? '#ffffff' : '#18181b';
  return relativeLuminance(parsed) > 0.36 ? '#141416' : '#ffffff';
}

const CHECKERBOARD_STYLE = {
  backgroundImage:
    'linear-gradient(45deg, rgba(161,161,170,0.18) 25%, transparent 25%), linear-gradient(-45deg, rgba(161,161,170,0.18) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(161,161,170,0.18) 75%), linear-gradient(-45deg, transparent 75%, rgba(161,161,170,0.18) 75%)',
  backgroundSize: '10px 10px',
  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0px',
} as const;

export function ColorsPanel({ data, isDark, preferredColorFormat, onRescan }: ColorsPanelProps) {
  const [format, setFormat] = useState<CopyMode>(
    preferredColorFormat === 'rgb' ||
      preferredColorFormat === 'hsl' ||
      preferredColorFormat === 'oklch'
      ? preferredColorFormat
      : 'hex',
  );
  const [copied, setCopied] = useState<string | null>(null);
  const [showAllContrast, setShowAllContrast] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const tokens = getStudioTokens(isDark);
  const muted = tokens.textMuted;
  const btn = tokens.btn;

  const getFormatted = (entry: ColorEntry): string => {
    if (format === 'oklch') {
      const rgba = parseHexToRgba(entry.hex);
      return rgba ? rgbaToOklch(rgba) : entry.hex;
    }
    return entry[format];
  };

  const handleCopy = async (value: string, label?: string) => {
    if (await copyText(value, panelRef.current?.getRootNode())) {
      setCopied(label ?? value);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(null), 1500);
    }
  };

  const handleCopyCss = () => {
    if (!data) return;
    const lines: string[] = [':root {'];
    if (data.customProperties.length > 0) {
      for (const prop of data.customProperties.slice(0, 48)) {
        lines.push(`  ${prop.name}: ${prop.value};`);
      }
    } else {
      for (const [idx, entry] of data.colors.slice(0, 24).entries()) {
        lines.push(`  --color-${idx + 1}: ${getFormatted(entry)};`);
      }
    }
    lines.push('}');
    void handleCopy(lines.join('\n'), 'CSS variables');
  };

  const distribution = useMemo(() => {
    if (!data || data.colors.length === 0) return [];
    const top = data.colors.slice(0, 8);
    const total = top.reduce((sum, item) => sum + Math.max(1, item.count), 0);
    return top.map((entry) => ({
      entry,
      pct: Math.max(1, Math.round((Math.max(1, entry.count) / total) * 100)),
    }));
  }, [data]);

  const contrastPairs = useMemo(() => {
    if (!data || data.colors.length < 2) return [];
    const bgCandidate =
      data.colors.find((c) => {
        const rgba = parseHexToRgba(c.hex);
        return (
          rgba &&
          rgba.a >= 0.85 &&
          c.roles.some((r) => r.toLowerCase().includes('background') || r.toLowerCase() === 'bg')
        );
      }) ??
      data.colors.find((c) => {
        const rgba = parseHexToRgba(c.hex);
        return rgba && rgba.a >= 0.85;
      });
    const bgRgba = bgCandidate ? parseHexToRgba(bgCandidate.hex) : null;
    if (!bgCandidate || !bgRgba) return [];

    const textEntries = data.colors.filter(
      (c) =>
        c.hex !== bgCandidate.hex &&
        c.roles.some((r) => r.toLowerCase().includes('text') || r.toLowerCase() === 'color'),
    );
    const pool =
      textEntries.length > 0
        ? textEntries
        : data.colors.filter((c) => c.hex !== bgCandidate.hex).slice(0, 8);

    const pairs = pool
      .map((fg) => {
        const fgRgba = parseHexToRgba(fg.hex);
        if (!fgRgba || fgRgba.a < 0.7) return null;
        const ratio = contrastRatio(fgRgba, bgRgba);
        const level: 'AAA' | 'AA' | 'Fails' = ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'Fails';
        return {
          fg,
          bg: bgCandidate,
          ratio,
          level,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.ratio - b.ratio);

    return pairs;
  }, [data]);

  const failingContrastCount = useMemo(
    () => contrastPairs.filter((p) => p.level === 'Fails').length,
    [contrastPairs],
  );

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-colors"
      className="flex min-h-0 flex-1 flex-col gap-3 text-[11px]"
    >
      {/* Top format + action row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className={`inline-flex items-center rounded-full border p-0.5 ${
            isDark ? 'border-white/10 bg-zinc-900/80' : 'border-zinc-200 bg-zinc-100'
          }`}
        >
          {(['hex', 'rgb', 'hsl', 'oklch'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              data-testid={`wis-color-fmt-${fmt}`}
              onClick={() => setFormat(fmt)}
              className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase transition ${
                format === fmt
                  ? isDark
                    ? 'bg-violet-500/25 text-violet-200 ring-1 ring-violet-400/40'
                    : 'bg-violet-600 text-white'
                  : isDark
                    ? 'text-zinc-400 hover:text-zinc-200'
                    : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {fmt}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {copied && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                isDark ? 'text-emerald-400' : 'text-emerald-600'
              }`}
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              Copied
            </span>
          )}
          <button
            type="button"
            data-testid="wis-colors-copy-css"
            onClick={handleCopyCss}
            disabled={!data || data.colors.length === 0}
            className="inline-flex items-center gap-1 rounded-full bg-violet-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
          >
            <Copy className="h-3 w-3" aria-hidden="true" /> Copy CSS
          </button>
          <button
            type="button"
            data-testid="wis-colors-rescan"
            onClick={onRescan}
            title="Rescan page colors"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] ${btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>
      </div>

      {!data ? (
        <p className={muted}>Scanning colors...</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {data.limitations.length > 0 && (
            <div className={`rounded-lg border px-2.5 py-1.5 text-[10px] ${tokens.bannerWarning}`}>
              {data.limitations.join(' ')}
            </div>
          )}

          {/* Proportional color distribution bar */}
          {distribution.length > 0 && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-medium">What paints the page</span>
                <span className={muted}>by usage · {data.colors.length} colors</span>
              </div>
              <div
                className={`flex h-7 w-full overflow-hidden rounded-lg border ${
                  isDark ? 'border-white/10' : 'border-zinc-200'
                }`}
                style={CHECKERBOARD_STYLE}
              >
                {distribution.map(({ entry, pct }) => (
                  <button
                    key={`dist-${entry.hex}`}
                    type="button"
                    onClick={() => void handleCopy(getFormatted(entry))}
                    title={`${getFormatted(entry)} (${pct}%) — click to copy`}
                    style={{
                      width: `${pct}%`,
                      backgroundColor: entry.rgb,
                    }}
                    className="h-full border-r border-black/15 transition hover:opacity-90 last:border-r-0"
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px]">
                {distribution.slice(0, 4).map(({ entry, pct }) => (
                  <button
                    key={`legend-${entry.hex}`}
                    type="button"
                    onClick={() => void handleCopy(getFormatted(entry))}
                    className={`inline-flex items-center gap-1.5 transition hover:underline ${muted}`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-sm border border-white/20"
                      style={{ backgroundColor: entry.rgb }}
                    />
                    <span>{entry.hex.toLowerCase()}</span>
                    <span className="opacity-70">{pct}%</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 2-column full-bleed Swatch Cards */}
          <section className="space-y-2">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="font-medium">Palette</span>
              <span className={`font-mono text-[10px] ${muted}`}>
                {data.colors.length} unique · {data.scannedElements} elements
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {data.colors.map((entry) => {
                const value = getFormatted(entry);
                const overlayColor = getReadableOverlayText(entry.hex, isDark);
                const isJustCopied = copied === value;
                return (
                  <button
                    key={entry.hex}
                    type="button"
                    data-testid="wis-color-item"
                    onClick={() => void handleCopy(value)}
                    title={`Click to copy ${value} (${entry.sampleSelectors.join(', ')})`}
                    className={`group flex flex-col overflow-hidden rounded-xl border text-left transition ${
                      isDark
                        ? 'border-white/10 bg-zinc-900/70 hover:border-violet-400/50'
                        : 'border-zinc-200 bg-white hover:border-violet-400'
                    }`}
                  >
                    <div className="relative h-12 w-full" style={CHECKERBOARD_STYLE}>
                      <div
                        className="flex h-full w-full items-end px-2.5 pb-1.5"
                        style={{ backgroundColor: entry.rgb }}
                      >
                        <span
                          className="truncate font-mono text-[11px] font-semibold tracking-tight"
                          style={{ color: overlayColor }}
                        >
                          {isJustCopied ? 'Copied!' : value}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[10px]">
                      <span className={`truncate ${muted}`}>
                        {entry.count} {entry.count === 1 ? 'use' : 'uses'}
                      </span>
                      <span className={`truncate text-[9.5px] opacity-75 ${muted}`}>
                        {entry.roles[0] ?? 'color'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Text contrast quick check */}
          {contrastPairs.length > 0 && (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="font-medium">Text contrast</span>
                <span
                  className={`font-mono text-[10px] ${
                    failingContrastCount > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {failingContrastCount > 0
                    ? `${failingContrastCount} of ${contrastPairs.length} fail`
                    : `All ${contrastPairs.length} pass`}
                </span>
              </div>
              <div className="space-y-1.5">
                {(showAllContrast ? contrastPairs : contrastPairs.slice(0, 5)).map((pair) => (
                  <button
                    key={`contrast-${pair.fg.hex}-${pair.bg.hex}`}
                    type="button"
                    onClick={() => void handleCopy(getFormatted(pair.fg))}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition ${
                      isDark
                        ? 'border-white/10 bg-zinc-900/50 hover:border-white/20'
                        : 'border-zinc-200 bg-zinc-50 hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/15 text-[11px] font-bold"
                        style={{ backgroundColor: pair.bg.rgb, color: pair.fg.rgb }}
                      >
                        Aa
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] font-semibold">
                          {pair.fg.hex.toLowerCase()}
                        </div>
                        <div className={`truncate font-mono text-[9.5px] ${muted}`}>
                          on {pair.bg.hex.toLowerCase()} · {pair.fg.count}{' '}
                          {pair.fg.count === 1 ? 'use' : 'uses'}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-[11px] font-semibold">
                        {pair.ratio.toFixed(1)}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                          pair.level === 'Fails'
                            ? isDark
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-rose-100 text-rose-700'
                            : isDark
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {pair.level}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              {contrastPairs.length > 5 && (
                <button
                  type="button"
                  onClick={() => setShowAllContrast((prev) => !prev)}
                  className={`rounded-full border px-2.5 py-1 text-[10px] ${btn}`}
                >
                  {showAllContrast ? 'Show fewer' : `Show all ${contrastPairs.length}`}
                </button>
              )}
            </section>
          )}

          {/* Gradients */}
          {data.gradients.length > 0 && (
            <details
              className={`rounded-xl border px-2.5 py-2 ${
                isDark ? 'border-white/10 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50'
              }`}
            >
              <summary className="cursor-pointer text-[10.5px] font-medium">
                Gradients ({data.gradients.length})
              </summary>
              <div className="mt-2 space-y-1.5">
                {data.gradients.map((grad) => (
                  <button
                    key={grad.value}
                    type="button"
                    onClick={() => void handleCopy(grad.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left ${btn}`}
                  >
                    <span
                      className="h-4 w-7 shrink-0 rounded border border-white/20"
                      style={{ backgroundImage: grad.value }}
                    />
                    <span className="min-w-0 flex-1 truncate font-mono text-[9.5px]">
                      {grad.value}
                    </span>
                    <span className={`font-mono text-[9.5px] ${muted}`}>×{grad.count}</span>
                  </button>
                ))}
              </div>
            </details>
          )}

          {/* CSS Custom Properties */}
          {data.customProperties.length > 0 && (
            <details
              className={`rounded-xl border px-2.5 py-2 ${
                isDark ? 'border-white/10 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50'
              }`}
            >
              <summary className="cursor-pointer text-[10.5px] font-medium">
                CSS Custom Properties ({data.customProperties.length})
              </summary>
              <div className="mt-2 space-y-1">
                {data.customProperties.slice(0, 40).map((prop) => (
                  <button
                    key={`${prop.scope}-${prop.name}`}
                    type="button"
                    onClick={() => void handleCopy(`var(${prop.name})`)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1 text-left font-mono text-[9.5px] ${btn}`}
                  >
                    <span className="truncate text-violet-400">{prop.name}</span>
                    <span className="flex items-center gap-1.5 truncate">
                      {prop.resolvedHex && (
                        <span
                          className="h-3 w-3 shrink-0 rounded border border-white/20"
                          style={{ backgroundColor: prop.resolvedHex }}
                        />
                      )}
                      {prop.value}
                    </span>
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
