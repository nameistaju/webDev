import type {
  DesignSystemColorToken,
  DesignSystemScaleToken,
  DesignSystemScanProgress,
  DesignSystemSnapshot,
  TokenProvenance,
} from '@wis/shared-types';
import {
  Check,
  Copy,
  Crosshair,
  Download,
  FileCode2,
  FileJson,
  FileText,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildCssVariablesExport } from '../../../design-system-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

type DesignSystemTab = 'overview' | 'colors' | 'typography' | 'spacing' | 'components' | 'tokens';
type ColorFormat = 'hex' | 'rgb' | 'hsl';

interface DesignSystemPanelProps {
  readonly data: DesignSystemSnapshot | null;
  readonly progress: DesignSystemScanProgress | null;
  readonly isScanning: boolean;
  readonly error: string | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
  readonly onCancelScan: () => void;
  readonly onExportCss: (snapshot: DesignSystemSnapshot) => boolean;
  readonly onExportJson: (snapshot: DesignSystemSnapshot) => boolean;
  readonly onOpenDesignMd: () => void;
  readonly onInspectNode: (nodeId: string) => void;
}

const SUB_TABS: readonly { readonly id: DesignSystemTab; readonly label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'colors', label: 'Colors' },
  { id: 'typography', label: 'Typography' },
  { id: 'spacing', label: 'Spacing & Layout' },
  { id: 'components', label: 'Components' },
  { id: 'tokens', label: 'CSS Vars & Breakpoints' },
];

function provenanceShortLabel(prov: TokenProvenance): string {
  switch (prov.kind) {
    case 'custom-property':
      return 'CSS Var';
    case 'declared-stylesheet':
      return 'Stylesheet';
    case 'computed-style':
      return 'Computed';
    case 'inferred':
      return 'Inferred';
  }
}

export function DesignSystemPanel({
  data,
  progress,
  isScanning,
  error,
  isDark,
  onRescan,
  onCancelScan,
  onExportCss,
  onExportJson,
  onOpenDesignMd,
  onInspectNode,
}: DesignSystemPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [activeTab, setActiveTab] = useState<DesignSystemTab>('overview');
  const [colorFormat, setColorFormat] = useState<ColorFormat>('hex');
  const [samplePreview, setSamplePreview] = useState('The quick brown fox jumps over the lazy dog');
  const [varSearch, setVarSearch] = useState('');
  const [varCategory, setVarCategory] = useState<
    'all' | 'color' | 'length' | 'shadow' | 'font' | 'other'
  >('all');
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

  const flashBanner = (ok: boolean, text: string) => {
    setBanner({ ok, text });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setBanner(null), 2600);
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyText(text, rootRef.current?.getRootNode());
    flashBanner(ok, ok ? `Copied ${label}` : 'Clipboard access blocked');
  };

  const filteredCustomProps = useMemo(() => {
    if (!data) return [];
    const q = varSearch.trim().toLowerCase();
    return data.customProperties.filter((p) => {
      if (varCategory !== 'all' && p.category !== varCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.value.toLowerCase().includes(q) ||
        p.scope.toLowerCase().includes(q)
      );
    });
  }, [data, varCategory, varSearch]);

  const renderColorRow = (c: DesignSystemColorToken) => {
    const formatted = colorFormat === 'hex' ? c.hex : colorFormat === 'rgb' ? c.rgb : c.hsl;
    return (
      <button
        key={c.id}
        type="button"
        data-testid="wis-ds-color-token"
        onClick={() => void handleCopy(formatted, formatted)}
        title={`${c.extractionProvenance.detail} · Examples: ${c.sampleSelectors.join(', ')}`}
        className={`flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left transition ${tokens.btn}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-5 w-5 shrink-0 rounded border border-white/20"
            style={{ backgroundColor: c.rgb }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1 font-mono text-[10px] font-semibold">
              <span className="truncate">{formatted}</span>
              {c.alpha < 1 && (
                <span className="rounded bg-amber-500/15 px-1 text-[8.5px] text-amber-400">
                  α {c.alpha}
                </span>
              )}
            </div>
            <div className={`truncate text-[9px] ${tokens.textMuted}`}>
              {c.cssVarNames.length > 0
                ? c.cssVarNames.slice(0, 2).join(', ')
                : c.roles.join(' · ')}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="font-mono text-[9.5px] tabular-nums">×{c.count}</span>
          <span
            className={`rounded px-1 py-0.2 text-[8.5px] ${
              c.extractionProvenance.confirmed
                ? tokens.badgeAccent
                : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {provenanceShortLabel(c.extractionProvenance)}
          </span>
        </div>
      </button>
    );
  };

  const renderScaleList = (title: string, items: readonly DesignSystemScaleToken[]) => (
    <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
      <div className="flex items-center justify-between text-[10.5px] font-semibold">
        <span>{title}</span>
        <span className={`font-mono text-[9.5px] tabular-nums ${tokens.textMuted}`}>
          {items.length} unique
        </span>
      </div>
      {items.length === 0 ? (
        <div className={`text-[10px] ${tokens.textMuted}`}>None observed in accessible nodes.</div>
      ) : (
        <div className="space-y-1">
          {items.slice(0, 14).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleCopy(item.value, item.value)}
              title={`${item.provenance.detail} · Examples: ${item.sampleSelectors.join(', ')}`}
              className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left transition ${tokens.btn}`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[10px] font-medium">{item.value}</div>
                <div className={`truncate text-[9px] ${tokens.textMuted}`}>
                  {item.cssVarNames.length > 0
                    ? `${item.cssVarNames[0]} · ${item.sampleSelectors[0] ?? ''}`
                    : (item.sampleSelectors[0] ?? item.provenance.detail)}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className={`font-mono text-[9.5px] tabular-nums ${tokens.textMuted}`}>
                  ×{item.count}
                </span>
                <span className={`rounded px-1 py-0.5 text-[8.5px] ${tokens.badgeAccent}`}>
                  {provenanceShortLabel(item.provenance)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      data-testid="wis-panel-design-system"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      {/* Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="wis-ds-summary"
            className={`text-[10.5px] font-medium ${tokens.textSecondary}`}
          >
            {isScanning && progress
              ? `Analyzing ${progress.scannedNodes}/${progress.totalNodes} nodes...`
              : data
                ? `${data.scannedNodes} nodes · ${data.customProperties.length} vars · ${data.colors.tokens.length} colors · ${data.components.length} patterns`
                : 'Ready to extract page design system'}
          </span>
          {isScanning ? (
            <button
              type="button"
              data-testid="wis-ds-cancel"
              onClick={onCancelScan}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.bannerWarning}`}
            >
              <XCircle className="h-3 w-3" aria-hidden="true" /> Cancel
            </button>
          ) : (
            <button
              type="button"
              data-testid="wis-ds-rescan"
              onClick={onRescan}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" /> Rescan
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="wis-ds-copy-css"
            disabled={!data}
            onClick={() => {
              if (data) void handleCopy(buildCssVariablesExport(data), 'CSS variables');
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <Copy className="h-3 w-3" aria-hidden="true" /> Copy CSS
          </button>
          <button
            type="button"
            data-testid="wis-ds-export-css"
            disabled={!data}
            onClick={() => {
              if (data) {
                const ok = onExportCss(data);
                flashBanner(ok, ok ? 'Exported .css variables' : 'CSS download unavailable');
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <FileCode2 className="h-3 w-3" aria-hidden="true" /> .css
          </button>
          <button
            type="button"
            data-testid="wis-ds-export-json"
            disabled={!data}
            onClick={() => {
              if (data) {
                const ok = onExportJson(data);
                flashBanner(
                  ok,
                  ok ? 'Exported W3C DTCG .json tokens' : 'JSON download unavailable',
                );
              }
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium transition ${tokens.btn}`}
          >
            <FileJson className="h-3 w-3" aria-hidden="true" /> DTCG .json
          </button>
          <button
            type="button"
            data-testid="wis-ds-open-md"
            onClick={onOpenDesignMd}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold transition ${tokens.btnPrimary}`}
          >
            <FileText className="h-3 w-3" aria-hidden="true" /> Design MD
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          data-testid="wis-ds-banner"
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
          data-testid="wis-ds-error"
          className={`rounded border px-2.5 py-1.5 text-[10px] ${tokens.bannerError}`}
        >
          {error}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Design system sections">
        {SUB_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`wis-ds-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition ${
                active ? tokens.pillActive : tokens.btn
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Content Body */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
        {isScanning && !data ? (
          <div
            data-testid="wis-ds-loading"
            className={`rounded-lg border p-4 text-center text-[11px] ${tokens.subtleSurface}`}
          >
            Extracting CSS custom properties, typography hierarchy, spacing patterns, and component
            signatures...
          </div>
        ) : !data ? (
          <div
            data-testid="wis-ds-empty"
            className={`rounded-lg border p-4 text-center text-[11px] ${tokens.subtleSurface} ${tokens.textMuted}`}
          >
            Click Rescan to extract design tokens and patterns from this page.
          </div>
        ) : (
          <>
            {data.limitations.length > 0 && (
              <details
                data-testid="wis-ds-limitations"
                className={`shrink-0 rounded-md border px-2.5 py-0.5 text-[10px] ${tokens.bannerWarning}`}
              >
                <summary className="cursor-pointer font-medium select-none">
                  Incomplete extraction notice ({data.limitations.length}) — click for details
                </summary>
                <div className="pt-1">{data.limitations.join(' ')}</div>
              </details>
            )}

            <div
              data-testid="wis-ds-assessment"
              className={`rounded-md border px-2.5 py-1.5 text-[10px] ${tokens.subtleSurface} ${tokens.textSecondary}`}
            >
              {data.assessmentNote}
            </div>

            {activeTab === 'overview' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className={`text-[9.5px] ${tokens.textMuted}`}>CSS Variables</div>
                    <div className="font-mono text-base font-semibold tabular-nums">
                      {data.customProperties.length}
                    </div>
                  </div>
                  <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className={`text-[9.5px] ${tokens.textMuted}`}>Unique Colors</div>
                    <div className="font-mono text-base font-semibold tabular-nums">
                      {data.colors.tokens.length}
                    </div>
                  </div>
                  <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className={`text-[9.5px] ${tokens.textMuted}`}>Font Families</div>
                    <div className="font-mono text-base font-semibold tabular-nums">
                      {data.typography.families.length}
                    </div>
                  </div>
                  <div className={`rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className={`text-[9.5px] ${tokens.textMuted}`}>Breakpoints</div>
                    <div className="font-mono text-base font-semibold tabular-nums">
                      {data.breakpoints.length}
                    </div>
                  </div>
                </div>

                {data.colors.tokens.length > 0 && (
                  <div className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                    <div className="text-[10.5px] font-semibold">Top Observed Colors</div>
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {data.colors.tokens.slice(0, 8).map(renderColorRow)}
                    </div>
                  </div>
                )}

                <div className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}>
                  <div className="text-[10.5px] font-semibold">Spacing Scale Observation</div>
                  <p className={`text-[10px] ${tokens.textSecondary}`}>
                    {data.spacingLayout.scaleAssessmentNote}
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'colors' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1" role="group" aria-label="Color format">
                    {(['hex', 'rgb', 'hsl'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        data-testid={`wis-ds-color-fmt-${fmt}`}
                        onClick={() => setColorFormat(fmt)}
                        className={`rounded border px-2 py-0.5 font-mono text-[9.5px] uppercase ${
                          colorFormat === fmt ? tokens.pillActive : tokens.btn
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                  <span className={`text-[9.5px] ${tokens.textMuted}`}>
                    Click any swatch to copy exact value · Semantic roles are inferred
                  </span>
                </div>

                {(
                  [
                    ['Primary Colors (Inferred)', data.colors.bySemanticRole.primary],
                    ['Secondary Colors (Inferred)', data.colors.bySemanticRole.secondary],
                    ['Accent Colors (Inferred)', data.colors.bySemanticRole.accent],
                    ['Background & Surface Colors', data.colors.bySemanticRole.surfaceBackground],
                    ['Text & Muted Colors', data.colors.bySemanticRole.textMuted],
                    ['Border Colors', data.colors.bySemanticRole.borderStroke],
                  ] as const
                ).map(([label, list]) =>
                  list.length > 0 ? (
                    <div
                      key={label}
                      className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}
                    >
                      <div className="text-[10px] font-semibold">
                        {label} ({list.length})
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {list.slice(0, 16).map(renderColorRow)}
                      </div>
                    </div>
                  ) : null,
                )}

                {data.colors.gradients.length > 0 && (
                  <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className="text-[10px] font-semibold">
                      Gradients ({data.colors.gradients.length})
                    </div>
                    <div className="space-y-1">
                      {data.colors.gradients.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => void handleCopy(g.value, 'gradient')}
                          className={`flex w-full items-center gap-2 rounded border px-2 py-1 text-left ${tokens.btn}`}
                        >
                          <span
                            className="h-4 w-8 shrink-0 rounded border border-white/20"
                            style={{ backgroundImage: g.value }}
                          />
                          <span className="min-w-0 flex-1 truncate font-mono text-[9.5px]">
                            {g.value}
                          </span>
                          <span className={`font-mono text-[9px] ${tokens.textMuted}`}>
                            ×{g.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {data.colors.clusters.length > 0 && (
                  <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className="text-[10px] font-semibold">
                      Similar Color Families (Original Values Preserved)
                    </div>
                    <div className="space-y-1">
                      {data.colors.clusters.map((cluster) => (
                        <div
                          key={cluster.groupKey}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1 ${tokens.subtleSurface}`}
                        >
                          <span className="text-[10px] font-medium">{cluster.label}</span>
                          <div className="flex flex-wrap items-center gap-1">
                            {cluster.colors.slice(0, 8).map((c) => (
                              <span
                                key={c.id}
                                title={`${c.hex} (×${c.count})`}
                                className="inline-flex items-center gap-1 rounded border border-zinc-500/25 px-1 py-0.5 font-mono text-[9px]"
                              >
                                <span
                                  className="h-2.5 w-2.5 rounded-sm border border-white/20"
                                  style={{ backgroundColor: c.rgb }}
                                />
                                {c.hex}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'typography' && (
              <div className="space-y-2.5">
                <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
                  <div className="text-[10px] font-semibold">
                    Font Families — Declared vs. Computed ({data.typography.families.length})
                  </div>
                  <div className="space-y-1">
                    {data.typography.families.map((fam) => (
                      <div
                        key={fam.family}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2 py-1.5 ${tokens.subtleSurface}`}
                      >
                        <div>
                          <div className="font-mono text-[10.5px] font-semibold">{fam.family}</div>
                          <div className={`text-[9px] ${tokens.textMuted}`}>
                            Declared @font-face: {fam.declaredInStylesheet ? 'Yes' : 'No'} ·
                            Computed: {fam.observedInComputed ? `Yes (×${fam.usageCount})` : 'No'} ·
                            Weights: {fam.weights.join(', ') || '—'}
                          </div>
                        </div>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                            fam.documentFontStatus === 'loaded'
                              ? tokens.bannerSuccess
                              : tokens.bannerWarning
                          }`}
                        >
                          {fam.documentFontStatus === 'loaded'
                            ? 'document.fonts: loaded'
                            : `status: ${fam.documentFontStatus}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block">
                    <span className={`text-[9.5px] ${tokens.textMuted}`}>
                      Live Sample Preview Text
                    </span>
                    <input
                      type="text"
                      data-testid="wis-ds-type-preview-input"
                      value={samplePreview}
                      onChange={(e) => setSamplePreview(e.target.value)}
                      className={`mt-0.5 w-full rounded border px-2 py-1 text-[10.5px] outline-none ${tokens.input}`}
                    />
                  </label>

                  {data.typography.hierarchy.map((item) => (
                    <div
                      key={item.id}
                      className={`space-y-1 rounded-lg border p-2 ${tokens.cardSurface}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${tokens.badgeAccent}`}
                          >
                            {item.role}
                          </span>
                          <span className="font-mono text-[10px]">
                            {item.fontSize} · w{item.fontWeight} · lh {item.lineHeight}
                          </span>
                        </div>
                        <span className={`text-[9px] ${tokens.textMuted}`}>
                          ×{item.count} · {provenanceShortLabel(item.provenance)}
                        </span>
                      </div>
                      <div
                        style={{
                          fontFamily: item.fontFamily,
                          fontSize: `${Math.min(Math.max(item.fontSizePx, 11), 26)}px`,
                          fontWeight: item.fontWeight,
                          textTransform:
                            item.textTransform === 'uppercase' ||
                            item.textTransform === 'lowercase' ||
                            item.textTransform === 'capitalize'
                              ? item.textTransform
                              : undefined,
                        }}
                        className="truncate py-0.5"
                      >
                        {samplePreview || item.sampleText}
                      </div>
                      <div className={`truncate font-mono text-[9px] ${tokens.textMuted}`}>
                        {item.fontFamily} · tracking {item.letterSpacing} · transform{' '}
                        {item.textTransform}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'spacing' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {renderScaleList('Padding', data.spacingLayout.padding)}
                  {renderScaleList('Margin', data.spacingLayout.margin)}
                  {renderScaleList('Gaps', data.spacingLayout.gaps)}
                  {renderScaleList('Container Widths', data.spacingLayout.containerWidths)}
                  {renderScaleList('Border Radii', data.spacingLayout.borderRadii)}
                  {renderScaleList('Borders', data.spacingLayout.borders)}
                </div>
                {renderScaleList('Box Shadows', data.spacingLayout.shadows)}

                {(data.spacingLayout.flexPatterns.length > 0 ||
                  data.spacingLayout.gridPatterns.length > 0) && (
                  <div className={`space-y-1.5 rounded-lg border p-2 ${tokens.cardSurface}`}>
                    <div className="text-[10.5px] font-semibold">
                      Layout Patterns (Flex &amp; Grid)
                    </div>
                    <div className="space-y-1">
                      {[...data.spacingLayout.gridPatterns, ...data.spacingLayout.flexPatterns]
                        .slice(0, 14)
                        .map((lp) => (
                          <div
                            key={lp.id}
                            className={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${tokens.subtleSurface}`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-mono text-[10px]">{lp.summary}</div>
                              <div className={`truncate text-[9px] ${tokens.textMuted}`}>
                                {lp.sampleSelectors.slice(0, 2).join(', ')}
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[9.5px] tabular-nums">
                              ×{lp.count}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'components' && (
              <div className="space-y-2">
                {data.components.length === 0 ? (
                  <div
                    className={`rounded-lg border p-3 text-center text-[10.5px] ${tokens.textMuted}`}
                  >
                    No recurring component patterns detected.
                  </div>
                ) : (
                  data.components.map((comp) => (
                    <div
                      key={comp.id}
                      data-testid={`wis-ds-component-${comp.kind}`}
                      className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">{comp.label}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] ${tokens.badgeAccent}`}
                          >
                            ×{comp.count}
                          </span>
                        </div>
                        <span className={`text-[9px] ${tokens.textMuted}`}>
                          Inferred structural/CSS similarity
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(comp.styleSummary).map(([k, v]) => (
                          <span
                            key={k}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${tokens.subtleSurface}`}
                          >
                            {k}: {v}
                          </span>
                        ))}
                      </div>
                      <div className="space-y-1 pt-0.5">
                        {comp.examples.slice(0, 4).map((ex) => (
                          <div
                            key={ex.nodeId}
                            className={`flex items-center justify-between gap-2 rounded border px-2 py-1 ${tokens.subtleSurface}`}
                          >
                            <div className="min-w-0">
                              <div className="truncate font-mono text-[9.5px] text-violet-400">
                                {ex.selector}
                              </div>
                              <div className={`truncate text-[9px] ${tokens.textMuted}`}>
                                &lt;{ex.tagName}&gt; · {ex.textPreview}
                              </div>
                            </div>
                            <button
                              type="button"
                              data-testid="wis-ds-inspect-example"
                              onClick={() => onInspectNode(ex.nodeId)}
                              className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] transition ${tokens.btn}`}
                            >
                              <Crosshair className="h-2.5 w-2.5" aria-hidden="true" /> Inspect
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className={`text-[9px] ${tokens.textMuted}`}>
                        {comp.implementationDisclaimer}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'tokens' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative min-w-[160px] flex-1">
                    <Search
                      className={`pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 ${tokens.textMuted}`}
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      data-testid="wis-ds-var-search"
                      value={varSearch}
                      onChange={(e) => setVarSearch(e.target.value)}
                      placeholder="Filter CSS custom properties..."
                      className={`w-full rounded border py-1 pr-2 pl-6 text-[10px] outline-none ${tokens.input}`}
                    />
                  </div>
                  <select
                    aria-label="Filter CSS variable category"
                    value={varCategory}
                    onChange={(e) => setVarCategory(e.target.value as typeof varCategory)}
                    className={`rounded border px-2 py-1 text-[10px] outline-none ${tokens.input}`}
                  >
                    <option value="all">All types</option>
                    <option value="color">Color</option>
                    <option value="length">Length/Space</option>
                    <option value="shadow">Shadow</option>
                    <option value="font">Font</option>
                    <option value="other">Other</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onExportCss(data)}
                    className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${tokens.btn}`}
                  >
                    <Download className="h-3 w-3" aria-hidden="true" /> Export .css
                  </button>
                </div>

                <div className={`space-y-1 rounded-lg border p-2 ${tokens.cardSurface}`}>
                  <div className="text-[10px] font-semibold">
                    Declared CSS Custom Properties ({filteredCustomProps.length})
                  </div>
                  {filteredCustomProps.length === 0 ? (
                    <div className={`text-[10px] ${tokens.textMuted}`}>
                      No matching declared CSS custom properties found.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {filteredCustomProps.slice(0, 80).map((prop) => (
                        <button
                          key={`${prop.scope}::${prop.name}`}
                          type="button"
                          onClick={() => void handleCopy(`var(${prop.name})`, prop.name)}
                          className={`flex w-full items-center justify-between gap-2 rounded border px-2 py-1 text-left font-mono text-[9.5px] ${tokens.btn}`}
                        >
                          <span className="truncate text-violet-400">{prop.name}</span>
                          <span className="flex items-center gap-1.5 truncate">
                            {prop.resolvedHex && (
                              <span
                                className="h-3 w-3 shrink-0 rounded border border-white/20"
                                style={{ backgroundColor: prop.resolvedHex }}
                              />
                            )}
                            <span className="truncate">{prop.value}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className={`space-y-1 rounded-lg border p-2 ${tokens.cardSurface}`}>
                  <div className="text-[10px] font-semibold">
                    Responsive Breakpoints (@media · {data.breakpoints.length})
                  </div>
                  {data.breakpoints.length === 0 ? (
                    <div className={`text-[10px] ${tokens.textMuted}`}>
                      No accessible @media breakpoints extracted.
                    </div>
                  ) : (
                    <div className="space-y-1">
                      {data.breakpoints.map((bp) => (
                        <div
                          key={bp.id}
                          className={`flex items-center justify-between gap-2 rounded border px-2 py-1 font-mono text-[9.5px] ${tokens.subtleSurface}`}
                        >
                          <span className="truncate">{bp.condition}</span>
                          <span className={`shrink-0 ${tokens.textMuted}`}>
                            {bp.ruleCount} rule(s)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
