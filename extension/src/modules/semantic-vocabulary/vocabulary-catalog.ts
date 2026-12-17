export type VocabularyCategory =
  'ui-ux' | 'visual-craft' | 'layout' | 'typography' | 'motion' | 'accessibility' | 'architecture';

export interface SemanticVocabularyEntry {
  readonly id: string;
  readonly term: string;
  readonly category: VocabularyCategory;
  readonly aliases: readonly string[];
  readonly definition: string;
  readonly cssRecipe?: string;
  readonly promptTemplate: string;
}

export const SEMANTIC_VOCABULARY_CATALOG: readonly SemanticVocabularyEntry[] = [
  {
    id: 'hit-area',
    term: 'Hit Area / Touch Target',
    category: 'accessibility',
    aliases: [
      'clickable area',
      'easier to click',
      'easier to tap',
      'easier to drag',
      'small button',
      'thumb size',
      'tap target',
      'mobile tap',
      'click zone',
    ],
    definition:
      'Invisible interactive region around a control (44×44px WCAG/Apple HIG minimum) that improves usability without enlarging the visual graphic.',
    cssRecipe:
      'position: relative; /* ::after { content: ""; position: absolute; inset: -10px; } */',
    promptTemplate:
      'Increase the invisible hit area (touch target) of {{target}} to at least 44×44px using an expanded pseudo-element or padding while keeping its visual size unchanged.',
  },
  {
    id: 'glassmorphism',
    term: 'Glassmorphism / Backdrop Blur',
    category: 'visual-craft',
    aliases: [
      'frosted glass',
      'blurry background',
      'transparent card',
      'see through blur',
      'acrylic',
      'translucent surface',
      'blur behind',
    ],
    definition:
      'Translucent surface layered over a blurred backdrop with a hairline inner highlight border.',
    cssRecipe:
      'background: rgba(255, 255, 255, 0.08); backdrop-filter: blur(16px) saturate(1.4); border: 1px solid rgba(255, 255, 255, 0.16);',
    promptTemplate:
      'Style {{target}} with glassmorphism: translucent fill, backdrop-filter blur(16px) saturate(1.4), and a 1px semi-transparent hairline border.',
  },
  {
    id: 'inner-rim-highlight',
    term: 'Inner Rim Highlight / Top Specular Edge',
    category: 'visual-craft',
    aliases: [
      'less flat',
      '3d edge',
      'shiny top border',
      'bevel',
      'subtle shine',
      'card edge',
      'glass edge',
      'premium card',
    ],
    definition:
      'Subtle 1px inset top highlight simulating overhead light on dark UI surfaces and cards.',
    cssRecipe: 'box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.1);',
    promptTemplate:
      'Add a 1px top inner rim highlight (inset 0 1px 0 rgba(255,255,255,0.1)) to {{target}} to give crisp surface separation without heavy borders.',
  },
  {
    id: 'layered-elevation',
    term: 'Layered Elevation / Ambient + Key Shadow',
    category: 'visual-craft',
    aliases: [
      'better shadow',
      'floating look',
      'depth',
      'drop shadow',
      'less flat',
      'lift card',
      'realistic shadow',
    ],
    definition:
      'Combining a tight contact shadow with a wide diffused ambient shadow to convey realistic depth.',
    cssRecipe: 'box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25), 0 14px 34px -14px rgba(0, 0, 0, 0.55);',
    promptTemplate:
      'Apply layered elevation to {{target}} using a tight contact shadow plus a soft wide ambient shadow for realistic depth.',
  },
  {
    id: 'outer-glow-bloom',
    term: 'Outer Glow / Soft Bloom',
    category: 'visual-craft',
    aliases: [
      'make it glow',
      'neon glow',
      'halo',
      'ambient glow',
      'purple glow',
      'light effect',
      'bloom',
    ],
    definition:
      'Soft colored radial aura or low-opacity spread shadow around an accent element or hero focal point.',
    cssRecipe: 'box-shadow: 0 0 24px rgba(139, 92, 246, 0.28);',
    promptTemplate:
      'Add a controlled outer glow / soft bloom (20–30% opacity colored shadow or radial ambient backdrop) to {{target}} without washing out text contrast.',
  },
  {
    id: 'skeleton-loader',
    term: 'Skeleton Loader / Shimmer Placeholder',
    category: 'ui-ux',
    aliases: [
      'load faster',
      'loading state',
      'loading box',
      'placeholder animation',
      'grey bars loading',
      'perceived performance',
    ],
    definition:
      'Content-shaped placeholder with a subtle shimmer that reduces perceived wait time and prevents layout shift.',
    cssRecipe: 'background: linear-gradient(90deg, #1f1f23 25%, #2a2a31 50%, #1f1f23 75%);',
    promptTemplate:
      'Replace blank loading states in {{target}} with a content-matched skeleton loader using subtle shimmer animation and fixed dimensions to prevent CLS.',
  },
  {
    id: 'progressive-disclosure',
    term: 'Progressive Disclosure',
    category: 'ui-ux',
    aliases: [
      'too cluttered',
      'too many options',
      'hide advanced settings',
      'simpler ui',
      'clean up panel',
      'overwhelming',
      'collapsible',
    ],
    definition:
      'Showing only essential primary controls upfront while tucking secondary or advanced options into expandable disclosures.',
    promptTemplate:
      'Apply progressive disclosure to {{target}}: surface the primary action prominently and move secondary/advanced controls into a collapsible disclosure.',
  },
  {
    id: 'visual-hierarchy',
    term: 'Visual Hierarchy',
    category: 'ui-ux',
    aliases: [
      'stand out',
      'everything looks same',
      'hard to scan',
      'focal point',
      'make title pop',
      'priority',
      'scannable',
    ],
    definition:
      'Differentiating primary, secondary, and tertiary elements through deliberate scale, weight, contrast, and spacing.',
    promptTemplate:
      'Strengthen visual hierarchy in {{target}} by increasing contrast and type-scale separation between primary headings, body copy, and muted metadata.',
  },
  {
    id: 'bento-grid',
    term: 'Bento Grid Layout',
    category: 'layout',
    aliases: [
      'apple cards',
      'feature grid',
      'asymmetric cards',
      'mosaic cards',
      'dashboard cards',
      'mixed size grid',
    ],
    definition:
      'Modular CSS Grid of varied-span rounded cards with consistent internal padding, gap rhythm, and surface styling.',
    cssRecipe: 'display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px;',
    promptTemplate:
      'Organize {{target}} into a responsive Bento Grid using CSS Grid with consistent 16px gaps, varied column spans on desktop, and single-column stacking on mobile.',
  },
  {
    id: 'intrinsic-grid',
    term: 'Intrinsic Responsive Grid',
    category: 'layout',
    aliases: [
      'auto wrap grid',
      'responsive cards',
      'no media query grid',
      'fit cards automatically',
      'auto-fit',
      'auto-fill',
    ],
    definition:
      'Self-adapting CSS Grid using repeat(auto-fit, minmax(min, 1fr)) that wraps gracefully without brittle breakpoints.',
    cssRecipe:
      'display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px;',
    promptTemplate:
      'Convert {{target}} to an intrinsic responsive CSS Grid using repeat(auto-fit, minmax(260px, 1fr)) so columns adapt automatically to viewport width.',
  },
  {
    id: 'sticky-positioning',
    term: 'Sticky Positioning / Sticky Header',
    category: 'layout',
    aliases: [
      'stay on top',
      'pin while scrolling',
      'fixed navbar',
      'follow scroll',
      'pinned header',
    ],
    definition:
      'Element that scrolls normally until reaching a viewport offset, then pins in place within its containing section.',
    cssRecipe: 'position: sticky; top: 0; z-index: 20;',
    promptTemplate:
      'Use position: sticky with an explicit top offset and subtle backdrop blur on {{target}} so it stays anchored during scroll without covering unrelated modals.',
  },
  {
    id: 'whitespace-rhythm',
    term: '8pt Spacing Grid / Vertical Rhythm',
    category: 'layout',
    aliases: [
      'cramped',
      'breathing room',
      'spacing feels off',
      'padding inconsistent',
      'more space',
      'cleaner spacing',
    ],
    definition:
      'Restricting margins, paddings, and gaps to consistent multiples of 4px/8px (8, 12, 16, 24, 32, 48px) for calm visual rhythm.',
    cssRecipe: 'gap: 16px; padding: 24px;',
    promptTemplate:
      'Normalize spacing inside {{target}} to an 8pt spacing scale (8px/12px/16px/24px/32px) to create balanced vertical rhythm and breathing room.',
  },
  {
    id: 'pill-badge',
    term: 'Pill / Capsule Control',
    category: 'ui-ux',
    aliases: ['round button', 'rounded tag', 'chip', 'capsule', 'status tag', 'rounded badge'],
    definition:
      'Full-radius (9999px) compact container used sparingly for primary CTAs, filter chips, or concise status indicators.',
    cssRecipe: 'border-radius: 9999px; padding: 4px 12px;',
    promptTemplate:
      'Style {{target}} as a crisp pill/capsule control (border-radius: 9999px) with balanced horizontal padding and subtle border contrast.',
  },
  {
    id: 'line-clamp-truncation',
    term: 'Line Clamp / Text Truncation',
    category: 'typography',
    aliases: [
      'cut off text',
      'three dots',
      'ellipsis',
      'text overflow',
      'too long title',
      'limit lines',
    ],
    definition:
      'Gracefully truncating overflowing copy with an ellipsis after 1 or N lines to preserve uniform card heights.',
    cssRecipe:
      'display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;',
    promptTemplate:
      'Apply line-clamp text truncation (overflow: hidden + text-overflow: ellipsis) to {{target}} so long text never breaks container geometry.',
  },
  {
    id: 'optical-tracking',
    term: 'Tracking / Optical Letter Spacing',
    category: 'typography',
    aliases: [
      'kerning',
      'letter spacing',
      'tight heading',
      'headline spacing',
      'uppercase spacing',
      'crisp text',
    ],
    definition:
      'Negative letter-spacing (-0.02em to -0.04em) on large display headings and slight positive tracking (+0.06em) on small uppercase labels.',
    cssRecipe: 'letter-spacing: -0.025em; line-height: 1.1;',
    promptTemplate:
      'Refine optical letter spacing (tracking) on {{target}}: apply tight negative tracking (-0.025em) for display headings or +0.06em for small uppercase labels.',
  },
  {
    id: 'tabular-numerals',
    term: 'Tabular Numerals (tabular-nums)',
    category: 'typography',
    aliases: [
      'jumping numbers',
      'align numbers',
      'price alignment',
      'counter jitter',
      'metrics font',
    ],
    definition:
      'Fixed-width numeral glyphs so live counters, prices, and table columns align vertically without horizontal jitter.',
    cssRecipe: 'font-variant-numeric: tabular-nums;',
    promptTemplate:
      'Enable font-variant-numeric: tabular-nums on {{target}} so numbers align cleanly and do not jitter during updates.',
  },
  {
    id: 'fluid-typography',
    term: 'Fluid Typography (clamp)',
    category: 'typography',
    aliases: [
      'responsive text',
      'scale font size',
      'mobile heading too big',
      'smooth font resize',
      'viewport text',
    ],
    definition:
      'Smoothly scaling font sizes between mobile and desktop bounds using CSS clamp(min, preferred, max).',
    cssRecipe: 'font-size: clamp(1.75rem, 4vw, 3.5rem);',
    promptTemplate:
      'Use CSS fluid typography via clamp() on {{target}} so headings scale smoothly across mobile, tablet, and desktop viewports.',
  },
  {
    id: 'micro-interaction',
    term: 'Micro-interaction / Tactile Feedback',
    category: 'motion',
    aliases: [
      'hover effect',
      'click animation',
      'smooth button',
      'feels responsive',
      'press feedback',
      'snappy',
    ],
    definition:
      'Subtle 120–200ms GPU-composited transform/opacity transition on hover, focus, or press that confirms user input.',
    cssRecipe:
      'transition: transform 150ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms ease;',
    promptTemplate:
      'Add a fast GPU-composited micro-interaction (150ms ease-out hover/active transform & opacity feedback) to {{target}} while respecting prefers-reduced-motion.',
  },
  {
    id: 'reduced-motion',
    term: 'Prefers Reduced Motion Guard',
    category: 'accessibility',
    aliases: ['motion sickness', 'disable animation', 'accessible animation', 'too much movement'],
    definition:
      'Media query guarding decorative motion so users who opt out of animation receive instant or minimal transitions.',
    cssRecipe:
      '@media (prefers-reduced-motion: reduce) { * { animation: none; transition: none; } }',
    promptTemplate:
      'Wrap animations on {{target}} with @media (prefers-reduced-motion: reduce) so motion-sensitive users get a calm static fallback.',
  },
  {
    id: 'focus-visible-ring',
    term: 'Focus-Visible Ring (Keyboard Focus)',
    category: 'accessibility',
    aliases: [
      'keyboard outline',
      'tab navigation',
      'focus border',
      'accessible focus',
      'keyboard focus',
    ],
    definition:
      'High-contrast focus indicator shown only for keyboard navigation (:focus-visible), never suppressed without replacement.',
    cssRecipe: 'outline: 2px solid #a78bfa; outline-offset: 2px;',
    promptTemplate:
      'Add a clear :focus-visible ring (2px high-contrast outline with 2px offset) on {{target}} for accessible keyboard navigation.',
  },
  {
    id: 'wcag-contrast',
    term: 'WCAG AA Color Contrast (4.5:1 / 3:1)',
    category: 'accessibility',
    aliases: [
      'hard to read',
      'text too dim',
      'low contrast',
      'readable text',
      'dark mode text',
      'muted text',
    ],
    definition:
      'Minimum 4.5:1 luminance contrast for normal text and 3:1 for large text/UI components.',
    promptTemplate:
      'Raise foreground/background contrast on {{target}} to meet WCAG 2.2 AA (>= 4.5:1 for body text, >= 3:1 for large headings and controls).',
  },
  {
    id: 'surface-hierarchy',
    term: 'Dark Surface Elevation Hierarchy',
    category: 'visual-craft',
    aliases: [
      'dark mode layers',
      'background shades',
      'card contrast dark',
      'charcoal layers',
      'surface tokens',
    ],
    definition:
      'Stepping dark backgrounds subtly upward in lightness (canvas -> surface -> elevated control) instead of relying on harsh pure-black borders.',
    cssRecipe: '--bg-canvas: #0d0d0f; --bg-surface: #16161a; --bg-elevated: #1f1f25;',
    promptTemplate:
      'Establish a clear dark surface hierarchy around {{target}} using stepped charcoal tokens (canvas < surface < elevated) with subtle 8–12% white borders.',
  },
  {
    id: 'gradient-text',
    term: 'Gradient Text / Background-Clip Text',
    category: 'visual-craft',
    aliases: ['colorful text', 'gradient heading', 'metallic text', 'fade text color'],
    definition:
      'Clipping a linear or radial CSS gradient directly to text glyphs using background-clip: text.',
    cssRecipe:
      'background: linear-gradient(135deg, #fff 30%, #c4b5fd 100%); -webkit-background-clip: text; color: transparent;',
    promptTemplate:
      'Apply gradient text (background-clip: text with transparent fill) to {{target}} using a high-contrast fallback color.',
  },
  {
    id: 'optimistic-ui',
    term: 'Optimistic UI Update',
    category: 'architecture',
    aliases: ['instant feel', 'laggy button', 'wait for api', 'faster click', 'immediate feedback'],
    definition:
      'Updating interface state immediately upon user action and rolling back cleanly only if the async operation fails.',
    promptTemplate:
      'Implement an Optimistic UI update for {{target}}: reflect the new state immediately on click and revert with an error toast if the request fails.',
  },
  {
    id: 'separation-of-concerns',
    term: 'Separation of Concerns',
    category: 'architecture',
    aliases: [
      'cleaner code',
      'easier to maintain',
      'messy component',
      'refactor spaghetti',
      'split logic',
    ],
    definition:
      'Isolating pure domain/business logic, data fetching, and presentation UI into distinct modules with narrow interfaces.',
    promptTemplate:
      'Refactor {{target}} with strict Separation of Concerns: extract pure state/domain logic out of presentation components into dedicated modules.',
  },
  {
    id: 'layout-shift-prevention',
    term: 'CLS Prevention / Aspect-Ratio Reservation',
    category: 'ui-ux',
    aliases: [
      'page jumps',
      'image jump',
      'layout shift',
      'content moves while loading',
      'aspect ratio',
    ],
    definition:
      'Reserving explicit width/height or CSS aspect-ratio on images, embeds, and async slots so the page never jumps during load.',
    cssRecipe: 'aspect-ratio: 16 / 9; width: 100%; object-fit: cover;',
    promptTemplate:
      'Prevent Cumulative Layout Shift (CLS) on {{target}} by reserving explicit aspect-ratio / dimensions before media or async content loads.',
  },
  {
    id: 'lazy-loading',
    term: 'Lazy Loading / Below-the-Fold Deferral',
    category: 'architecture',
    aliases: ['load faster', 'heavy images', 'slow page', 'defer images', 'performance'],
    definition:
      'Deferring off-screen media and heavy components until they approach the viewport via loading="lazy" or IntersectionObserver.',
    promptTemplate:
      'Implement lazy loading for below-the-fold media and heavy panels in {{target}} while keeping above-the-fold LCP assets eager-loaded.',
  },
  {
    id: 'design-tokens',
    term: 'Semantic Design Tokens (CSS Custom Properties)',
    category: 'architecture',
    aliases: [
      'theme variables',
      'consistent colors',
      'hardcoded colors',
      'dark light mode',
      'css variables',
    ],
    definition:
      'Naming visual decisions by semantic role (--bg-surface, --text-muted) rather than raw hex values so themes scale consistently.',
    cssRecipe: ':root { --surface: #18181b; --accent: #7c3aed; }',
    promptTemplate:
      'Replace hardcoded values in {{target}} with semantic CSS custom property design tokens (--surface, --border, --text-muted, --accent).',
  },
  {
    id: 'z-index-layering',
    term: 'Stacking Context & Z-Index Scale',
    category: 'layout',
    aliases: [
      'overlapping bug',
      'behind element',
      'modal covered',
      'dropdown hidden',
      'z-index fight',
    ],
    definition:
      'Explicitly defined stacking tiers (base -> sticky -> overlay -> modal -> toast) avoiding arbitrary z-index: 99999 wars.',
    promptTemplate:
      'Fix stacking overlap on {{target}} using a deliberate z-index scale and checking parent stacking contexts (transform/opacity/isolation).',
  },
  {
    id: 'empty-error-states',
    term: 'Complete Component State Coverage',
    category: 'ui-ux',
    aliases: [
      'blank screen',
      'no data state',
      'error handling ui',
      'loading empty error',
      'edge cases',
    ],
    definition:
      'Designing deliberate default, hover, focus, loading, empty, and error states for every interactive component.',
    promptTemplate:
      'Ensure full component state coverage for {{target}}: add clear loading, empty, error (with Retry), hover, and focus-visible states.',
  },
];
