import type {
  AiInterpretationResult,
  DesignMdMatchResult,
  DesignMdReferenceDoc,
  DesignSystemScanProgress,
  DesignSystemSnapshot,
} from '@wis/shared-types';
import {
  DESIGN_MD_LICENSE,
  DESIGN_MD_REPO,
  buildEnhancedDesignMarkdown,
  matchDesignMdReferences,
} from '@wis/shared-utils';
import {
  BookOpen,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Layers,
  RefreshCw,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  generateDesignMarkdown,
  generateRebuildPrompt,
} from '../../../design-system-engine/index.js';
import { translatePlainEnglishToPrompt } from '../../../semantic-vocabulary/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

function splitYamlFrontmatter(md: string): { readonly yaml: string | null; readonly body: string } {
  if (!md.startsWith('---\n')) return { yaml: null, body: md };
  const endIdx = md.indexOf('\n---\n', 4);
  if (endIdx === -1) return { yaml: null, body: md };
  return {
    yaml: md.slice(4, endIdx),
    body: md.slice(endIdx + 5).replace(/^\n+/, ''),
  };
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-current">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-violet-500/15 px-1 py-0.5 font-mono text-[9.5px] text-violet-300"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = match.index + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

interface DesignMdPanelProps {
  readonly data: DesignSystemSnapshot | null;
  readonly progress: DesignSystemScanProgress | null;
  readonly isScanning: boolean;
  readonly error: string | null;
  readonly isDark: boolean;
  readonly aiInterpretation?: AiInterpretationResult | null;
  readonly onRescan: () => void;
  readonly onCancelScan: () => void;
  readonly onDownloadMarkdown: (snapshot: DesignSystemSnapshot, markdown: string) => boolean;
  readonly onOpenDesignSystem: () => void;
  readonly onFetchReferenceDoc?: (id: string) => Promise<DesignMdReferenceDoc | null>;
}

export function DesignMdPanel({
  data,
  progress,
  isScanning,
  error,
  isDark,
  aiInterpretation = null,
  onRescan,
  onCancelScan,
  onDownloadMarkdown,
  onOpenDesignSystem,
  onFetchReferenceDoc,
}: DesignMdPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [viewMode, setViewMode] = useState<'preview' | 'raw' | 'prompt' | 'references'>('preview');
  const [intentQuery, setIntentQuery] = useState('');
  const [excludedRefIds, setExcludedRefIds] = useState<readonly string[]>([]);
  const [includeReferencesInMd, setIncludeReferencesInMd] = useState(true);
  const [previewedRef, setPreviewedRef] = useState<{
    readonly match: DesignMdMatchResult;
    readonly doc: DesignMdReferenceDoc | null;
  } | null>(null);
  const [loadingRefId, setLoadingRefId] = useState<string | null>(null);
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

  const observedColors = useMemo(
    () => (data ? data.colors.tokens.slice(0, 12).map((c) => c.hex) : []),
    [data],
  );
  const observedFonts = useMemo(
    () => (data ? data.typography.families.map((f) => f.family) : []),
    [data],
  );

  const allMatches = useMemo(() => {
    if (!data) return [];
    return matchDesignMdReferences({
      colors: observedColors,
      fonts: observedFonts,
      hasGrid: data.spacingLayout.gridPatterns.length > 0,
      hasFlex: data.spacingLayout.flexPatterns.length > 0,
      isDarkSurface: observedColors.some((c) => /^#0[0-9a-f]|^#1[0-9a-f]/i.test(c)),
    });
  }, [data, observedColors, observedFonts]);

  const activeMatches = useMemo(
    () => allMatches.filter((m) => !excludedRefIds.includes(m.reference.id)),
    [allMatches, excludedRefIds],
  );

  const markdown = useMemo(() => {
    if (!data) return '';
    const base = generateDesignMarkdown(
      data,
      typeof document !== 'undefined' ? document : undefined,
    );
    if (!includeReferencesInMd && !aiInterpretation) return base;
    return buildEnhancedDesignMarkdown({
      baseDesignMarkdown: base,
      snapshot: data,
      aiInterpretation,
      referenceMatches: includeReferencesInMd ? activeMatches : [],
    });
  }, [activeMatches, aiInterpretation, data, includeReferencesInMd]);

  const handleOpenReference = async (match: DesignMdMatchResult) => {
    setLoadingRefId(match.reference.id);
    try {
      const doc = onFetchReferenceDoc ? await onFetchReferenceDoc(match.reference.id) : null;
      setPreviewedRef({ match, doc });
    } catch {
      setPreviewedRef({ match, doc: null });
    } finally {
      setLoadingRefId(null);
    }
  };

  const toggleExcludeRef = (id: string) => {
    setExcludedRefIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const flashBanner = (ok: boolean, text: string) => {
    setBanner({ ok, text });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setBanner(null), 2600);
  };

  const parsedPreview = useMemo(() => splitYamlFrontmatter(markdown), [markdown]);

  const rebuildPrompt = useMemo(() => {
    if (!data) return '';
    return generateRebuildPrompt(data, typeof document !== 'undefined' ? document : undefined);
  }, [data]);

  const translatedIntent = useMemo(() => {
    if (!data || !intentQuery.trim()) return null;
    return translatePlainEnglishToPrompt(intentQuery, {
      domain: data.pageDomain,
      colors: observedColors.slice(0, 4),
      fonts: observedFonts.slice(0, 2),
    });
  }, [data, intentQuery, observedColors, observedFonts]);

  const handleCopyRebuildPrompt = async () => {
    if (!rebuildPrompt) return;
    const ok = await copyText(rebuildPrompt, rootRef.current?.getRootNode());
    flashBanner(ok, ok ? 'Copied AI Rebuild Prompt to clipboard' : 'Clipboard access blocked');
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
                ? `${markdown.split('\n').length} lines · 12 sections + YAML · ${data.scannedNodes} nodes`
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
            <button
              type="button"
              data-testid="wis-md-view-prompt"
              aria-pressed={viewMode === 'prompt'}
              onClick={() => setViewMode('prompt')}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] ${
                viewMode === 'prompt' ? tokens.pillActive : tokens.textMuted
              }`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" /> Prompt
            </button>
            <button
              type="button"
              data-testid="wis-md-view-references"
              aria-pressed={viewMode === 'references'}
              onClick={() => setViewMode('references')}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] ${
                viewMode === 'references' ? tokens.pillActive : tokens.textMuted
              }`}
            >
              <BookOpen className="h-3 w-3" aria-hidden="true" /> Refs ({activeMatches.length})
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
            data-testid="wis-md-copy-prompt"
            disabled={!rebuildPrompt}
            onClick={() => void handleCopyRebuildPrompt()}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10px] font-semibold transition ${tokens.btnPrimary}`}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" /> Copy Rebuild Prompt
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
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <Download className="h-3 w-3" aria-hidden="true" /> .md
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
        ) : viewMode === 'references' ? (
          <div data-testid="wis-md-references" className="space-y-2">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 ${tokens.cardSurface}`}
            >
              <div className="space-y-0.5">
                <div className="font-semibold">
                  Design-MD Reference Matches ({activeMatches.length} active)
                </div>
                <div className={`text-[9.5px] ${tokens.textMuted}`}>
                  Source: {DESIGN_MD_REPO} ({DESIGN_MD_LICENSE}). References are comparative only
                  and never override browser-observed tokens.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="flex cursor-pointer items-center gap-1 text-[10px]">
                  <input
                    type="checkbox"
                    checked={includeReferencesInMd}
                    onChange={(e) => setIncludeReferencesInMd(e.target.checked)}
                    className="accent-violet-500"
                  />
                  <span>Include in DESIGN.md</span>
                </label>
                <button
                  type="button"
                  data-testid="wis-md-regenerate-enhanced"
                  onClick={() => {
                    setIncludeReferencesInMd(true);
                    setViewMode('preview');
                    flashBanner(
                      true,
                      `Regenerated enhanced DESIGN.md with ${activeMatches.length} reference(s).`,
                    );
                  }}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium ${tokens.btnPrimary}`}
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" /> Regenerate Enhanced MD
                </button>
              </div>
            </div>

            {allMatches.map((m) => {
              const excluded = excludedRefIds.includes(m.reference.id);
              return (
                <div
                  key={m.reference.id}
                  data-testid={`wis-md-ref-${m.reference.id}`}
                  className={`space-y-1 rounded-lg border p-2.5 ${tokens.cardSurface} ${excluded ? 'opacity-55' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold">{m.reference.brand}</span>
                      <code className={`text-[9.5px] ${tokens.textMuted}`}>
                        {m.reference.domain}
                      </code>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[9px] capitalize ${tokens.badgeAccent}`}
                      >
                        {m.confidence} · {m.score}/100
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`wis-md-ref-preview-${m.reference.id}`}
                        disabled={loadingRefId === m.reference.id}
                        onClick={() => void handleOpenReference(m)}
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {loadingRefId === m.reference.id ? 'Loading…' : 'Preview & Compare'}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid={`wis-md-ref-exclude-${m.reference.id}`}
                        onClick={() => toggleExcludeRef(m.reference.id)}
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                      >
                        {excluded ? (
                          <>
                            <RotateCcw className="h-3 w-3" aria-hidden="true" /> Include
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" aria-hidden="true" /> Exclude
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className={`text-[10px] ${tokens.textSecondary}`}>{m.explanation}</p>
                  {m.differences.length > 0 && (
                    <div className={`text-[9.5px] ${tokens.textMuted}`}>
                      <strong>Differences vs Observed:</strong> {m.differences.join('; ')}
                    </div>
                  )}
                </div>
              );
            })}

            {previewedRef && (
              <div
                data-testid="wis-md-ref-compare-drawer"
                className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.subtleSurface}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold">
                    Reference Comparison: {previewedRef.match.reference.brand} vs Observed Page
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewedRef(null)}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 text-[10px] sm:grid-cols-2">
                  <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                    <div className="font-semibold text-violet-400">
                      Observed Page [Authoritative]
                    </div>
                    <div>Colors: {observedColors.slice(0, 6).join(', ') || 'None'}</div>
                    <div>Fonts: {observedFonts.slice(0, 4).join(', ') || 'Default'}</div>
                  </div>
                  <div className={`rounded border p-2 ${tokens.cardSurface}`}>
                    <div className="font-semibold">
                      {previewedRef.match.reference.brand} [Reference-derived · CC BY 4.0]
                    </div>
                    <div>Colors: {previewedRef.match.reference.primaryColors.join(', ')}</div>
                    <div>Fonts: {previewedRef.match.reference.fontFamilies.join(', ')}</div>
                  </div>
                </div>
                {previewedRef.doc && (
                  <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded border p-2 font-mono text-[9.5px]">
                    {previewedRef.doc.markdown}
                  </pre>
                )}
              </div>
            )}
          </div>
        ) : viewMode === 'prompt' ? (
          <div data-testid="wis-md-prompt-view" className="space-y-2.5">
            {/* Plain-English Intent -> Semantic Anchor Pro Prompt */}
            <div
              className={`space-y-1.5 rounded-xl border p-2.5 ${
                isDark ? 'border-white/10 bg-zinc-900/55' : 'border-zinc-200 bg-zinc-50'
              }`}
            >
              <div className="flex items-center justify-between text-[10px]">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Sparkles className="h-3 w-3 text-violet-400" aria-hidden="true" />
                  Translate Plain English → Pro Prompt
                </span>
                <span className={tokens.textMuted}>Grounded in measured tokens</span>
              </div>
              <input
                type="text"
                data-testid="wis-md-intent-input"
                value={intentQuery}
                onChange={(e) => setIntentQuery(e.target.value)}
                placeholder='e.g. "make cards less flat", "easier to tap on mobile", "add loading state"'
                className={`w-full rounded-lg border px-2.5 py-1.5 text-[10.5px] outline-none ${tokens.input}`}
              />
              {translatedIntent && (
                <div className="space-y-1.5 pt-0.5">
                  {translatedIntent.matches.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {translatedIntent.matches.slice(0, 3).map((m) => (
                        <span
                          key={m.entry.id}
                          className={`rounded-full px-2 py-0.5 text-[9.5px] font-medium ${tokens.badgeAccent}`}
                        >
                          {m.entry.term}
                        </span>
                      ))}
                    </div>
                  )}
                  <div
                    data-testid="wis-md-translated-prompt"
                    className={`rounded-lg border p-2 font-mono text-[10px] leading-relaxed ${tokens.cardSurface}`}
                  >
                    {translatedIntent.proPrompt}
                  </div>
                  <button
                    type="button"
                    data-testid="wis-md-copy-translated"
                    onClick={() =>
                      void copyText(
                        translatedIntent.proPrompt,
                        rootRef.current?.getRootNode(),
                      ).then((ok) =>
                        flashBanner(
                          ok,
                          ok ? 'Copied translated Pro Prompt' : 'Clipboard access blocked',
                        ),
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${tokens.btnPrimary}`}
                  >
                    <Copy className="h-3 w-3" aria-hidden="true" /> Copy Translated Prompt
                  </button>
                </div>
              )}
            </div>

            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[10.5px] ${tokens.subtleSurface}`}
            >
              <span className={tokens.textSecondary}>
                Full-page rebuild prompt with semantic anchors, measured colors, CSS variables,
                typography, components, and live page sections.
              </span>
              <button
                type="button"
                onClick={() => void handleCopyRebuildPrompt()}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${tokens.btnPrimary}`}
              >
                <Copy className="h-3 w-3" aria-hidden="true" /> Copy
              </button>
            </div>
            <pre
              data-testid="wis-md-prompt-code"
              className={`overflow-x-auto whitespace-pre-wrap rounded-xl border p-3 font-mono text-[10px] leading-relaxed select-text ${tokens.cardSurface}`}
            >
              {rebuildPrompt}
            </pre>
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
            {parsedPreview.yaml && (
              <details
                data-testid="wis-md-yaml-frontmatter"
                className={`rounded-lg border px-2.5 py-1.5 ${tokens.subtleSurface}`}
              >
                <summary className="cursor-pointer select-none text-[10px] font-semibold">
                  Stitch YAML Token Frontmatter ({parsedPreview.yaml.split('\n').length} lines)
                </summary>
                <pre className="mt-1.5 max-h-44 overflow-auto whitespace-pre font-mono text-[9.5px] leading-relaxed opacity-90 select-text">
                  {parsedPreview.yaml}
                </pre>
              </details>
            )}
            {parsedPreview.body.split('\n').map((line, idx) => {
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
                    {renderInlineMarkdown(line.slice(2))}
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
                  <div
                    key={idx}
                    className={`pl-2 text-[10.5px] leading-relaxed ${tokens.textSecondary}`}
                  >
                    {renderInlineMarkdown(line)}
                  </div>
                );
              }
              if (!line.trim()) {
                return <div key={idx} className="h-1" />;
              }
              return (
                <p key={idx} className={tokens.textSecondary}>
                  {renderInlineMarkdown(line)}
                </p>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
