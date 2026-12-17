import type {
  A11yAuditOptions,
  A11yAuditProgress,
  A11yAuditReport,
  A11yDetectionStatus,
  A11yFinding,
  A11ySectionCategory,
  A11ySeverity,
} from '@wis/shared-types';
import {
  Accessibility,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  Eye,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { getStudioTokens } from '../../styles/tokens.js';

type A11yWorkspaceTab =
  | 'overview'
  | 'violations'
  | 'contrast'
  | 'keyboard'
  | 'images'
  | 'forms'
  | 'headings-landmarks'
  | 'aria'
  | 'needs-review';

type A11yFilterPill =
  'all' | 'violations' | 'critical' | 'serious' | 'moderate' | 'minor' | 'needs-review' | 'passed';

interface A11yPanelProps {
  readonly isDark: boolean;
  readonly currentUrl: string;
  readonly report: A11yAuditReport | null;
  readonly isAuditing: boolean;
  readonly progress: A11yAuditProgress | null;
  readonly error: string | null;
  readonly options: A11yAuditOptions;
  readonly reviewedIds: ReadonlySet<string>;
  readonly onUpdateOptions: (next: A11yAuditOptions) => void;
  readonly onRunAudit: () => void;
  readonly onCancelAudit: () => void;
  readonly onToggleReviewed: (findingId: string) => void;
  readonly onHighlightNode: (nodeId: string | null) => void;
  readonly onScrollToNode: (nodeId: string) => void;
  readonly onInspectNode: (nodeId: string) => void;
  readonly onExportJson: (report: A11yAuditReport) => void;
  readonly onExportMarkdown: (report: A11yAuditReport, reviewed: ReadonlySet<string>) => void;
  readonly onExportCsv: (report: A11yAuditReport, reviewed: ReadonlySet<string>) => void;
}

const TABS: readonly { readonly id: A11yWorkspaceTab; readonly label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'violations', label: 'Violations' },
  { id: 'contrast', label: 'Contrast' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'images', label: 'Images' },
  { id: 'forms', label: 'Forms' },
  { id: 'headings-landmarks', label: 'Headings & Landmarks' },
  { id: 'aria', label: 'ARIA' },
  { id: 'needs-review', label: 'Needs Review' },
];

function severityBadgeClass(severity: A11ySeverity, isDark: boolean): string {
  switch (severity) {
    case 'critical':
      return isDark
        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
        : 'bg-rose-50 text-rose-700 border border-rose-300';
    case 'serious':
      return isDark
        ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
        : 'bg-orange-50 text-orange-700 border border-orange-300';
    case 'moderate':
      return isDark
        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
        : 'bg-amber-50 text-amber-800 border border-amber-300';
    case 'minor':
      return isDark
        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
        : 'bg-sky-50 text-sky-700 border border-sky-300';
  }
}

function statusBadgeClass(status: A11yDetectionStatus, isDark: boolean): string {
  switch (status) {
    case 'violation':
      return isDark ? 'bg-rose-500/15 text-rose-300' : 'bg-rose-50 text-rose-700';
    case 'incomplete':
    case 'needs-review':
      return isDark ? 'bg-amber-500/15 text-amber-300' : 'bg-amber-50 text-amber-800';
    case 'pass':
      return isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-800';
  }
}

function matchesTab(finding: A11yFinding, tab: A11yWorkspaceTab): boolean {
  switch (tab) {
    case 'overview':
      return true;
    case 'violations':
      return finding.status === 'violation';
    case 'needs-review':
      return finding.status === 'incomplete' || finding.status === 'needs-review';
    case 'contrast':
    case 'keyboard':
    case 'images':
    case 'forms':
    case 'headings-landmarks':
    case 'aria':
      return finding.category === tab || (tab === 'keyboard' && finding.category === 'document');
  }
}

function matchesFilter(finding: A11yFinding, filter: A11yFilterPill): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'violations':
      return finding.status === 'violation';
    case 'critical':
    case 'serious':
    case 'moderate':
    case 'minor':
      return finding.status === 'violation' && finding.severity === filter;
    case 'needs-review':
      return finding.status === 'incomplete' || finding.status === 'needs-review';
    case 'passed':
      return finding.status === 'pass';
  }
}

export function A11yPanel({
  isDark,
  currentUrl,
  report,
  isAuditing,
  progress,
  error,
  options,
  reviewedIds,
  onUpdateOptions,
  onRunAudit,
  onCancelAudit,
  onToggleReviewed,
  onHighlightNode,
  onScrollToNode,
  onInspectNode,
  onExportJson,
  onExportMarkdown,
  onExportCsv,
}: A11yPanelProps) {
  const tokens = getStudioTokens(isDark);
  const [activeTab, setActiveTab] = useState<A11yWorkspaceTab>('overview');
  const [filterPill, setFilterPill] = useState<A11yFilterPill>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [expandedFindingIds, setExpandedFindingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      // Clipboard unavailable in constrained headless contexts
    }
  };

  const toggleExpanded = (id: string) => {
    setExpandedFindingIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.findings.filter((f) => {
      if (!matchesTab(f, activeTab)) return false;
      if (!matchesFilter(f, filterPill)) return false;
      if (!q) return true;
      if (
        f.title.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.wcagCriteria.some((c) => c.toLowerCase().includes(q)) ||
        f.ruleId.toLowerCase().includes(q)
      ) {
        return true;
      }
      return f.nodes.some((n) => n.selector.toLowerCase().includes(q));
    });
  }, [report, activeTab, filterPill, searchQuery]);

  const categoryCounts = useMemo(() => {
    const counts: Record<A11ySectionCategory, number> = {
      overview: 0,
      contrast: 0,
      keyboard: 0,
      images: 0,
      forms: 0,
      'headings-landmarks': 0,
      aria: 0,
      document: 0,
    };
    for (const f of report?.findings ?? []) {
      if (f.status === 'pass') continue;
      counts[f.category] = (counts[f.category] ?? 0) + 1;
    }
    return counts;
  }, [report]);

  return (
    <div data-testid="wis-a11y-panel" className="flex h-full min-h-0 flex-col gap-2">
      {/* Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div
            title={currentUrl}
            className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] ${tokens.subtleSurface}`}
          >
            <Accessibility className="h-3.5 w-3.5 shrink-0 text-violet-400" />
            <span className="font-semibold">Accessibility Checker</span>
            <span className={`truncate font-mono text-[10px] ${tokens.textMuted}`}>
              {currentUrl}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isAuditing ? (
            <button
              type="button"
              data-testid="wis-a11y-cancel"
              onClick={onCancelAudit}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium ${tokens.btnDanger}`}
            >
              <Square className="h-3 w-3" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="wis-a11y-run"
              onClick={onRunAudit}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold ${tokens.btnPrimary}`}
            >
              {report ? <RefreshCw className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{report ? 'Rescan' : 'Run Audit'}</span>
            </button>
          )}

          {report && !report.aborted && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="wis-a11y-export-json"
                onClick={() => onExportJson(report)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
              >
                <Download className="h-3 w-3" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                data-testid="wis-a11y-export-md"
                onClick={() => onExportMarkdown(report, reviewedIds)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
              >
                <Download className="h-3 w-3" />
                <span>MD</span>
              </button>
              <button
                type="button"
                data-testid="wis-a11y-export-csv"
                onClick={() => onExportCsv(report, reviewedIds)}
                className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
              >
                <Download className="h-3 w-3" />
                <span>CSV</span>
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="wis-a11y-settings-toggle"
            onClick={() => setSettingsOpen((o) => !o)}
            title="Audit Settings"
            className={`rounded border p-1 ${settingsOpen ? tokens.pillActive : tokens.btn}`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Audit Settings Drawer */}
      {settingsOpen && (
        <div
          data-testid="wis-a11y-settings"
          className={`flex flex-wrap items-center gap-4 rounded-lg border px-3 py-2 text-[10.5px] ${tokens.cardSurface}`}
        >
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.includeBestPractices !== false}
              onChange={(e) =>
                onUpdateOptions({ ...options, includeBestPractices: e.target.checked })
              }
              className="accent-violet-500"
            />
            <span>Include WCAG Best Practices</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={options.includePassed !== false}
              onChange={(e) => onUpdateOptions({ ...options, includePassed: e.target.checked })}
              className="accent-violet-500"
            />
            <span>Include Passed Checks</span>
          </label>
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={Boolean(options.includeAaaContrast)}
              onChange={(e) =>
                onUpdateOptions({ ...options, includeAaaContrast: e.target.checked })
              }
              className="accent-violet-500"
            />
            <span>Show AAA (7:1) Reference Ratios</span>
          </label>
        </div>
      )}

      {/* Progress Bar */}
      {isAuditing && progress && (
        <div
          data-testid="wis-a11y-progress"
          className={`space-y-1 rounded-lg border px-3 py-2 text-[10.5px] ${tokens.cardSurface}`}
        >
          <div className="flex items-center justify-between">
            <span>{progress.message}</span>
            <span className="font-mono">{progress.percent}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded bg-zinc-800">
            <div
              style={{ width: `${progress.percent}%` }}
              className="h-full bg-violet-500 transition-all"
            />
          </div>
        </div>
      )}

      {error && (
        <div
          data-testid="wis-a11y-error"
          role="alert"
          className={`rounded-lg border px-3 py-2 text-[11px] ${tokens.bannerError}`}
        >
          {error}
        </div>
      )}

      {/* Honest Disclaimer + Summary Strip */}
      {report && (
        <>
          <details
            data-testid="wis-a11y-disclaimer"
            className={`shrink-0 rounded-md border px-2.5 py-0.5 text-[10px] ${tokens.bannerWarning}`}
          >
            <summary className="cursor-pointer font-medium select-none">
              Automated Audit Scope · <strong>{report.engineName}</strong> (v{report.engineVersion})
              — click for disclaimer
            </summary>
            <div className="pt-1">
              {report.complianceDisclaimer} Scanned {report.nodesScanned} nodes in{' '}
              {report.durationMs}ms.
            </div>
          </details>

          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
            <div
              data-testid="wis-a11y-score"
              title={report.summary.scoreFormulaNote}
              className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}
            >
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Auto Score*</div>
              <div className={`font-mono text-xs font-bold ${tokens.textAccent}`}>
                {report.summary.automatedScore !== null
                  ? `${report.summary.automatedScore}%`
                  : 'N/A'}
              </div>
            </div>
            <div
              data-testid="wis-a11y-violations-count"
              className={`rounded-md border px-2 py-1 ${tokens.cardSurface}`}
            >
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Violations</div>
              <div className={`font-mono text-xs font-bold ${tokens.textDanger}`}>
                {report.summary.totalViolations}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Critical</div>
              <div className={`font-mono text-xs font-semibold ${tokens.textDanger}`}>
                {report.summary.criticalCount}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Serious</div>
              <div
                className={`font-mono text-xs font-semibold ${isDark ? 'text-orange-300' : 'text-orange-700'}`}
              >
                {report.summary.seriousCount}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Moderate</div>
              <div className={`font-mono text-xs font-semibold ${tokens.textWarning}`}>
                {report.summary.moderateCount}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Minor</div>
              <div
                className={`font-mono text-xs font-semibold ${isDark ? 'text-sky-300' : 'text-sky-700'}`}
              >
                {report.summary.minorCount}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Review</div>
              <div className={`font-mono text-xs font-semibold ${tokens.textWarning}`}>
                {report.summary.needsReviewCount}
              </div>
            </div>
            <div className={`rounded-md border px-2 py-1 ${tokens.subtleSurface}`}>
              <div className={`text-[9.5px] ${tokens.textMuted}`}>Passed</div>
              <div className={`font-mono text-xs font-semibold ${tokens.textSuccess}`}>
                {report.summary.passedCount}
              </div>
            </div>
          </div>

          {/* 9 Section Tabs */}
          <div className="flex flex-wrap gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`wis-a11y-tab-${t.id}`}
                onClick={() => setActiveTab(t.id)}
                className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                  activeTab === t.id ? tokens.pillActive : tokens.btn
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Filter Pills + Search */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'violations', label: 'Violations' },
                  { id: 'critical', label: 'Critical' },
                  { id: 'serious', label: 'Serious' },
                  { id: 'moderate', label: 'Moderate' },
                  { id: 'minor', label: 'Minor' },
                  { id: 'needs-review', label: 'Needs Review' },
                  { id: 'passed', label: 'Passed' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`wis-a11y-filter-${p.id}`}
                  onClick={() => setFilterPill(p.id)}
                  className={`rounded border px-1.5 py-0.5 text-[10px] ${
                    filterPill === p.id ? tokens.pillActive : tokens.btn
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1.5 left-2 h-3 w-3 text-zinc-400" />
              <input
                type="search"
                data-testid="wis-a11y-search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, selector, WCAG…"
                className={`w-full rounded border py-1 pr-2 pl-6 text-[10.5px] ${tokens.input}`}
              />
            </div>
          </div>

          {/* Body Content */}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
            {activeTab === 'overview' && !searchQuery && filterPill === 'all' && (
              <div
                className={`space-y-2 rounded-lg border p-2.5 text-[10.5px] ${tokens.cardSurface}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">Category Breakdown (Issues & Review Items)</span>
                  <span className={`text-[10px] ${tokens.textMuted}`}>
                    {report.summary.scoreFormulaNote}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {[
                    { key: 'contrast' as const, label: 'Contrast' },
                    { key: 'images' as const, label: 'Images & Alt' },
                    { key: 'forms' as const, label: 'Forms' },
                    { key: 'aria' as const, label: 'ARIA' },
                    { key: 'keyboard' as const, label: 'Keyboard' },
                    { key: 'headings-landmarks' as const, label: 'Headings & Landmarks' },
                    { key: 'document' as const, label: 'Document' },
                  ].map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setActiveTab(cat.key === 'document' ? 'keyboard' : cat.key)}
                      className={`flex items-center justify-between rounded border px-2 py-1 text-left ${tokens.subtleSurface} hover:border-violet-500/50`}
                    >
                      <span>{cat.label}</span>
                      <span className="font-mono font-semibold">{categoryCounts[cat.key]}</span>
                    </button>
                  ))}
                </div>
                {(report.limitations.length > 0 || report.inaccessibleAreas.length > 0) && (
                  <div className={`rounded border px-2 py-1.5 text-[10px] ${tokens.subtleSurface}`}>
                    <strong>Scan Limitations / Inaccessible Subtrees:</strong>{' '}
                    {[...report.limitations, ...report.inaccessibleAreas].join(' · ')}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'needs-review' && (
              <div
                data-testid="wis-a11y-manual-checklist"
                className={`space-y-1.5 rounded-lg border p-2.5 text-[10.5px] ${tokens.cardSurface}`}
              >
                <div className={`font-semibold ${tokens.textWarning}`}>
                  Manual Accessibility Verification Checklist (Required Alongside Automation)
                </div>
                {report.manualChecklist.map((item) => (
                  <div key={item.id} className={`rounded border p-2 ${tokens.subtleSurface}`}>
                    <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                      <span>{item.title}</span>
                      <span className={`font-mono text-[9.5px] ${tokens.textMuted}`}>
                        {item.wcagCriterion}
                      </span>
                    </div>
                    <div className={`mt-0.5 text-[10px] ${tokens.textSecondary}`}>
                      <strong>Why manual:</strong> {item.whyManual}
                    </div>
                    <div className={`mt-0.5 text-[10px] ${tokens.textAccent}`}>
                      <strong>Verify:</strong> {item.howToVerify}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {filteredFindings.length === 0 ? (
              <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
                No findings matched the active section, severity filter, and search query.
              </div>
            ) : (
              filteredFindings.map((finding) => {
                const expanded = expandedFindingIds.has(finding.id) || finding.nodes.length <= 2;
                const reviewed = reviewedIds.has(finding.id);

                return (
                  <div
                    key={finding.id}
                    data-testid={`wis-a11y-finding-${finding.ruleId}-${finding.status}`}
                    className={`space-y-1.5 rounded-lg border p-2.5 text-[11px] ${
                      reviewed ? 'opacity-65' : ''
                    } ${tokens.cardSurface}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${statusBadgeClass(finding.status, isDark)}`}
                          >
                            {finding.status}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase ${severityBadgeClass(finding.severity, isDark)}`}
                          >
                            {finding.severity}
                          </span>
                          <span className="font-semibold">{finding.title}</span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] ${tokens.subtleSurface}`}
                          >
                            {finding.source} · {finding.confidence}
                          </span>
                        </div>

                        <div
                          className={`flex flex-wrap items-center gap-1 text-[9.5px] ${tokens.textMuted}`}
                        >
                          {finding.wcagCriteria.map((sc) => (
                            <span
                              key={sc}
                              className={`rounded px-1.5 py-0.5 ${tokens.badgeAccent}`}
                            >
                              {sc}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              `fix-${finding.id}`,
                              `${finding.title}\nWhy: ${finding.impactExplanation}\nFix: ${finding.remediationSummary}${finding.codeExample ? `\n\n${finding.codeExample}` : ''}`,
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${tokens.btn}`}
                        >
                          {copiedKey === `fix-${finding.id}` ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>Copy Fix</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleReviewed(finding.id)}
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${
                            reviewed ? tokens.pillActive : tokens.btn
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{reviewed ? 'Reviewed' : 'Mark Reviewed'}</span>
                        </button>
                      </div>
                    </div>

                    <div className={`space-y-1 text-[10.5px] ${tokens.textSecondary}`}>
                      <div>
                        <strong>What is wrong:</strong> {finding.description}
                      </div>
                      <div>
                        <strong>Why it matters:</strong> {finding.impactExplanation}
                      </div>
                      <div className={tokens.textAccent}>
                        <strong>Remediation:</strong> {finding.remediationSummary}
                      </div>
                      {finding.codeExample && (
                        <pre className="overflow-x-auto rounded border border-zinc-800 bg-zinc-950/90 p-2 font-mono text-[10px] text-zinc-200">
                          <code>{finding.codeExample}</code>
                        </pre>
                      )}
                    </div>

                    {/* Affected Nodes Accordion */}
                    {finding.nodes.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <button
                          type="button"
                          onClick={() => toggleExpanded(finding.id)}
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold ${tokens.textAccent} hover:underline ${tokens.focusRing}`}
                        >
                          {expanded ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          <span>Affected Elements ({finding.nodes.length})</span>
                        </button>

                        {expanded && (
                          <div className="space-y-1">
                            {finding.nodes.map((node) => (
                              <div
                                key={node.nodeId}
                                className={`space-y-1 rounded border p-2 text-[10px] ${tokens.subtleSurface}`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="truncate font-mono font-semibold">
                                      {node.selector}
                                    </div>
                                    <div className={tokens.textSecondary}>
                                      {node.failureSummary}
                                    </div>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      data-testid={`wis-a11y-highlight-${node.nodeId}`}
                                      onClick={() => onHighlightNode(node.nodeId)}
                                      onMouseLeave={() => onHighlightNode(null)}
                                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${tokens.btn}`}
                                    >
                                      <Eye className="h-3 w-3" />
                                      <span>Highlight</span>
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`wis-a11y-scroll-${node.nodeId}`}
                                      onClick={() => onScrollToNode(node.nodeId)}
                                      className={`rounded border px-1.5 py-0.5 ${tokens.btn}`}
                                    >
                                      Scroll
                                    </button>
                                    <button
                                      type="button"
                                      data-testid={`wis-a11y-inspect-${node.nodeId}`}
                                      onClick={() => onInspectNode(node.nodeId)}
                                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${tokens.btn}`}
                                    >
                                      <Crosshair className="h-3 w-3" />
                                      <span>Inspect</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopy(`sel-${node.nodeId}`, node.selector)
                                      }
                                      className={`rounded border px-1.5 py-0.5 ${tokens.btn}`}
                                    >
                                      {copiedKey === `sel-${node.nodeId}`
                                        ? 'Copied'
                                        : 'Copy Selector'}
                                    </button>
                                  </div>
                                </div>

                                {node.contrast && (
                                  <div className="flex flex-wrap items-center gap-2 font-mono text-[9.5px]">
                                    <span className="inline-flex items-center gap-1">
                                      <span
                                        style={{ backgroundColor: node.contrast.foreground }}
                                        className="inline-block h-2.5 w-2.5 rounded-sm border border-zinc-500"
                                      />
                                      FG {node.contrast.foreground}
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      {node.contrast.background !== 'unknown' && (
                                        <span
                                          style={{
                                            backgroundColor: node.contrast.background.split(' ')[0],
                                          }}
                                          className="inline-block h-2.5 w-2.5 rounded-sm border border-zinc-500"
                                        />
                                      )}
                                      BG {node.contrast.background}
                                    </span>
                                    <span>
                                      Ratio:{' '}
                                      <strong>
                                        {node.contrast.ratio !== null
                                          ? `${node.contrast.ratio}:1`
                                          : 'Unknown'}
                                      </strong>{' '}
                                      (req {node.contrast.requiredRatio}:1
                                      {options.includeAaaContrast && node.contrast.aaaRatio
                                        ? ` / AAA ${node.contrast.aaaRatio}:1`
                                        : ''}
                                      )
                                    </span>
                                    <span className="rounded bg-zinc-800 px-1 py-0.5">
                                      {node.contrast.backgroundSource}
                                    </span>
                                  </div>
                                )}

                                <div className="truncate rounded bg-zinc-950/75 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                                  {node.htmlSnippet}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {!report && !isAuditing && !error && (
        <div
          className={`flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border p-8 text-center text-xs ${tokens.cardSurface}`}
        >
          <ShieldAlert className="h-6 w-6 text-violet-400" />
          <div className="font-semibold">Run a WCAG 2.2 Accessibility Audit</div>
          <div className={`max-w-md text-[11px] ${tokens.textMuted}`}>
            Lazy-loads <code>axe-core</code> inside the extension isolated world and runs
            supplemental contrast, form, ARIA, keyboard, landmark, and heading checks without
            modifying the inspected page.
          </div>
          <button
            type="button"
            onClick={onRunAudit}
            className={`mt-1 inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold ${tokens.btnPrimary}`}
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Accessibility Audit</span>
          </button>
        </div>
      )}

      {isAuditing && !report && (
        <div className={`py-8 text-center text-xs ${tokens.textMuted}`}>
          <AlertTriangle className="mx-auto mb-1 h-4 w-4 text-violet-400" />
          Analyzing accessible tree, contrast, and WCAG 2.2 criteria…
        </div>
      )}
    </div>
  );
}
