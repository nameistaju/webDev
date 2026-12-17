import type {
  A11yAffectedNode,
  A11yAuditOptions,
  A11yAuditProgress,
  A11yAuditReport,
  A11yFinding,
  A11ySeverity,
} from '@wis/shared-types';
import { buildCssSelector, scanAccessibleDom, type DomNodeRegistry } from '../dom-engine/index.js';
import { runContrastSupplementalAudit } from './contrast-analyzer.js';
import { runSupplementalWcagAudit } from './supplemental-auditor.js';
import {
  AXE_RULE_GUIDANCE,
  COMPLIANCE_DISCLAIMER,
  MANUAL_REVIEW_CHECKLIST,
  classifyAxeRuleCategory,
  mapAxeTagsToWcag,
} from './wcag-catalog.js';

export interface AxeLikeNodeResult {
  readonly html: string;
  readonly impact?: string | null;
  readonly target: readonly (string | readonly string[])[];
  readonly failureSummary?: string;
}

export interface AxeLikeRuleResult {
  readonly id: string;
  readonly impact?: string | null;
  readonly tags: readonly string[];
  readonly description: string;
  readonly help: string;
  readonly helpUrl: string;
  readonly nodes: readonly AxeLikeNodeResult[];
}

export interface AxeLikeResults {
  readonly testEngine?: { readonly name?: string; readonly version?: string };
  readonly violations: readonly AxeLikeRuleResult[];
  readonly incomplete: readonly AxeLikeRuleResult[];
  readonly passes: readonly AxeLikeRuleResult[];
}

export interface AxeRunnerAdapter {
  readonly version: string;
  run(context: unknown, options: Record<string, unknown>): Promise<AxeLikeResults>;
}

const TOOL_VERSION = '0.1.0';
const MAX_DOM_NODES = 2500;

function normalizeSeverity(raw: string | null | undefined): A11ySeverity {
  switch (raw) {
    case 'critical':
    case 'serious':
    case 'moderate':
    case 'minor':
      return raw;
    default:
      return 'moderate';
  }
}

function resolveElementFromAxeTarget(
  doc: Document,
  targetPath: readonly (string | readonly string[])[],
): Element | null {
  try {
    let currentDocOrRoot: Document | ShadowRoot = doc;
    for (let i = 0; i < targetPath.length; i += 1) {
      const seg = targetPath[i];
      const selector = typeof seg === 'string' ? seg : seg?.[0];
      if (typeof selector !== 'string' || !selector) return null;
      const found: Element | null = currentDocOrRoot.querySelector(selector);
      if (!found) return null;
      if (i === targetPath.length - 1) return found;
      if (found.shadowRoot) {
        currentDocOrRoot = found.shadowRoot;
      } else if (found instanceof HTMLIFrameElement && found.contentDocument) {
        currentDocOrRoot = found.contentDocument;
      } else {
        return found;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function mapAxeRuleToFinding(
  doc: Document,
  registry: DomNodeRegistry,
  rule: AxeLikeRuleResult,
  status: 'violation' | 'incomplete' | 'pass',
): A11yFinding {
  const guidance = AXE_RULE_GUIDANCE[rule.id];
  const category = classifyAxeRuleCategory(rule.id, rule.tags);
  const wcag = guidance?.wcagCriteria ?? mapAxeTagsToWcag(rule.tags);
  const severity = normalizeSeverity(rule.impact);

  const affected: A11yAffectedNode[] = rule.nodes.slice(0, 60).map((n, idx) => {
    const el = resolveElementFromAxeTarget(doc, n.target);
    const flatSelector = n.target
      .map((part) => (Array.isArray(part) ? part.join(' ') : part))
      .join(' >> ');
    const nodeId = el ? registry.getOrAssignId(el) : `axe:${rule.id}:${idx}`;
    const selector = el ? buildCssSelector(el, false) : flatSelector || 'document';
    const tagName = el ? el.tagName.toLowerCase() : 'element';
    const text = el ? (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32) : '';
    return {
      nodeId,
      selector,
      tagName,
      label: el?.id ? `${tagName}#${el.id}` : text ? `${tagName} “${text}”` : tagName,
      htmlSnippet: (n.html || '').replace(/\s+/g, ' ').slice(0, 220),
      failureSummary:
        n.failureSummary?.replace(/^Fix (all|any) of the following:\s*/i, '').trim() ||
        rule.description,
      ...(el && typeof ShadowRoot !== 'undefined' && el.getRootNode() instanceof ShadowRoot
        ? { inShadowDom: true }
        : {}),
    };
  });

  const codeExample = guidance?.codeExample;

  return {
    id: `axe:${rule.id}:${status}`,
    ruleId: rule.id,
    title: rule.help,
    status,
    severity,
    wcagCriteria: wcag.length > 0 ? wcag : ['WCAG Best Practice'],
    category,
    source: 'axe-core',
    confidence: status === 'incomplete' ? 'manual-review' : 'confirmed',
    description: rule.description,
    impactExplanation:
      guidance?.impactExplanation ?? `Reported as ${severity} impact by axe-core (${rule.id}).`,
    remediationSummary:
      guidance?.remediationSummary ??
      (affected[0]?.failureSummary ||
        'Review element markup and ARIA/WCAG requirements via the reference link.'),
    ...(codeExample ? { codeExample } : {}),
    ...(rule.helpUrl ? { helpUrl: rule.helpUrl } : {}),
    nodes: affected,
  };
}

function yieldMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function runAccessibilityAudit(
  doc: Document,
  win: Window,
  registry: DomNodeRegistry,
  opts: {
    readonly options?: A11yAuditOptions;
    readonly signal?: AbortSignal;
    readonly onProgress?: (p: A11yAuditProgress) => void;
    readonly loadRunner?: () => Promise<AxeRunnerAdapter | null>;
    readonly ensureEngineLoaded?: () => Promise<void>;
  } = {},
): Promise<A11yAuditReport> {
  const startMs = Date.now();
  const auditOptions = opts.options ?? {};
  const includeBestPractices = auditOptions.includeBestPractices !== false;
  const includePassed = auditOptions.includePassed !== false;
  const limitations: string[] = [];

  const checkAbort = (): boolean => Boolean(opts.signal?.aborted);

  opts.onProgress?.({
    stage: 'loading-engine',
    message: 'Loading accessibility rules engine…',
    percent: 15,
  });

  if (
    !(globalThis as unknown as { __wisAxeRunner?: AxeRunnerAdapter }).__wisAxeRunner &&
    opts.ensureEngineLoaded
  ) {
    try {
      await opts.ensureEngineLoaded();
    } catch (err) {
      limitations.push(
        `Lazy axe-core injection reported: ${err instanceof Error ? err.message : 'unavailable'}.`,
      );
    }
  }

  let runner: AxeRunnerAdapter | null =
    (globalThis as unknown as { __wisAxeRunner?: AxeRunnerAdapter }).__wisAxeRunner ?? null;

  if (!runner && opts.loadRunner) {
    try {
      runner = await opts.loadRunner();
    } catch (err) {
      limitations.push(
        `Lazy axe-core injection reported: ${err instanceof Error ? err.message : 'unavailable'}.`,
      );
    }
  }

  if (!runner) {
    limitations.push(
      'axe-core runner could not be loaded in this environment; results reflect Web Inspector Studio supplemental WCAG 2.2 checks only.',
    );
  }

  if (checkAbort()) {
    return buildAbortedReport(doc, win, startMs, limitations);
  }

  await yieldMacrotask();

  // 1. Run axe-core when available (strictly excluding extension host)
  let axeResults: AxeLikeResults | null = null;
  let engineVersion = runner?.version ?? 'unavailable';

  if (runner) {
    opts.onProgress?.({
      stage: 'running-axe',
      message: `Running axe-core (${runner.version}) WCAG 2.2 checks…`,
      percent: 42,
    });
    const runTags = [
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22aa',
      ...(includeBestPractices ? ['best-practice'] : []),
    ];
    try {
      axeResults = await runner.run(doc, {
        runOnly: { type: 'tag', values: runTags },
        exclude: [['web-inspector-studio-host']],
        resultTypes: includePassed
          ? ['violations', 'incomplete', 'passes']
          : ['violations', 'incomplete'],
      });
      if (axeResults.testEngine?.version) {
        engineVersion = axeResults.testEngine.version;
      }
    } catch (err) {
      limitations.push(
        `axe-core execution failed cleanly (${err instanceof Error ? err.message : 'runtime error'}); running supplemental audit.`,
      );
    }
  }

  if (checkAbort()) {
    return buildAbortedReport(doc, win, startMs, limitations);
  }

  await yieldMacrotask();

  // 2. Bounded accessible DOM scan (reuse dom-engine traversal)
  opts.onProgress?.({
    stage: 'analyzing-contrast',
    message: 'Auditing color contrast, transparent layers, and gradients…',
    percent: 70,
  });

  const traversal = scanAccessibleDom(doc, MAX_DOM_NODES);
  const scanCapReached = traversal.nodes.length >= MAX_DOM_NODES;
  if (scanCapReached) {
    limitations.push(
      `Supplemental DOM traversal stopped at ${MAX_DOM_NODES} elements to keep the page responsive.`,
    );
  }

  const contrastFindings = runContrastSupplementalAudit(traversal.nodes, registry);

  if (checkAbort()) {
    return buildAbortedReport(doc, win, startMs, limitations);
  }

  await yieldMacrotask();

  opts.onProgress?.({
    stage: 'analyzing-structure',
    message: 'Checking ARIA, forms, keyboard order, landmarks, and headings…',
    percent: 88,
  });

  const supplementalFindings = runSupplementalWcagAudit(doc, traversal.nodes, registry);

  // Merge findings and deduplicate overlapping ruleId + status where axe-core already caught confirmed violations
  const axeViolationRuleIds = new Set((axeResults?.violations ?? []).map((v) => v.id));
  const merged: A11yFinding[] = [];

  if (axeResults) {
    for (const v of axeResults.violations) {
      if (v.nodes.length > 0) merged.push(mapAxeRuleToFinding(doc, registry, v, 'violation'));
    }
    for (const inc of axeResults.incomplete) {
      if (inc.nodes.length > 0) merged.push(mapAxeRuleToFinding(doc, registry, inc, 'incomplete'));
    }
    if (includePassed) {
      for (const p of axeResults.passes) {
        if (p.nodes.length > 0) merged.push(mapAxeRuleToFinding(doc, registry, p, 'pass'));
      }
    }
  }

  for (const extra of [...contrastFindings, ...supplementalFindings]) {
    if (extra.status === 'pass' && !includePassed) continue;
    // If axe-core already reported confirmed violations for the exact same ruleId, merge/prefer axe-core unless supplemental adds distinct needs-review insight
    if (extra.status === 'violation' && axeViolationRuleIds.has(extra.ruleId)) {
      continue;
    }
    merged.push(extra);
  }

  // Sort findings cleanly: violation (critical->minor) -> needs-review/incomplete -> pass
  const statusRank: Record<A11yFinding['status'], number> = {
    violation: 0,
    incomplete: 1,
    'needs-review': 2,
    pass: 3,
  };
  const sevRank: Record<A11ySeverity, number> = {
    critical: 0,
    serious: 1,
    moderate: 2,
    minor: 3,
  };
  merged.sort((a, b) => {
    const sDiff = statusRank[a.status] - statusRank[b.status];
    if (sDiff !== 0) return sDiff;
    return sevRank[a.severity] - sevRank[b.severity];
  });

  const violationFindings = merged.filter((f) => f.status === 'violation');
  const criticalCount = violationFindings.filter((f) => f.severity === 'critical').length;
  const seriousCount = violationFindings.filter((f) => f.severity === 'serious').length;
  const moderateCount = violationFindings.filter((f) => f.severity === 'moderate').length;
  const minorCount = violationFindings.filter((f) => f.severity === 'minor').length;
  const incompleteCount = merged.filter((f) => f.status === 'incomplete').length;
  const needsReviewCount =
    incompleteCount + merged.filter((f) => f.status === 'needs-review').length;
  const passedCount = merged.filter((f) => f.status === 'pass').length;

  // Transparent weighted automated rule score (critical=4, serious=3, moderate=2, minor=1 vs passed=2)
  const failWeight = criticalCount * 4 + seriousCount * 3 + moderateCount * 2 + minorCount * 1;
  const passWeight = passedCount * 2;
  const totalWeight = failWeight + passWeight;
  const automatedScore =
    totalWeight > 0
      ? Math.max(0, Math.min(100, Math.round((passWeight / totalWeight) * 100)))
      : null;

  opts.onProgress?.({
    stage: 'finalizing',
    message: 'Audit complete.',
    percent: 100,
  });

  return {
    auditedAt: new Date().toISOString(),
    url: win.location.href,
    pageTitle: doc.title?.trim() || win.location.hostname || 'Untitled Page',
    toolVersion: TOOL_VERSION,
    engineName: axeResults
      ? 'axe-core + Web Inspector WCAG 2.2 Supplemental'
      : 'Web Inspector WCAG 2.2 Supplemental',
    engineVersion,
    engineLoaded: Boolean(axeResults),
    aborted: false,
    durationMs: Math.max(1, Date.now() - startMs),
    nodesScanned: traversal.nodes.length,
    scanCapReached,
    summary: {
      totalViolations: violationFindings.length,
      criticalCount,
      seriousCount,
      moderateCount,
      minorCount,
      passedCount,
      incompleteCount,
      needsReviewCount,
      automatedScore,
      scoreFormulaNote:
        'Automated rule-pass ratio: 100 × (passes×2) / (passes×2 + critical×4 + serious×3 + moderate×2 + minor×1). Reflects automated checks only — not full WCAG compliance.',
    },
    findings: merged,
    manualChecklist: MANUAL_REVIEW_CHECKLIST,
    inaccessibleAreas: traversal.limitations,
    limitations,
    complianceDisclaimer: COMPLIANCE_DISCLAIMER,
  };
}

function buildAbortedReport(
  doc: Document,
  win: Window,
  startMs: number,
  limitations: readonly string[],
): A11yAuditReport {
  return {
    auditedAt: new Date().toISOString(),
    url: win.location.href,
    pageTitle: doc.title?.trim() || 'Cancelled Audit',
    toolVersion: TOOL_VERSION,
    engineName: 'Accessibility Audit',
    engineVersion: 'cancelled',
    engineLoaded: false,
    aborted: true,
    durationMs: Math.max(1, Date.now() - startMs),
    nodesScanned: 0,
    scanCapReached: false,
    summary: {
      totalViolations: 0,
      criticalCount: 0,
      seriousCount: 0,
      moderateCount: 0,
      minorCount: 0,
      passedCount: 0,
      incompleteCount: 0,
      needsReviewCount: 0,
      automatedScore: null,
      scoreFormulaNote: 'Audit cancelled before completion.',
    },
    findings: [],
    manualChecklist: MANUAL_REVIEW_CHECKLIST,
    inaccessibleAreas: [],
    limitations: [...limitations, 'Audit cancelled by user before completion.'],
    complianceDisclaimer: COMPLIANCE_DISCLAIMER,
  };
}
