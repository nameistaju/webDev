import type { TypographyExtractionResult } from '@wis/shared-types';
import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { copyText } from '../../utils/clipboard.js';

interface TypographyPanelProps {
  readonly data: TypographyExtractionResult | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
}

export function TypographyPanel({ data, isDark, onRescan }: TypographyPanelProps) {
  const [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const surface = isDark ? 'border-zinc-800 bg-zinc-900/80' : 'border-zinc-200 bg-zinc-50';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/50'
    : 'border-zinc-300 bg-white text-zinc-800 hover:border-violet-500/60';

  const copyCss = async (text: string) => {
    if (await copyText(text, panelRef.current?.getRootNode())) {
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-fonts"
      className={`mt-2 rounded-lg border p-2.5 text-[11px] ${surface}`}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">
          Typography ({data?.combinations.length ?? 0} combinations)
        </span>
        <div className="flex items-center gap-2">
          {copied && <span className="text-[10px] text-emerald-400">Copied CSS</span>}
          <button
            type="button"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>
      </div>

      {!data ? (
        <p className={muted}>Scanning typography...</p>
      ) : (
        <div className="max-h-[260px] space-y-2 overflow-y-auto pr-1">
          {data.families.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {data.families.map((fam) => (
                <span
                  key={fam.family}
                  className="rounded-full border border-violet-500/35 bg-violet-500/10 px-2 py-0.5 text-[9.5px] text-violet-300"
                >
                  {fam.family} ({fam.count})
                </span>
              ))}
            </div>
          )}

          {data.combinations.map((combo) => (
            <div
              key={combo.key}
              data-testid="wis-font-combo"
              className="rounded border border-zinc-700/50 p-2 text-[10px]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-3 w-3 shrink-0 rounded border border-white/20"
                    style={{ backgroundColor: combo.colorCss }}
                  />
                  <span className="truncate font-semibold">{combo.fontFamily}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className={muted}>
                    {combo.sampleTags.join(', ')} · ×{combo.count}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyCss(
                        `font-family: ${combo.fontFamily};\nfont-size: ${combo.fontSize};\nfont-weight: ${combo.fontWeight};\nline-height: ${combo.lineHeight};\nletter-spacing: ${combo.letterSpacing};\ncolor: ${combo.colorHex};`,
                      )
                    }
                    className={`rounded border px-1.5 py-0.5 text-[9px] ${btn}`}
                  >
                    Copy
                  </button>
                </div>
              </div>
              <div
                className={`mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[9.5px] ${muted}`}
              >
                <span>size: {combo.fontSize}</span>
                <span>weight: {combo.fontWeight}</span>
                <span>lh: {combo.lineHeight}</span>
                <span>ls: {combo.letterSpacing}</span>
                <span>align: {combo.textAlign}</span>
                <span>transform: {combo.textTransform}</span>
                <span>decor: {combo.textDecoration}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
