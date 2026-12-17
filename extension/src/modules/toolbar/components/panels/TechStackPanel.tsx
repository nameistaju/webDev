import type {
  TechStackAuditReport,
  TechStackCategory,
  TechStackDetection,
} from '@wis/shared-types';
import { Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';
import { TechStackIcon } from './TechStackIcon.js';

interface TechStackPanelProps {
  readonly report: TechStackAuditReport | null;
  readonly isDark: boolean;
  readonly onRescan: () => void;
}

const CATEGORY_LABELS: ReadonlyArray<readonly [TechStackCategory | 'all', string]> = [
  ['all', 'All'],
  ['framework', 'Frameworks'],
  ['styling', 'Styling'],
  ['animation', 'Motion'],
  ['icons', 'Icons'],
  ['cms', 'CMS'],
  ['analytics-hosting', 'Host & Analytics'],
  ['3d-graphics', '3D'],
];

const CATEGORY_DISPLAY: Readonly<Record<TechStackCategory, string>> = {
  framework: 'JavaScript framework',
  styling: 'Styling',
  animation: 'Animation',
  icons: 'Icons',
  cms: 'CMS & Platform',
  'analytics-hosting': 'Analytics & Hosting',
  '3d-graphics': 'Graphics & 3D',
  other: 'Other',
};

export function TechStackPanel({ report, isDark, onRescan }: TechStackPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [category, setCategory] = useState<TechStackCategory | 'all'>('all');
  const [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const filtered = useMemo(() => {
    if (!report) return [];
    if (category === 'all') return report.detections;
    return report.detections.filter((d) => d.category === category);
  }, [category, report]);

  const primaryStack = useMemo(() => {
    if (!report) return [];
    return report.detections
      .filter((d) => d.confidence === 'confirmed' || d.confidence === 'probable')
      .slice(0, 8);
  }, [report]);

  const distinctCategoryCount = useMemo(() => {
    if (!report) return 0;
    return new Set(
      report.detections.filter((d) => d.confidence !== 'unknown').map((d) => d.category),
    ).size;
  }, [report]);

  const grouped = useMemo(() => {
    const map = new Map<TechStackCategory, TechStackDetection[]>();
    for (const item of filtered) {
      const list = map.get(item.category);
      if (list) {
        list.push(item);
      } else {
        map.set(item.category, [item]);
      }
    }
    return Array.from(map.entries());
  }, [filtered]);

  const handleCopyStack = async () => {
    if (!report) return;
    const lines = [
      `# Tech Stack — ${report.url || 'Current Page'}`,
      ...report.detections.map(
        (d) => `- **${d.name}** (${d.confidence}): ${d.evidence[0] ?? d.category}`,
      ),
    ];
    if (await copyText(lines.join('\n'), panelRef.current?.getRootNode())) {
      setCopied(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-tech-stack"
      className="flex min-h-0 flex-1 flex-col gap-3 text-[11px]"
    >
      {/* Top Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`flex items-center gap-2.5 text-[10.5px] ${tokens.textMuted}`}>
          {report ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {report.summary.confirmed} confirmed
              </span>
              {report.summary.probable > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-400" />
                  {report.summary.probable} probable
                </span>
              )}
            </>
          ) : (
            <span>Inspects DOM, scripts, and assets locally</span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {report && (
            <button
              type="button"
              data-testid="wis-tech-copy-btn"
              onClick={() => void handleCopyStack()}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="wis-tech-rescan-btn"
            onClick={onRescan}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold ${tokens.btnPrimary}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>{report ? 'Rescan' : 'Scan Stack'}</span>
          </button>
        </div>
      </div>

      {/* Built-with Visual Icon Grid Card */}
      {report && primaryStack.length > 0 && (
        <div
          className={`rounded-2xl border p-3.5 ${
            isDark ? 'border-white/10 bg-zinc-900/70' : 'border-zinc-200 bg-zinc-50'
          }`}
        >
          <div className={`text-[10.5px] font-medium ${tokens.textMuted}`}>Built with</div>
          <div className="mt-2.5 flex flex-wrap gap-3">
            {primaryStack.map((item) => (
              <div
                key={`tile-${item.id}`}
                className="flex w-[64px] flex-col items-center gap-1.5 text-center"
                title={`${item.name} (${item.confidence})`}
              >
                <TechStackIcon
                  id={item.id}
                  name={item.name}
                  category={item.category}
                  size="lg"
                  isDark={isDark}
                />
                <span className="line-clamp-2 w-full text-[10px] leading-tight font-medium">
                  {item.name.replace(' Web Analytics', '').replace(' Custom Properties', ' Vars')}
                </span>
              </div>
            ))}
          </div>
          <div className={`mt-3 text-[10px] ${tokens.textMuted}`}>
            {primaryStack.length} {primaryStack.length === 1 ? 'technology' : 'technologies'} ·{' '}
            {distinctCategoryCount} {distinctCategoryCount === 1 ? 'category' : 'categories'}
            {report.summary.probable > 0 ? ` · ${report.summary.probable} probable` : ''}
          </div>
        </div>
      )}

      {/* Compact Category Filter Strip */}
      {report && (
        <div className="wis-dock-scroll flex items-center gap-1 overflow-x-auto pb-0.5">
          {CATEGORY_LABELS.map(([cat, label]) => (
            <button
              key={cat}
              type="button"
              aria-pressed={category === cat}
              onClick={() => setCategory(cat)}
              className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-medium transition ${
                category === cat ? tokens.pillActive : tokens.btn
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Categorized Icon Cards */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5">
        {!report ? (
          <div className={`rounded-xl border p-3.5 text-[11px] ${tokens.cardSurface}`}>
            <div className="font-semibold">Website Technology Detector</div>
            <p className={`mt-1 leading-relaxed ${tokens.textMuted}`}>
              Detects frameworks, styling systems, animation libraries, icons, and hosting clues
              from observable DOM and resource signatures without invasive probing.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className={`rounded-xl border p-3 text-[10.5px] ${tokens.cardSurface}`}>
            No technologies detected in this category.
          </div>
        ) : (
          grouped.map(([cat, items]) => (
            <section key={cat} className="space-y-1.5">
              <div className="flex items-center justify-between px-0.5 text-[10.5px]">
                <span className={`font-medium ${tokens.textMuted}`}>{CATEGORY_DISPLAY[cat]}</span>
                <span className={`font-mono text-[10px] ${tokens.textMuted}`}>{items.length}</span>
              </div>

              <div className="space-y-1.5">
                {items.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`wis-tech-item-${item.id}`}
                    className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                      isDark
                        ? 'border-white/10 bg-zinc-900/55 hover:border-white/20'
                        : 'border-zinc-200 bg-white hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <TechStackIcon
                        id={item.id}
                        name={item.name}
                        category={item.category}
                        size="sm"
                        isDark={isDark}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[11.5px] font-semibold">{item.name}</div>
                        <div
                          className={`truncate text-[10px] ${tokens.textMuted}`}
                          title={item.evidence.join(' · ')}
                        >
                          {item.evidence[0] ?? item.category}
                        </div>
                        {item.caveat && (
                          <div className={`truncate text-[9.5px] ${tokens.textWarning}`}>
                            {item.caveat}
                          </div>
                        )}
                      </div>
                    </div>

                    <span
                      data-testid={`wis-tech-conf-${item.id}`}
                      title={`Confidence: ${item.confidence}`}
                      className="inline-flex shrink-0 items-center gap-1.5 text-[9.5px] capitalize"
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          item.confidence === 'confirmed'
                            ? 'bg-emerald-400'
                            : item.confidence === 'probable'
                              ? 'bg-amber-400'
                              : 'bg-zinc-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="sr-only">{item.confidence}</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))
        )}

        {report && report.limitations.length > 0 && (
          <details
            className={`rounded-xl border px-3 py-2 text-[10px] ${
              isDark ? 'border-white/10 bg-zinc-900/40' : 'border-zinc-200 bg-zinc-50'
            }`}
          >
            <summary
              className={`flex cursor-pointer items-center gap-1.5 font-medium ${tokens.textMuted}`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
              Detection notes ({report.limitations.length})
            </summary>
            <div className={`mt-1.5 space-y-1 pl-5 ${tokens.textMuted}`}>
              {report.limitations.map((lim) => (
                <div key={lim}>{lim}</div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
