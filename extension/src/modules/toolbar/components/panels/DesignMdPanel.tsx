import type { DesignSystemScanProgress, DesignSystemSnapshot } from '@wis/shared-types';
import { Check, Code2, Copy, Download, Eye, Layers, RefreshCw, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { generateDesignMarkdown } from '../../../design-system-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

interface DesignMdPanelProps {
  readonly data: DesignSystemSnapshot | null;
  readonly progress: DesignSystemScanProgress | null;
  readonly isScanning: boolean;
  readonly error: string | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
  readonly onCancelScan: () => void;
  readonly onDownloadMarkdown: (snapshot: DesignSystemSnapshot, markdown: string) => boolean;
  readonly onOpenDesignSystem: () => void;
}

export function DesignMdPanel({
  data,
  progress,
  isScanning,
  error,
  isDark,
  onRescan,
  onCancelScan,
  onDownloadMarkdown,
  onOpenDesignSystem,
}: DesignMdPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [viewMode, setViewMode] = useState<'preview' | 'raw'>('preview');
  const [banner, setBanner] = useState<{ readonly ok: boolean; readonly text: string } | null>(
    null,
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const markdown = useMemo(() => (data ? generateDesignMarkdown(data) : ''), [data]);

  const flashBanner = (ok: boolean, text: string) => {
    setBanner({ ok, text });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setBanner(null), 2600);
  };

  const handleCopyMarkdown = async () => {
    if (!markdown) return;
    const ok = await copyText(markdown, rootRef.current?.getRootNode());
    flashBanner(ok, ok ? 'Copied Design MD to clipboard' : 'Clipboard access blocked');
  };

  const handleDownload = () => {
    if (!data || !markdown) return;
    const ok = onDownloadMarkdown(data, markdown);
    flashBanner(ok, ok ? 'Downloaded Design System .md' : 'Markdown download unavailable');
  };

  return (
    <div
      ref={rootRef}
      data-testid="wis-panel-design-md"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="wis-md-summary"
            className={`text-[10.5px] font-medium ${tokens.textSecondary}`}
          >
            {isScanning && progress
              ? `Generating docs (${progress.scannedNodes}/${progress.totalNodes} nodes)...`
              : data
                ? `${markdown.split('\n').length} lines · 10 sections · ${data.scannedNodes} nodes`
                : 'Ready to generate Design MD'}
          </span>

          {isScanning ? (
            <button
              type="button"
              data-testid="wis-md-cancel"
              onClick={onCancelScan}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.bannerWarning}`}
            >
              <XCircle className="h-3 w-3" aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              data-testid="wis-md-rescan"
              onClick={onRescan}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded border border-zinc-500/30 p-0.5">
            <button
              type="button"
              data-testid="wis-md-view-preview"
              aria-pressed={viewMode === 'preview'}
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] ${
                viewMode === 'preview' ? tokens.pillActive : tokens.textMuted
              }`}
            >
              <Eye className="h-3 w-3" aria-hidden="true" /> Preview
            </button>
            <button
              type="button"
              data-testid="wis-md-view-raw"
              aria-pressed={viewMode === 'raw'}
              onClick={() => setViewMode('raw')}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] ${
                viewMode === 'raw' ? tokens.pillActive : tokens.textMuted
              }`}
            >
              <Code2 className="h-3 w-3" aria-hidden="true" /> Raw MD
            </button>
          </div>

          <button
            type="button"
            data-testid="wis-md-open-ds"
            onClick={onOpenDesignSystem}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <Layers className="h-3 w-3" aria-hidden="true" /> Tokens UI
          </button>

          <button
            type="button"
            data-testid="wis-md-copy"
            disabled={!markdown}
            onClick={() => void handleCopyMarkdown()}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <Copy className="h-3 w-3" aria-hidden="true" /> Copy MD
          </button>

          <button
            type="button"
            data-testid="wis-md-download"
            disabled={!markdown}
            onClick={handleDownload}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-semibold transition ${tokens.btnPrimary}`}
          >
            <Download className="h-3 w-3" aria-hidden="true" /> Download .md
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          data-testid="wis-md-banner"
          className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[10px] ${
            banner.ok ? tokens.bannerSuccess : tokens.bannerWarning
          }`}
        >
          {banner.ok && <Check className="h-3 w-3" aria-hidden="true" />}
          {banner.text}
        </div>
      )}

      {error && (
        <div
          data-testid="wis-md-error"
          className={`rounded border px-2.5 py-1.5 text-[10px] ${tokens.bannerError}`}
        >
          {error}
        </div>
      )}

      {/* Markdown Content */}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {isScanning && !data ? (
          <div
            data-testid="wis-md-loading"
            className={`rounded-lg border p-4 text-center text-[11px] ${tokens.subtleSurface}`}
          >
            Scanning page design system and compiling Markdown specification...
          </div>
        ) : !data ? (
          <div
            data-testid="wis-md-empty"
            className={`rounded-lg border p-4 text-center text-[11px] ${tokens.subtleSurface} ${tokens.textMuted}`}
          >
            Click Rescan to generate Design MD documentation.
          </div>
        ) : viewMode === 'raw' ? (
          <pre
            data-testid="wis-md-raw-code"
            className={`overflow-x-auto whitespace-pre-wrap rounded-lg border p-3 font-mono text-[10px] leading-relaxed select-text ${tokens.cardSurface}`}
          >
            {markdown}
          </pre>
        ) : (
          <div
            data-testid="wis-md-preview"
            className={`space-y-2 rounded-lg border p-3 text-[10.5px] leading-relaxed ${tokens.cardSurface}`}
          >
            {data.limitations.length > 0 && (
              <div className={`rounded border px-2 py-1 text-[10px] ${tokens.bannerWarning}`}>
                <strong>Incomplete extraction warning:</strong> {data.limitations.join(' ')}
              </div>
            )}
            {markdown.split('\n').map((line, idx) => {
              if (line.startsWith('# ')) {
                return (
                  <h2 key={idx} className="text-sm font-bold text-violet-400">
                    {line.slice(2)}
                  </h2>
                );
              }
              if (line.startsWith('## ')) {
                return (
                  <h3
                    key={idx}
                    className={`mt-2 border-b pb-0.5 text-xs font-semibold ${tokens.divider}`}
                  >
                    {line.slice(3)}
                  </h3>
                );
              }
              if (line.startsWith('### ')) {
                return (
                  <h4 key={idx} className="mt-1 text-[11px] font-semibold">
                    {line.slice(4)}
                  </h4>
                );
              }
              if (line.startsWith('> ')) {
                return (
                  <blockquote
                    key={idx}
                    className={`border-l-2 border-violet-500 pl-2 text-[10px] ${tokens.textSecondary}`}
                  >
                    {line.slice(2)}
                  </blockquote>
                );
              }
              if (line.startsWith('|')) {
                return (
                  <div key={idx} className="overflow-x-auto font-mono text-[9.5px] whitespace-pre">
                    {line}
                  </div>
                );
              }
              if (line.startsWith('- ') || line.startsWith('  - ') || /^\s*\d+\.\s/.test(line)) {
                return (
                  <div key={idx} className="pl-2 font-mono text-[10px]">
                    {line}
                  </div>
                );
              }
              if (!line.trim()) {
                return <div key={idx} className="h-1" />;
              }
              return (
                <p key={idx} className={tokens.textSecondary}>
                  {line}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
