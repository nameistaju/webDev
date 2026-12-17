import type { FrameworkMotionCue } from '@wis/shared-types';
import { buildCssSelector } from '../dom-engine/index.js';

/**
 * Conservatively identifies DOM/WAAPI cues commonly associated with animation libraries.
 * Every returned entry is explicitly flagged `confirmed: false` because browser-level inspection
 * alone cannot prove internal framework controller ownership or recover framework timeline graphs.
 */
export function detectFrameworkMotionCues(
  elements: readonly Element[],
  waapiIds: readonly string[],
): readonly FrameworkMotionCue[] {
  const cues: FrameworkMotionCue[] = [];
  const seenFrameworks = new Set<string>();

  const addCue = (cue: FrameworkMotionCue) => {
    const key = `${cue.framework}::${cue.signalType}`;
    if (seenFrameworks.has(key)) return;
    seenFrameworks.add(key);
    cues.push(cue);
  };

  for (const rawId of waapiIds) {
    const lower = rawId.toLowerCase();
    if (lower.includes('framer')) {
      addCue({
        framework: 'framer-motion',
        signalType: 'waapi-id',
        evidence: `WAAPI animation id "${rawId}" suggests Framer Motion runtime scheduling (inferred; unverified runtime ownership).`,
        confirmed: false,
      });
    } else if (lower.includes('motion')) {
      addCue({
        framework: 'motion-one',
        signalType: 'waapi-id',
        evidence: `WAAPI animation id "${rawId}" suggests Motion runtime scheduling (inferred; unverified runtime ownership).`,
        confirmed: false,
      });
    }
  }

  for (const el of elements) {
    if (el.hasAttribute('data-framer-portal-id') || el.hasAttribute('data-projection-id')) {
      addCue({
        framework: 'framer-motion',
        signalType: 'dom-attribute',
        evidence: `Element ${buildCssSelector(el)} carries Framer Motion projection attributes; only DOM/WAAPI effects are directly observable.`,
        confirmed: false,
      });
    }

    if ('_gsap' in el || el.hasAttribute('data-gsap') || el.hasAttribute('data-gsap-id')) {
      addCue({
        framework: 'gsap',
        signalType: 'dom-attribute',
        evidence: `Element ${buildCssSelector(el)} exhibits GSAP metadata attributes; JS-driven frame updates outside CSS/WAAPI are not directly scrubbable.`,
        confirmed: false,
      });
    }

    const tag = el.tagName.toLowerCase();
    if (tag === 'lottie-player' || tag === 'dotlottie-player' || el.hasAttribute('data-lottie')) {
      addCue({
        framework: 'lottie',
        signalType: 'canvas-svg',
        evidence: `Element ${buildCssSelector(el)} matches Lottie player markup; vector/canvas frame timelines live inside the player rather than CSS/WAAPI unless WAAPI-driven.`,
        confirmed: false,
      });
    }
  }

  return cues;
}
