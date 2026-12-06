import type { ColorEntry, ColorExtractionResult } from '@wis/shared-types';
import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { copyText } from '../../utils/clipboard.js';

interface ColorsPanelProps {
  readonly data: ColorExtractionResult | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
}

type CopyMode = 'hex' | 'rgb' | 'hsl';

export function ColorsPanel({ data, isDark, onRescan }: ColorsPanelProps) {
  const [format, setFormat] = useState<CopyMode>('hex');
  const [copied, setCopied] = useState<string | null>(null);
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

  const getFormatted = (entry: ColorEntry): string => entry[format];

  const handleCopy = async (value: string) => {
    if (await copyText(value, panelRef.current?.getRootNode())) {
      setCopied(value);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopied(null), 1500);
    }
  };

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-colors"
      className={`mt-2 rounded-lg border p-2.5 text-[11px] ${surface}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(['hex', 'rgb', 'hsl'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              data-testid={`wis-color-fmt-${fmt}`}
              onClick={() => setFormat(fmt)}
              className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase ${
                format === fmt ? 'border-violet-500/70 bg-violet-500/20 text-violet-300' : btn
              }`}
            >
              {fmt}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {copied && <span className="text-[10px] text-emerald-400">Copied {copied}</span>}
          <button
            type="button"
            data-testid="wis-colors-rescan"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${btn}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
          </button>
        </div>
      </div>

      {!data ? (
        <p className={muted}>Scanning colors...</p>
      ) : (
        <div className="max-h-[260px] space-y-2.5 overflow-y-auto pr-1">
          {data.limitations.length > 0 && (
            <div className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300">
              {data.limitations.join(' ')}
            </div>
          )}

          <div>
            <div className={`mb-1 text-[10px] font-semibold ${muted}`}>
              Colors ({data.colors.length} unique across {data.scannedElements} elements)
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {data.colors.map((entry) => {
                const value = getFormatted(entry);
                return (
                  <button
                    key={entry.hex}
                    type="button"
                    data-testid="wis-color-item"
                    onClick={() => void handleCopy(value)}
                    title={`Click to copy ${value} (${entry.sampleSelectors.join(', ')})`}
                    className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-left ${btn}`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-4 w-4 shrink-0 rounded border border-white/20"
                        style={{ backgroundColor: entry.rgb }}
                      />
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[10px]">{value}</div>
                        <div className={`text-[9px] ${muted}`}>{entry.roles.join(' · ')}</div>
                      </div>
                    </div>
                    <span className={`shrink-0 font-mono text-[9.5px] ${muted}`}>
                      ×{entry.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {data.gradients.length > 0 && (
            <div>
              <div className={`mb-1 text-[10px] font-semibold ${muted}`}>
                Gradients ({data.gradients.length})
              </div>
              <div className="space-y-1">
                {data.gradients.map((grad) => (
                  <button
                    key={grad.value}
                    type="button"
                    onClick={() => void handleCopy(grad.value)}
                    className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left ${btn}`}
                  >
                    <span
                      className="h-4 w-6 shrink-0 rounded border border-white/20"
                      style={{ backgroundImage: grad.value }}
                    />
                    <span className="min-w-0 flex-1 truncate font-mono text-[9.5px]">
                      {grad.value}
                    </span>
                    <span className={`text-[9.5px] ${muted}`}>×{grad.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {data.customProperties.length > 0 && (
            <div>
              <div className={`mb-1 text-[10px] font-semibold ${muted}`}>
                CSS Custom Properties ({data.customProperties.length})
              </div>
              <div className="space-y-1">
                {data.customProperties.slice(0, 40).map((prop) => (
                  <button
                    key={`${prop.scope}-${prop.name}`}
                    type="button"
                    onClick={() => void handleCopy(`var(${prop.name})`)}
                    className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left font-mono text-[9.5px] ${btn}`}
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
            </div>
          )}
        </div>
      )}
    </div>
  );
}
