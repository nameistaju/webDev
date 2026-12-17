import type {
  AnimationKeyframeRuleInfo,
  AnimationScanResult,
  DetectedAnimationEntry,
} from '@wis/shared-types';
import { downloadTextBlob } from '../shared/download.js';
import { formatDurationMs } from './time-parser.js';

export function formatAnimationCssExport(
  entry: DetectedAnimationEntry,
  allKeyframeRules: readonly AnimationKeyframeRuleInfo[] = [],
): string {
  const lines: string[] = [
    `/* Web Inspector Studio — Exported ${entry.kind} (${entry.sourceType}) */`,
    `/* Target: ${entry.selector} */`,
  ];

  if (entry.rawCssDeclaration) {
    lines.push(`${entry.selector} {`);
    lines.push(`  ${entry.rawCssDeclaration}`);
    lines.push('}');
  } else if (entry.cssDetails) {
    lines.push(`${entry.selector} {`);
    lines.push(`  animation-name: ${entry.cssDetails.animationName};`);
    lines.push(`  animation-duration: ${formatDurationMs(entry.cssDetails.durationMs)};`);
    lines.push(`  animation-delay: ${formatDurationMs(entry.cssDetails.delayMs)};`);
    lines.push(`  animation-timing-function: ${entry.cssDetails.timingFunction};`);
    lines.push(`  animation-iteration-count: ${entry.cssDetails.iterationCount};`);
    lines.push(`  animation-direction: ${entry.cssDetails.direction};`);
    lines.push(`  animation-fill-mode: ${entry.cssDetails.fillMode};`);
    lines.push(`  animation-play-state: ${entry.cssDetails.playState};`);
    lines.push('}');
  } else if (entry.transitionDetails) {
    lines.push(`${entry.selector} {`);
    lines.push(`  transition-property: ${entry.transitionDetails.property};`);
    lines.push(`  transition-duration: ${formatDurationMs(entry.transitionDetails.durationMs)};`);
    lines.push(`  transition-delay: ${formatDurationMs(entry.transitionDetails.delayMs)};`);
    lines.push(`  transition-timing-function: ${entry.transitionDetails.timingFunction};`);
    lines.push('}');
  } else if (entry.waapiDetails) {
    lines.push(
      `/* Web Animations API target: ${entry.selector} (duration=${formatDurationMs(entry.waapiDetails.durationMs)}, delay=${formatDurationMs(entry.waapiDetails.delayMs)}, easing=${entry.waapiDetails.easing}) */`,
    );
  }

  if (entry.rawKeyframesCss) {
    lines.push('');
    lines.push(entry.rawKeyframesCss);
  } else if (entry.kind === 'css-animation') {
    const matchingRules = allKeyframeRules.filter((r) => r.name === entry.name && r.rawCssText);
    for (const rule of matchingRules) {
      if (rule.rawCssText) {
        lines.push('');
        if (rule.mediaQuery) {
          lines.push(`/* Nested inside @media ${rule.mediaQuery} (${rule.source}) */`);
        }
        lines.push(rule.rawCssText);
      }
    }
    if (matchingRules.length === 0) {
      lines.push('');
      lines.push(
        `/* @keyframes ${entry.name} could not be serialized (${entry.keyframeLimitation || 'inaccessible cross-origin stylesheet or unavailable'}). */`,
      );
    }
  }

  return lines.join('\n');
}

export function formatAnimationsJsonExport(
  result: AnimationScanResult,
  selectedEntry?: DetectedAnimationEntry | null,
): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    url: result.url,
    title: result.title,
    scannedAt: result.scannedAt,
    nodesScanned: result.nodesScanned,
    capReached: result.capReached,
    summary: result.summary,
    selectedAnimation: selectedEntry ?? null,
    animations: result.entries,
    keyframeRules: result.keyframeRules.map((k) => ({
      name: k.name,
      source: k.source,
      mediaQuery: k.mediaQuery ?? null,
      origin: k.origin,
      steps: k.steps,
    })),
    reducedMotion: result.reducedMotion,
    frameworkCues: result.frameworkCues,
    inaccessibleStylesheets: result.inaccessibleStylesheets,
    limitations: result.limitations,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function formatAnimationsMarkdownExport(
  result: AnimationScanResult,
  selectedEntry?: DetectedAnimationEntry | null,
): string {
  const lines: string[] = [
    '# Animation & Motion Analysis Report',
    '',
    `- **URL:** ${result.url}`,
    `- **Scanned At:** ${result.scannedAt}`,
    `- **DOM Nodes Scanned:** ${result.nodesScanned}${result.capReached ? ` (capped at ${result.maxNodesCap})` : ''}`,
    '',
    '## Summary',
    '',
    '| Metric | Count |',
    '| :--- | ---: |',
    `| Total Entries | ${result.summary.totalDetected} |`,
    `| Active Animations | ${result.summary.activeCount} |`,
    `| CSS Animations | ${result.summary.cssAnimations} |`,
    `| CSS Transitions (Active / Configured) | ${result.summary.activeCssTransitions} / ${result.summary.configuredCssTransitions} |`,
    `| Web Animations API | ${result.summary.webAnimations} |`,
    `| Infinite Animations | ${result.summary.infiniteCount} |`,
    `| Paused Animations | ${result.summary.pausedCount} |`,
    `| Accessible @keyframes Rules | ${result.summary.keyframeRuleCount} |`,
    '',
  ];

  if (selectedEntry) {
    lines.push(`## Selected Animation: \`${selectedEntry.name}\``);
    lines.push('');
    lines.push(`- **Type:** ${selectedEntry.kind} (${selectedEntry.sourceType})`);
    lines.push(`- **Selector:** \`${selectedEntry.selector}\``);
    lines.push(`- **Play State:** ${selectedEntry.playState}`);
    lines.push(
      `- **Timing:** duration=${formatDurationMs(selectedEntry.durationMs)}, delay=${formatDurationMs(selectedEntry.delayMs)}, iterations=${selectedEntry.iterations}, easing=\`${selectedEntry.easing}\``,
    );
    lines.push('');
    if (selectedEntry.keyframes.length > 0) {
      lines.push('### Keyframe Breakdown');
      lines.push('');
      lines.push('| Offset | Properties |');
      lines.push('| :--- | :--- |');
      for (const step of selectedEntry.keyframes) {
        const propsText = step.properties
          .map((p) => `${p.property}: ${p.value}`)
          .join('; ')
          .replace(/\|/g, '\\|');
        lines.push(`| ${step.offsetLabel} | ${propsText || '(none)'} |`);
      }
      lines.push('');
    } else if (selectedEntry.keyframeLimitation) {
      lines.push(`- **Keyframe Limitation:** ${selectedEntry.keyframeLimitation}`);
      lines.push('');
    }
    lines.push('### CSS Snippet');
    lines.push('');
    lines.push('```css');
    lines.push(formatAnimationCssExport(selectedEntry, result.keyframeRules));
    lines.push('```');
    lines.push('');
  }

  lines.push('## Reduced Motion (`prefers-reduced-motion`) Analysis');
  lines.push('');
  lines.push(
    `- **Detected Queries:** ${result.reducedMotion.queries.length} (animation overrides: ${result.reducedMotion.animationOverrideCount}, transition overrides: ${result.reducedMotion.transitionOverrideCount})`,
  );
  lines.push(`- **Assessment:** ${result.reducedMotion.reviewNotice}`);
  if (result.reducedMotion.problematicMotion.length > 0) {
    lines.push('');
    for (const item of result.reducedMotion.problematicMotion.slice(0, 20)) {
      lines.push(
        `- [${item.severity}] \`${item.name}\` on \`${item.selector}\`: ${item.reason} — *Recommendation:* ${item.recommendation}`,
      );
    }
  }
  lines.push('');

  if (result.inaccessibleStylesheets.length > 0 || result.limitations.length > 0) {
    lines.push('## Limitations & Inaccessible Resources');
    lines.push('');
    for (const sheet of result.inaccessibleStylesheets) {
      lines.push(`- Cross-origin / inaccessible stylesheet: \`${sheet}\``);
    }
    for (const lim of result.limitations) {
      lines.push(`- ${lim}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadAnimationTextFile(
  doc: Document,
  content: string,
  mimeType: string,
  filename: string,
): boolean {
  return downloadTextBlob(doc, filename, content, mimeType, 'animation-export.txt');
}
