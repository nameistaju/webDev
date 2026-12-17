import type { A11yAuditReport } from '@wis/shared-types';
import { downloadTextBlob } from '../shared/download.js';

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function formatA11yReportJson(report: A11yAuditReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatA11yReportCsv(
  report: A11yAuditReport,
  reviewedFindingIds: ReadonlySet<string> = new Set(),
): string {
  const header = [
    'Issue',
    'Severity',
    'WCAG Criterion',
    'Selector',
    'Description',
    'Status',
    'Reviewed',
  ]
    .map(escapeCsvCell)
    .join(',');

  const rows: string[] = [header];
  for (const finding of report.findings) {
    const wcag = finding.wcagCriteria.join('; ') || 'N/A';
    const reviewed = reviewedFindingIds.has(finding.id) ? 'Reviewed' : 'Unreviewed';
    if (finding.nodes.length === 0) {
      rows.push(
        [
          finding.title,
          finding.severity,
          wcag,
          'document',
          finding.description,
          finding.status,
          reviewed,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
      continue;
    }

    for (const node of finding.nodes) {
      rows.push(
        [
          finding.title,
          finding.severity,
          wcag,
          node.selector,
          node.failureSummary || finding.description,
          finding.status,
          reviewed,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }
  }

  return `${rows.join('\n')}\n`;
}

export function formatA11yReportMarkdown(
  report: A11yAuditReport,
  reviewedFindingIds: ReadonlySet<string> = new Set(),
): string {
  const lines: string[] = [];
  lines.push(`# Accessibility Audit Report — ${report.pageTitle}`);
  lines.push('');
  lines.push(`> **Notice:** ${report.complianceDisclaimer}`);
  lines.push('');
  lines.push('## Metadata & Scope');
  lines.push('');
  lines.push(`- **URL:** ${report.url}`);
  lines.push(`- **Timestamp:** ${report.auditedAt}`);
  lines.push(`- **Tool Version:** Web Inspector Studio v${report.toolVersion}`);
  lines.push(`- **Rules Engine:** ${report.engineName} (v${report.engineVersion})`);
  lines.push(
    `- **Nodes Audited:** ${report.nodesScanned}${report.scanCapReached ? ' (capped for responsiveness)' : ''}`,
  );
  lines.push('');
  lines.push('## Executive Summary');
  lines.push('');
  lines.push(`| Metric | Count |`);
  lines.push(`| :--- | :---: |`);
  lines.push(
    `| **Automated Check Score** | ${report.summary.automatedScore !== null ? `${report.summary.automatedScore}/100` : 'N/A'} |`,
  );
  lines.push(`| **Total Violations** | ${report.summary.totalViolations} |`);
  lines.push(`| Critical | ${report.summary.criticalCount} |`);
  lines.push(`| Serious | ${report.summary.seriousCount} |`);
  lines.push(`| Moderate | ${report.summary.moderateCount} |`);
  lines.push(`| Minor | ${report.summary.minorCount} |`);
  lines.push(`| **Needs Review / Incomplete** | ${report.summary.needsReviewCount} |`);
  lines.push(`| **Passed Automated Checks** | ${report.summary.passedCount} |`);
  lines.push('');
  lines.push(`*Score Formula:* ${report.summary.scoreFormulaNote}`);
  lines.push('');

  const actionable = report.findings.filter((f) => f.status !== 'pass');
  lines.push(`## Detailed Findings (${actionable.length})`);
  lines.push('');

  if (actionable.length === 0) {
    lines.push('No automated violations or review flags were detected during this scan.');
    lines.push('');
  } else {
    for (const f of actionable) {
      const reviewedBadge = reviewedFindingIds.has(f.id) ? ' [REVIEWED]' : '';
      lines.push(`### ${f.title}${reviewedBadge}`);
      lines.push('');
      lines.push(
        `- **Status:** \`${f.status}\` · **Severity:** \`${f.severity}\` · **Source:** \`${f.source}\` · **Confidence:** \`${f.confidence}\``,
      );
      lines.push(`- **WCAG:** ${f.wcagCriteria.join(', ')}`);
      lines.push(`- **What is wrong:** ${f.description}`);
      lines.push(`- **Why it matters:** ${f.impactExplanation}`);
      lines.push(`- **How to fix:** ${f.remediationSummary}`);
      if (f.codeExample) {
        lines.push('');
        lines.push('```html');
        lines.push(f.codeExample);
        lines.push('```');
      }
      if (f.nodes.length > 0) {
        lines.push('');
        lines.push(`**Affected Elements (${f.nodes.length}):**`);
        for (const n of f.nodes.slice(0, 15)) {
          lines.push(`- \`${n.selector}\` — ${n.failureSummary}`);
        }
        if (f.nodes.length > 15) {
          lines.push(`- …and ${f.nodes.length - 15} additional element(s).`);
        }
      }
      lines.push('');
    }
  }

  lines.push('## Manual Review Checklist');
  lines.push('');
  for (const item of report.manualChecklist) {
    lines.push(`- [ ] **${item.title}** (*${item.wcagCriterion}*) — ${item.howToVerify}`);
  }
  lines.push('');

  if (report.limitations.length > 0 || report.inaccessibleAreas.length > 0) {
    lines.push('## Audit Limitations & Inaccessible Areas');
    lines.push('');
    for (const lim of [...report.limitations, ...report.inaccessibleAreas]) {
      lines.push(`- ${lim}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadA11yTextReport(
  doc: Document,
  content: string,
  mimeType: string,
  filename: string,
): boolean {
  return downloadTextBlob(doc, filename, content, mimeType, 'accessibility-report.txt');
}
