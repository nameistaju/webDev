import type { ElementDimensions, ToolbarPosition, ViewportSize } from '@wis/shared-types';

export const DEFAULT_VIEWPORT_MARGIN = 12;
export const DEFAULT_WORKSPACE_GAP = 10;

export function clampToolbarPosition(
  position: ToolbarPosition,
  toolbar: ElementDimensions,
  viewport: ViewportSize,
  margin: number = DEFAULT_VIEWPORT_MARGIN,
): ToolbarPosition {
  const safeMargin = Math.max(0, margin);
  const maxX = Math.max(safeMargin, viewport.width - toolbar.width - safeMargin);
  const maxY = Math.max(safeMargin, viewport.height - toolbar.height - safeMargin);

  return {
    x: Math.round(Math.min(Math.max(position.x, safeMargin), maxX)),
    y: Math.round(Math.min(Math.max(position.y, safeMargin), maxY)),
  };
}

export function clampWorkspaceSize(
  desired: ElementDimensions,
  viewport: ViewportSize,
  minSize: ElementDimensions = { width: 320, height: 260 },
  margin: number = DEFAULT_VIEWPORT_MARGIN,
): ElementDimensions {
  const maxWidth = Math.max(240, viewport.width - margin * 2);
  const maxHeight = Math.max(200, viewport.height - margin * 2);
  const effMinW = Math.min(minSize.width, maxWidth);
  const effMinH = Math.min(minSize.height, maxHeight);

  return {
    width: Math.round(Math.min(Math.max(desired.width, effMinW), maxWidth)),
    height: Math.round(Math.min(Math.max(desired.height, effMinH), maxHeight)),
  };
}

export function getDefaultToolbarPosition(
  toolbar: ElementDimensions,
  viewport: ViewportSize,
  margin: number = DEFAULT_VIEWPORT_MARGIN,
): ToolbarPosition {
  const centeredX = Math.round((viewport.width - toolbar.width) / 2);
  const bottomY = Math.round(viewport.height - toolbar.height - margin * 2);
  return clampToolbarPosition({ x: centeredX, y: bottomY }, toolbar, viewport, margin);
}

/**
 * Places the active workspace above the floating toolbar when space permits,
 * falling back to below, beside, or centered clamped within viewport bounds.
 */
export function computeSmartWorkspacePosition(
  toolbarRect: { readonly x: number; readonly y: number } & ElementDimensions,
  workspace: ElementDimensions,
  viewport: ViewportSize,
  margin: number = DEFAULT_VIEWPORT_MARGIN,
  gap: number = DEFAULT_WORKSPACE_GAP,
): ToolbarPosition {
  const clampedSize = clampWorkspaceSize(workspace, viewport, { width: 280, height: 200 }, margin);
  const centeredX = Math.round(toolbarRect.x + toolbarRect.width / 2 - clampedSize.width / 2);

  // 1. Prefer directly above toolbar (Screenshot 1 ergonomics)
  const aboveY = toolbarRect.y - clampedSize.height - gap;
  if (aboveY >= margin) {
    return clampToolbarPosition({ x: centeredX, y: aboveY }, clampedSize, viewport, margin);
  }

  // 2. Try directly below toolbar if top space is too small
  const belowY = toolbarRect.y + toolbarRect.height + gap;
  if (belowY + clampedSize.height <= viewport.height - margin) {
    return clampToolbarPosition({ x: centeredX, y: belowY }, clampedSize, viewport, margin);
  }

  // 3. Try beside (right or left) when viewport height is tight (e.g., wide dock near bottom/top)
  const alignedY = Math.round(
    Math.min(
      Math.max(margin, toolbarRect.y + toolbarRect.height - clampedSize.height),
      Math.max(margin, viewport.height - clampedSize.height - margin),
    ),
  );
  const rightX = toolbarRect.x + toolbarRect.width + gap;
  if (rightX + clampedSize.width <= viewport.width - margin) {
    return clampToolbarPosition({ x: rightX, y: alignedY }, clampedSize, viewport, margin);
  }

  const leftX = toolbarRect.x - clampedSize.width - gap;
  if (leftX >= margin) {
    return clampToolbarPosition({ x: leftX, y: alignedY }, clampedSize, viewport, margin);
  }

  // 4. Fallback: top-center / top-margin clamped so header remains visible above or over fold
  return clampToolbarPosition({ x: centeredX, y: margin }, clampedSize, viewport, margin);
}
