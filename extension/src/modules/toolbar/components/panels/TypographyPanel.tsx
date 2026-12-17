import type { TypographyExtractionResult } from '@wis/shared-types';
import { Check, Copy, RefreshCw, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

interface TypographyPanelProps {
  readonly data: TypographyExtractionResult | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
}

const DEFAULT_PREVIEW_TEXT = 'The quick brown fox jumps over the lazy dog';

function primaryFamilyName(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? fontFamily;
  return first.trim().replace(/^["']|["']$/g, '');
}

export function TypographyPanel({ data, isDark, onRescan }: TypographyPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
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

  const copyCss = async (id: string, text: string) => {
    if (await copyText(text, panelRef.current?.getRootNode())) {
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const specimenText = previewText.trim() || DEFAULT_PREVIEW_TEXT;

  const familySpecimens = useMemo(() => {
    if (!data) return [];
    const byFamily = new Map<
      string,
      {
        family: string;
        rawStack: string;
        count: number;
        weights: Set<string>;
        sizes: Set<string>;
      }
    >();

    for (const fam of data.families) {
      const name = primaryFamilyName(fam.family);
      const existing = byFamily.get(name);
      if (existing) {
        existing.count += fam.count;
      } else {
        byFamily.set(name, {
          family: name,
          rawStack: fam.family,
          count: fam.count,
          weights: new Set(),
          sizes: new Set(),
        });
      }
    }

    for (const combo of data.combinations) {
      const name = primaryFamilyName(combo.fontFamily);
      const entry = byFamily.get(name) ?? {
        family: name,
        rawStack: combo.fontFamily,
        count: combo.count,
        weights: new Set<string>(),
        sizes: new Set<string>(),
      };
      entry.weights.add(combo.fontWeight);
      entry.sizes.add(combo.fontSize);
      byFamily.set(name, entry);
    }

    return Array.from(byFamily.values())
      .filter((item) => !normalizedQuery || item.family.toLowerCase().includes(normalizedQuery))
      .sort((a, b) => b.count - a.count);
  }, [data, normalizedQuery]);

  const filteredCombinations = useMemo(() => {
    if (!data) return [];
    if (!normalizedQuery) return data.combinations;
    return data.combinations.filter(
      (combo) =>
        combo.fontFamily.toLowerCase().includes(normalizedQuery) ||
        combo.sampleTags.some((t) => t.toLowerCase().includes(normalizedQuery)) ||
        combo.fontSize.toLowerCase().includes(normalizedQuery),
    );
  }, [data, normalizedQuery]);

  const inputClass = isDark
    ? 'w-full rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder-zinc-500 outline-none focus:border-violet-400/60'
    : 'w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-900 placeholder-zinc-400 outline-none focus:border-violet-500';

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-fonts"
      className="flex min-h-0 flex-1 flex-col gap-3 text-[11px]"
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <span className={`text-[10.5px] ${muted}`}>
          {data
            ? `${data.families.length} ${data.families.length === 1 ? 'family' : 'families'} · ${data.combinations.length} styles`
            : 'Scanning typography...'}
        </span>
        <div className="flex items-center gap-2">
          {copiedId && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-400">
              <Check className="h-3 w-3" aria-hidden="true" /> Copied CSS
            </span>
          )}
          <button
            type="button"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] ${btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>
      </div>

      {/* Live specimen input + filter */}
      <div className="space-y-1.5">
        <input
          type="text"
          value={previewText}
          onChange={(e) => setPreviewText(e.target.value)}
          placeholder="Type to preview..."
          aria-label="Live font preview text"
          className={inputClass}
        />
        <div className="relative">
          <Search
            className={`pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${muted}`}
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter fonts..."
            aria-label="Filter fonts"
            className={`${inputClass} pl-8`}
          />
        </div>
      </div>

      {!data ? (
        <p className={muted}>Scanning typography...</p>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {/* Large Family Specimen Cards */}
          {familySpecimens.length > 0 && (
            <section className="space-y-2">
              {familySpecimens.map((fam) => {
                const weights = Array.from(fam.weights).sort(
                  (a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10),
                );
                const sizes = Array.from(fam.sizes)
                  .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))
                  .slice(0, 6);
                const famId = `fam-${fam.family}`;

                return (
                  <div
                    key={famId}
                    className={`rounded-xl border p-3 transition ${
                      isDark ? 'border-white/10 bg-zinc-900/60' : 'border-zinc-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold">{fam.family}</div>
                        <div className={`text-[10px] ${muted}`}>
                          {fam.count} {fam.count === 1 ? 'element' : 'elements'}
                          {sizes.length > 0 ? ` · ${sizes.join(', ')}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyCss(famId, `font-family: ${fam.rawStack};`)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9.5px] ${btn}`}
                      >
                        <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                        {copiedId === famId ? 'Copied' : 'Copy'}
                      </button>
                    </div>

                    <div
                      className="mt-2.5 truncate text-[17px] leading-snug tracking-tight"
                      style={{ fontFamily: fam.rawStack }}
                    >
                      {specimenText}
                    </div>

                    {weights.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {weights.map((w) => (
                          <span
                            key={`${famId}-w-${w}`}
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[9.5px] ${
                              isDark
                                ? 'bg-white/5 text-zinc-300 ring-1 ring-white/10'
                                : 'bg-zinc-100 text-zinc-700 ring-1 ring-zinc-200'
                            }`}
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {/* Observed Type Styles */}
          <section className="space-y-1.5">
            <div className={`text-[10.5px] font-medium ${muted}`}>
              Observed styles ({filteredCombinations.length})
            </div>
            {filteredCombinations.map((combo) => {
              const px = Number.parseFloat(combo.fontSize);
              const clampedSize = Number.isFinite(px) ? Math.min(Math.max(px, 12), 22) : 14;
              return (
                <div
                  key={combo.key}
                  data-testid="wis-font-combo"
                  className={`rounded-xl border p-2.5 text-[10px] ${
                    isDark ? 'border-white/10 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-sm border border-white/20"
                        style={{ backgroundColor: combo.colorCss }}
                      />
                      <span className="truncate font-semibold">
                        {primaryFamilyName(combo.fontFamily)}
                      </span>
                      <span className={`shrink-0 font-mono text-[9.5px] ${muted}`}>
                        {combo.sampleTags.slice(0, 3).join(', ')} · ×{combo.count}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void copyCss(
                          combo.key,
                          `font-family: ${combo.fontFamily};\nfont-size: ${combo.fontSize};\nfont-weight: ${combo.fontWeight};\nline-height: ${combo.lineHeight};\nletter-spacing: ${combo.letterSpacing};\ncolor: ${combo.colorHex};`,
                        )
                      }
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] ${btn}`}
                    >
                      {copiedId === combo.key ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div
                    className="mt-1.5 truncate"
                    style={{
                      fontFamily: combo.fontFamily,
                      fontWeight: combo.fontWeight,
                      fontSize: `${clampedSize}px`,
                      lineHeight: 1.3,
                    }}
                  >
                    {specimenText}
                  </div>

                  <div
                    className={`mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[9.5px] ${muted}`}
                  >
                    <span>{combo.fontSize}</span>
                    <span>w{combo.fontWeight}</span>
                    <span>lh {combo.lineHeight}</span>
                    {combo.letterSpacing !== 'normal' && combo.letterSpacing !== '0px' && (
                      <span>ls {combo.letterSpacing}</span>
                    )}
                    <span>{combo.colorHex}</span>
                  </div>
                </div>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
