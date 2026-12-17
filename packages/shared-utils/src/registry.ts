import type { ToolDefinition, ToolId } from '@wis/shared-types';

export const TOOL_REGISTRY: readonly ToolDefinition[] = [
  // 14 Original Toolbar Tools
  {
    id: 'inspect',
    label: 'Inspect',
    shortLabel: 'Inspect',
    group: 'main',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'I',
    description: 'Inspect DOM elements, box model, computed CSS, and matched rules.',
  },
  {
    id: 'clone-page',
    label: 'Clone Page',
    shortLabel: 'Clone',
    group: 'main',
    status: 'ready',
    plannedPhase: 4,
    shortcutHint: 'K',
    description:
      'Reconstruct websites into React + TypeScript + Vite projects via local companion or extension fallback.',
  },
  {
    id: 'design-md',
    label: 'Design MD',
    shortLabel: 'Design MD',
    group: 'main',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'D',
    description: 'Generate structured Design System Markdown documentation and export .md.',
  },
  {
    id: 'assets',
    label: 'Assets',
    shortLabel: 'Assets',
    group: 'main',
    status: 'ready',
    plannedPhase: 3,
    shortcutHint: 'A',
    description: 'Discover and download images, SVGs, fonts, and media assets.',
  },
  {
    id: 'colors',
    label: 'Colors',
    shortLabel: 'Colors',
    group: 'main',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'C',
    description: 'Extract color palettes, CSS variables, and WCAG contrast pairs.',
  },
  {
    id: 'fonts',
    label: 'Fonts',
    shortLabel: 'Fonts',
    group: 'main',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'F',
    description: 'Inspect loaded font families, @font-face declarations, and type scales.',
  },
  {
    id: 'measure',
    label: 'Measure',
    shortLabel: 'Measure',
    group: 'main',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'M',
    description: 'Measure element dimensions, spacing distances, padding, and margins.',
  },
  {
    id: 'edit-text',
    label: 'Edit Text',
    shortLabel: 'Edit Text',
    group: 'main',
    status: 'ready',
    plannedPhase: 3,
    shortcutHint: 'T',
    description: 'Edit visible website copy inline with full undo/redo history.',
  },
  {
    id: 'capture',
    label: 'Capture',
    shortLabel: 'Capture',
    group: 'main',
    status: 'ready',
    plannedPhase: 3,
    shortcutHint: 'P',
    description: 'Capture viewport, full-page stitched, and region screenshots locally.',
  },
  {
    id: 'responsive',
    label: 'Responsive',
    shortLabel: 'Responsive',
    group: 'main',
    status: 'ready',
    plannedPhase: 4,
    shortcutHint: 'R',
    description: 'Test breakpoints, viewport presets, overflow issues, and layout changes.',
  },
  {
    id: 'arrange',
    label: 'Arrange',
    shortLabel: 'Arrange',
    group: 'main',
    status: 'ready',
    plannedPhase: 4,
    shortcutHint: 'O',
    description:
      'Visually adjust layout gaps, flex/grid alignment, and positioning with undo/redo.',
  },
  {
    id: 'swap-font',
    label: 'Swap Font',
    shortLabel: 'Swap Font',
    group: 'main',
    status: 'ready',
    plannedPhase: 4,
    shortcutHint: 'W',
    description:
      'Preview and swap page or system font families while preserving typography metrics.',
  },
  {
    id: 'ai-slop',
    label: 'AI Slop',
    shortLabel: 'AI Slop',
    group: 'main',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'Q',
    description:
      'Evidence-backed design-quality audit separating usability issues from aesthetic flags.',
  },
  {
    id: 'tech-stack',
    label: 'Tech Stack',
    shortLabel: 'Tech Stack',
    group: 'main',
    status: 'ready',
    plannedPhase: 3,
    shortcutHint: 'X',
    description:
      'Conservative detection of frontend frameworks, styling, animation, icons, and CMS.',
  },

  // 7 Additional Tools (Expandable Drawer)
  {
    id: 'flex-grid',
    label: 'Flex & Grid',
    shortLabel: 'Flex/Grid',
    group: 'more',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'G',
    description: 'Visualize CSS Flexbox and Grid tracks, gaps, areas, and line numbers.',
  },
  {
    id: 'a11y',
    label: 'Accessibility',
    shortLabel: 'A11y',
    group: 'more',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'Y',
    description:
      'Audit WCAG 2.2 compliance via lazy-loaded axe-core, contrast, keyboard, and ARIA checks.',
  },
  {
    id: 'design-system',
    label: 'Design System',
    shortLabel: 'Tokens',
    group: 'more',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'S',
    description:
      'Extract Design System tokens (W3C DTCG JSON, CSS variables), components, and provenance.',
  },
  {
    id: 'visual-diff',
    label: 'Visual Diff',
    shortLabel: 'Compare',
    group: 'more',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'V',
    description: 'Compare captures or uploaded screenshots side-by-side, split, overlay, or diff.',
  },
  {
    id: 'dom-layers',
    label: 'DOM Layers',
    shortLabel: 'Layers',
    group: 'more',
    status: 'ready',
    plannedPhase: 2,
    shortcutHint: 'L',
    description: 'Explore DOM tree hierarchy, z-index stacking contexts, and visibility.',
  },
  {
    id: 'animations',
    label: 'Animations',
    shortLabel: 'Motion',
    group: 'more',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'N',
    description:
      'Inspect CSS animations, transitions, Web Animations API timelines, keyframes, and reduced-motion rules.',
  },
  {
    id: 'asset-library',
    label: 'Asset Library',
    shortLabel: 'Library',
    group: 'more',
    status: 'ready',
    plannedPhase: 5,
    shortcutHint: 'B',
    description:
      'Browse, organize into local collections, inspect duplicates, preview, and bulk-export assets.',
  },
] as const;

export const MAIN_TOOLS: readonly ToolDefinition[] = TOOL_REGISTRY.filter(
  (tool) => tool.group === 'main',
);

export const ADDITIONAL_TOOLS: readonly ToolDefinition[] = TOOL_REGISTRY.filter(
  (tool) => tool.group === 'more',
);

export function getToolById(id: ToolId): ToolDefinition {
  const found = TOOL_REGISTRY.find((tool) => tool.id === id);
  if (!found) {
    throw new Error(`Unknown tool id: ${id}`);
  }
  return found;
}

export function isToolId(value: unknown): value is ToolId {
  return typeof value === 'string' && TOOL_REGISTRY.some((tool) => tool.id === value);
}
