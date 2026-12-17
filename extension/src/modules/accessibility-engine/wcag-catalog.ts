import type { A11yManualChecklistItem, A11ySectionCategory } from '@wis/shared-types';

export interface RuleGuidanceMeta {
  readonly category: A11ySectionCategory;
  readonly wcagCriteria: readonly string[];
  readonly impactExplanation: string;
  readonly remediationSummary: string;
  readonly codeExample?: string;
}

export const COMPLIANCE_DISCLAIMER =
  'Automated checks verify only a subset of WCAG 2.2 Level A & AA criteria and cannot certify full accessibility compliance. Screen-reader, keyboard, cognitive, and contextual checks require manual human verification.';

export const AXE_RULE_GUIDANCE: Readonly<Record<string, RuleGuidanceMeta>> = {
  'color-contrast': {
    category: 'contrast',
    wcagCriteria: ['1.4.3 Contrast (Minimum) (AA)', 'WCAG 2.2 AA'],
    impactExplanation:
      'Low contrast makes text difficult or impossible to read for users with low vision, color deficiency, or glare on mobile screens.',
    remediationSummary:
      'Increase contrast between foreground text and background to at least 4.5:1 for normal text or 3:1 for large text (24px+ normal or 18.66px+ bold).',
    codeExample:
      '/* Example AA adjustment */\n.btn-text { color: #111827; background-color: #f9fafb; }',
  },
  'color-contrast-enhanced': {
    category: 'contrast',
    wcagCriteria: ['1.4.6 Contrast (Enhanced) (AAA)'],
    impactExplanation:
      'Higher contrast improves legibility for users with severe contrast sensitivity loss.',
    remediationSummary:
      'Aim for 7:1 for normal text and 4.5:1 for large text when targeting AAA enhancement.',
  },
  'image-alt': {
    category: 'images',
    wcagCriteria: ['1.1.1 Non-text Content (A)', 'WCAG 2.2 A'],
    impactExplanation:
      'Screen readers cannot convey meaningful images without alternative text; missing alt may cause filenames to be announced.',
    remediationSummary:
      'Add a concise, descriptive alt attribute for informative images, or alt="" for purely decorative images.',
    codeExample:
      '<img src="/chart.png" alt="Quarterly revenue grew 24% in Q4" />\n<!-- Decorative: -->\n<img src="/divider.svg" alt="" />',
  },
  'svg-img-alt': {
    category: 'images',
    wcagCriteria: ['1.1.1 Non-text Content (A)'],
    impactExplanation:
      'Inline SVGs marked with role="img" need accessible text or screen readers announce an unlabeled graphic.',
    remediationSummary:
      'Add an inner <title> referenced via aria-labelledby, or set aria-label on the <svg> (or aria-hidden="true" if decorative).',
    codeExample: '<svg role="img" aria-label="Verified status badge">...</svg>',
  },
  label: {
    category: 'forms',
    wcagCriteria: ['1.3.1 Info and Relationships (A)', '4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Without an associated label, assistive technologies cannot identify what data a form control expects.',
    remediationSummary:
      'Use a native <label for="input-id"> paired with the control id, or wrap the control inside <label>.',
    codeExample:
      '<label for="email">Work Email</label>\n<input id="email" type="email" name="email" />',
  },
  'select-name': {
    category: 'forms',
    wcagCriteria: ['1.3.1 Info and Relationships (A)', '4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Unlabeled <select> dropdowns announce only generic control type without purpose.',
    remediationSummary: 'Associate a visible <label for="..."> element with the <select> element.',
  },
  'button-name': {
    category: 'keyboard',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Icon-only or empty buttons leave screen reader users hearing just "button" with no clue what clicking will do.',
    remediationSummary:
      'Provide visible button text, an aria-label, or visually hidden text inside the native <button>.',
    codeExample:
      '<button type="button" aria-label="Close dialog">\n  <svg aria-hidden="true">...</svg>\n</button>',
  },
  'link-name': {
    category: 'document',
    wcagCriteria: ['2.4.4 Link Purpose (In Context) (A)', '4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Links without discernible text prevent screen reader users navigating link lists from understanding destinations.',
    remediationSummary: 'Ensure link text or nested image alt describes where the link navigates.',
    codeExample: '<a href="/pricing">View pricing plans</a>',
  },
  'document-title': {
    category: 'document',
    wcagCriteria: ['2.4.2 Page Titled (A)'],
    impactExplanation:
      'Screen readers announce the <title> immediately on page load so users know which page or tab is active.',
    remediationSummary: 'Add a unique, descriptive non-empty <title> element inside <head>.',
    codeExample: '<title>Billing Settings — Web Inspector Studio</title>',
  },
  'html-has-lang': {
    category: 'document',
    wcagCriteria: ['3.1.1 Language of Page (A)'],
    impactExplanation:
      'Screen readers rely on <html lang> to select the correct voice pronunciation and braille rules.',
    remediationSummary: 'Add a valid BCP 47 lang attribute on the root <html> element.',
    codeExample: '<html lang="en">',
  },
  'html-lang-valid': {
    category: 'document',
    wcagCriteria: ['3.1.1 Language of Page (A)'],
    impactExplanation:
      'Invalid language codes prevent assistive tech from switching pronunciation profiles.',
    remediationSummary:
      'Use a standard BCP 47 primary language subtag such as "en", "es", or "fr-CA".',
  },
  'landmark-one-main': {
    category: 'headings-landmarks',
    wcagCriteria: ['1.3.1 Info and Relationships (A)', '2.4.1 Bypass Blocks (A)'],
    impactExplanation:
      'A single <main> landmark lets keyboard and screen reader users jump directly past repeated headers and navigation.',
    remediationSummary: 'Wrap the primary page content in one semantic <main> landmark.',
    codeExample: '<header>...</header>\n<main>...</main>\n<footer>...</footer>',
  },
  'landmark-no-duplicate-main': {
    category: 'headings-landmarks',
    wcagCriteria: ['1.3.1 Info and Relationships (A)'],
    impactExplanation:
      'Multiple visible <main> landmarks make skip-to-content navigation ambiguous.',
    remediationSummary:
      'Keep only one visible <main> element per page (or distinguish distinct regions via <section aria-label>).',
  },
  'heading-order': {
    category: 'headings-landmarks',
    wcagCriteria: ['1.3.1 Info and Relationships (A)', '2.4.6 Headings and Labels (AA)'],
    impactExplanation:
      'Skipped heading ranks make the outline harder to scan with screen reader heading shortcuts.',
    remediationSummary:
      'Follow sequential heading levels (<h1> followed by <h2>, then <h3>) rather than styling solely by visual size.',
  },
  'empty-heading': {
    category: 'headings-landmarks',
    wcagCriteria: ['1.3.1 Info and Relationships (A)', '2.4.6 Headings and Labels (AA)'],
    impactExplanation: 'Empty headings appear in assistive tech heading lists without any label.',
    remediationSummary:
      'Populate heading text or replace the empty heading tag with non-heading markup.',
  },
  'aria-roles': {
    category: 'aria',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)'],
    impactExplanation: 'Invalid ARIA roles fall back unexpectedly and strip semantic meaning.',
    remediationSummary:
      'Prefer native HTML elements (<button>, <nav>, <a>), or use a valid WAI-ARIA role.',
  },
  'aria-valid-attr': {
    category: 'aria',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Misspelled or unsupported aria-* attributes are silently ignored by screen readers.',
    remediationSummary: 'Verify the exact ARIA attribute spelling against WAI-ARIA 1.2.',
  },
  'aria-required-attr': {
    category: 'aria',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Custom ARIA widget roles omit state information unless their required ARIA properties are present.',
    remediationSummary:
      'Use the corresponding native HTML element when available, or provide all required ARIA attributes for the role.',
  },
  'aria-hidden-focus': {
    category: 'aria',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)', '2.4.3 Focus Order (A)'],
    impactExplanation:
      'Keyboard users can Tab into an element that screen readers cannot perceive because an ancestor has aria-hidden="true".',
    remediationSummary:
      'Remove focusable children from aria-hidden="true" subtrees or use inert / display:none when visually hidden.',
  },
  'duplicate-id-aria': {
    category: 'aria',
    wcagCriteria: ['4.1.2 Name, Role, Value (A)'],
    impactExplanation:
      'Duplicate IDs break aria-labelledby, aria-describedby, and <label for="..."> associations.',
    remediationSummary:
      'Make every id referenced by labels or ARIA attributes globally unique in the document root.',
  },
  tabindex: {
    category: 'keyboard',
    wcagCriteria: ['2.4.3 Focus Order (A)'],
    impactExplanation:
      'Positive tabindex values (> 0) override natural DOM reading order and disorient keyboard users.',
    remediationSummary:
      'Remove tabindex values greater than 0 and reorder DOM markup to match visual flow.',
    codeExample:
      '<!-- Prefer DOM order + tabindex="0" only for custom interactive widgets -->\n<button type="button">Action</button>',
  },
  'target-size': {
    category: 'keyboard',
    wcagCriteria: ['2.5.8 Target Size (Minimum) (WCAG 2.2 AA)'],
    impactExplanation:
      'Very small interactive targets increase mis-taps for users with motor impairments, tremor, or touch screens.',
    remediationSummary:
      'Ensure pointer targets are at least 24×24 CSS px (unless an inline text link, user-agent default, or spacing exception applies).',
  },
};

export function mapAxeTagsToWcag(tags: readonly string[]): readonly string[] {
  const wcag: string[] = [];
  for (const tag of tags) {
    const sc = /^wcag(\d)(\d)(\d+)$/i.exec(tag);
    if (sc && sc[1] && sc[2] && sc[3]) {
      wcag.push(`WCAG ${sc[1]}.${sc[2]}.${sc[3]}`);
      continue;
    }
    if (tag === 'wcag2a') wcag.push('WCAG 2.0 A');
    else if (tag === 'wcag2aa') wcag.push('WCAG 2.0 AA');
    else if (tag === 'wcag21a') wcag.push('WCAG 2.1 A');
    else if (tag === 'wcag21aa') wcag.push('WCAG 2.1 AA');
    else if (tag === 'wcag22aa') wcag.push('WCAG 2.2 AA');
  }
  return Array.from(new Set(wcag));
}

export function classifyAxeRuleCategory(
  ruleId: string,
  tags: readonly string[],
): A11ySectionCategory {
  const direct = AXE_RULE_GUIDANCE[ruleId];
  if (direct) return direct.category;
  if (ruleId.includes('contrast') || tags.includes('cat.color')) return 'contrast';
  if (ruleId.includes('alt') || ruleId.includes('img') || tags.includes('cat.text-alternatives')) {
    return 'images';
  }
  if (
    ruleId.includes('label') ||
    ruleId.includes('form') ||
    ruleId.includes('select') ||
    tags.includes('cat.forms')
  ) {
    return 'forms';
  }
  if (ruleId.includes('aria') || tags.includes('cat.aria')) return 'aria';
  if (
    ruleId.includes('heading') ||
    ruleId.includes('landmark') ||
    ruleId === 'region' ||
    tags.includes('cat.structure')
  ) {
    return 'headings-landmarks';
  }
  if (
    ruleId.includes('tabindex') ||
    ruleId.includes('focus') ||
    ruleId.includes('button') ||
    ruleId.includes('keyboard') ||
    ruleId.includes('target-size') ||
    tags.includes('cat.keyboard')
  ) {
    return 'keyboard';
  }
  return 'document';
}

export const MANUAL_REVIEW_CHECKLIST: readonly A11yManualChecklistItem[] = [
  {
    id: 'manual-keyboard-flow',
    wcagCriterion: 'WCAG 2.1.1 Keyboard & 2.1.2 No Keyboard Trap (A)',
    title: 'Full keyboard-only navigation & modal Escape flow',
    whyManual:
      'Custom JS key listeners and composite widgets cannot be safely exercised without interacting with live state.',
    howToVerify:
      'Unplug the mouse/trackpad and navigate every control with Tab, Shift+Tab, Enter, Space, Arrow keys, and Escape.',
  },
  {
    id: 'manual-focus-visible',
    wcagCriterion: 'WCAG 2.4.7 Focus Visible & 2.4.11 Focus Not Obscured (WCAG 2.2 AA)',
    title: 'Focus indicator visibility and sticky header overlap',
    whyManual:
      ':focus-visible styles may apply only dynamically on keyboard navigation and sticky headers may cover focused elements on scroll.',
    howToVerify:
      'Tab through the page and confirm every focused element shows a distinct focus outline and is never hidden behind sticky bars.',
  },
  {
    id: 'manual-alt-meaningfulness',
    wcagCriterion: 'WCAG 1.1.1 Non-text Content (A)',
    title: 'Contextual quality of alternative text & empty decorative images',
    whyManual:
      'Automated checks confirm alt exists or is empty, not whether alt text accurately conveys the author intent in context.',
    howToVerify:
      'Read alt strings alongside surrounding copy to ensure decorative images use alt="" and informative graphics convey equal purpose.',
  },
  {
    id: 'manual-color-only',
    wcagCriterion: 'WCAG 1.4.1 Use of Color (A)',
    title: 'Color is not the sole visual cue for status or links',
    whyManual:
      'Distinguishing whether a red border or green dot has companion text/icon cues requires human semantic judgment.',
    howToVerify:
      'Inspect error states, charts, active navigation tabs, and inline links in grayscale to verify non-color indicators exist.',
  },
  {
    id: 'manual-reflow-zoom',
    wcagCriterion: 'WCAG 1.4.4 Resize Text & 1.4.10 Reflow (AA)',
    title: '200% text zoom and 320px CSS reflow without clipping',
    whyManual: 'Dynamic text wrapping across breakpoints depends on live content expansion.',
    howToVerify:
      'Use browser zoom at 200% and Responsive Studio (320×568) to confirm zero clipped controls or two-dimensional scrolling.',
  },
  {
    id: 'manual-media-captions',
    wcagCriterion: 'WCAG 1.2.2 Captions & 1.2.3 Audio Description (A/AA)',
    title: 'Synchronized captions and transcripts for video/audio',
    whyManual:
      'Presence and accuracy of synchronized captions cannot be evaluated from DOM structure alone.',
    howToVerify:
      'Play embedded media and verify accurate closed captions, transcripts, and pause controls.',
  },
];
