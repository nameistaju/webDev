import type { AiInterpretationResult, AiSlopAuditReport } from '@wis/shared-types';
import { Check, Copy, Crosshair, EyeOff, RefreshCw, RotateCcw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildAntiSlopRefactorPrompt } from '../../../ai-slop-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';

interface AiSlopPanelProps {
  readonly report: AiSlopAuditReport | null;
  readonly dismissedIds: ReadonlySet<string>;
  readonly aiCritique: AiInterpretationResult | null;
  readonly isRunningAi: boolean;
  readonly canRunAi: boolean;
  readonly isDark: boolean;
  readonly onScan: () => void;
  readonly onToggleDismiss: (findingId: string) => void;
  readonly onInspectNode: (nodeId: string) => void;
  readonly onRunAiCritique?: () => Promise<void>;
}

type FilterMode = 'all' | 'objective-usability' | 'subjective-aesthetic' | 'dismissed';

function compactSelectorLabel(selector: string | undefined): string {
  if (!selector) return 'Inspect';
  const parts = selector
    .split('>')
    .map((p) => p.trim())
    .filter(Boolean);
  const short = parts
    .slice(-2)
    .join(' > ')
    .replace(/:nth-of-type\(\d+\)/g, '');
  return short.length > 36 ? `${short.slice(0, 33)}…` : short;
}

export function AiSlopPanel({
  report,
  dismissedIds,
  aiCritique,
  isRunningAi,
  canRunAi,
  isDark,
  onScan,
  onToggleDismiss,
  onInspectNode,
  onRunAiCritique,
}: AiSlopPanelProps) {
  const tokens = useMemo(() => getStudioTokens(isDark), [isDark]);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyFixPrompt = async () => {
    if (!report) return;
    const prompt = buildAntiSlopRefactorPrompt(report, dismissedIds);
    if (await copyText(prompt, panelRef.current?.getRootNode())) {
      setCopiedPrompt(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedPrompt(false), 1600);
    }
  };

  const visibleFindings = useMemo(() => {
    if (!report) return [];
    return report.findings.filter((f) => {
      const isDismissed = dismissedIds.has(f.id);
      if (filter === 'dismissed') return isDismissed;
      if (isDismissed) return false;
      if (filter === 'all') return true;
      return f.category === filter;
    });
  }, [dismissedIds, filter, report]);

  return (
    <div
      ref={panelRef}
      data-testid="wis-panel-ai-slop"
      className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="wis-slop-scan-btn"
            onClick={onScan}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[10.5px] font-medium ${tokens.btnPrimary}`}
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            <span>{report ? 'Rescan Quality' : 'Run Quality Scan'}</span>
          </button>

          {report && report.findings.length - dismissedIds.size > 0 && (
            <button
              type="button"
              data-testid="wis-slop-copy-fix-prompt"
              onClick={() => void handleCopyFixPrompt()}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              {copiedPrompt ? (
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{copiedPrompt ? 'Copied Fix Prompt' : 'Copy Fix Prompt'}</span>
            </button>
          )}

          {onRunAiCritique && canRunAi && (
            <button
              type="button"
              data-testid="wis-slop-ai-btn"
              disabled={isRunningAi}
              onClick={() => void onRunAiCritique()}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${tokens.btn}`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              <span>{isRunningAi ? 'Analyzing…' : 'Optional AI Critique'}</span>
            </button>
          )}
        </div>

        {report && (
          <span className={`text-[10px] ${tokens.textMuted}`}>
            {report.scannedNodes} nodes · {report.summary.objectiveUsabilityCount} objective ·{' '}
            {report.summary.subjectiveAestheticCount} aesthetic · {dismissedIds.size} dismissed
          </span>
        )}
      </div>

      {/* Filter Tabs */}
      {report && (
        <div className="flex flex-wrap gap-1">
          {(
            [
              ['all', `Active (${report.findings.length - dismissedIds.size})`],
              [
                'objective-usability',
                `Objective Usability (${report.summary.objectiveUsabilityCount})`,
              ],
              [
                'subjective-aesthetic',
                `Subjective Aesthetic (${report.summary.subjectiveAestheticCount})`,
              ],
              ['dismissed', `Dismissed (${dismissedIds.size})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`wis-slop-filter-${id}`}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded border px-2 py-0.5 text-[9.5px] font-medium ${
                filter === id ? tokens.pillActive : tokens.btn
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {aiCritique && (
        <div
          data-testid="wis-slop-ai-output"
          className={`space-y-1 rounded-lg border p-2 text-[10px] ${tokens.subtleSurface}`}
        >
          <div className={`font-semibold ${tokens.textAccent}`}>
            AI Design Critique ({aiCritique.provider} · {aiCritique.model})
          </div>
          <pre className="max-h-24 overflow-auto whitespace-pre-wrap font-mono text-[9.5px]">
            {aiCritique.summaryMarkdown}
          </pre>
        </div>
      )}

      {/* Findings List */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-0.5">
        {!report ? (
          <div className={`rounded-lg border p-3 text-[10.5px] ${tokens.cardSurface}`}>
            <div className="font-semibold">Evidence-Based Design Quality Inspector</div>
            <p className={`mt-1 ${tokens.textMuted}`}>
              Analyzes observable DOM/CSS patterns (typography hierarchy, spacing consistency,
              component variants, gradient/pill/shadow overuse) locally offline. Objective usability
              issues are separated from subjective aesthetic flags, and false positives can be
              dismissed.
            </p>
          </div>
        ) : visibleFindings.length === 0 ? (
          <div className={`rounded-lg border p-3 text-[10.5px] ${tokens.bannerSuccess}`}>
            {filter === 'dismissed'
              ? 'No dismissed findings.'
              : 'No active design-quality issues flagged in this view.'}
          </div>
        ) : (
          visibleFindings.map((finding) => {
            const isDismissed = dismissedIds.has(finding.id);
            return (
              <div
                key={finding.id}
                data-testid={`wis-slop-finding-${finding.ruleId}`}
                className={`space-y-1.5 rounded-lg border p-2.5 ${tokens.cardSurface}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11.5px] font-semibold leading-snug">
                        {finding.title}
                      </span>
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${
                          finding.category === 'objective-usability'
                            ? tokens.bannerError
                            : tokens.bannerWarning
                        }`}
                      >
                        {finding.category === 'objective-usability' ? 'Usability' : 'Aesthetic'}
                      </span>
                      <span className={`font-mono text-[9px] uppercase ${tokens.textMuted}`}>
                        {finding.severity}
                      </span>
                    </div>
                    <p className={`text-[10.5px] leading-relaxed ${tokens.textSecondary}`}>
                      {finding.explanation}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-testid={`wis-slop-dismiss-${finding.ruleId}`}
                    title={isDismissed ? 'Restore finding' : 'Dismiss false positive'}
                    onClick={() => onToggleDismiss(finding.id)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[9.5px] ${tokens.btn}`}
                  >
                    {isDismissed ? (
                      <>
                        <RotateCcw className="h-3 w-3" aria-hidden="true" /> Restore
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" aria-hidden="true" /> Dismiss
                      </>
                    )}
                  </button>
                </div>

                <div
                  className={`rounded-md border px-2 py-1 text-[10px] leading-snug ${tokens.subtleSurface} ${tokens.textSecondary}`}
                >
                  <span className={`font-semibold ${tokens.textAccent}`}>Fix: </span>
                  {finding.suggestion}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                  <details className="min-w-0 flex-1 text-[9.5px]">
                    <summary
                      className={`cursor-pointer select-none font-medium ${tokens.textMuted}`}
                    >
                      Evidence ({finding.evidence.length}) · {finding.confidence} confidence
                    </summary>
                    <div className={`mt-1 leading-relaxed ${tokens.textMuted}`}>
                      {finding.evidence.join(' · ')}
                    </div>
                  </details>

                  {finding.affectedNodeIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {finding.affectedNodeIds.slice(0, 3).map((nid, idx) => (
                        <button
                          key={nid}
                          type="button"
                          title={finding.affectedSelectors[idx] ?? 'Inspect element'}
                          onClick={() => onInspectNode(nid)}
                          className={`inline-flex max-w-[160px] items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] ${tokens.btn}`}
                        >
                          <Crosshair className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {compactSelectorLabel(finding.affectedSelectors[idx])}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
