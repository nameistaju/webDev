import type { ElementDimensions, ToolbarPosition, ViewportSize } from '@wis/shared-types';

export const DEFAULT_VIEWPORT_MARGIN = 12;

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

export function getDefaultToolbarPosition(
  toolbar: ElementDimensions,
  viewport: ViewportSize,
  margin: number = DEFAULT_VIEWPORT_MARGIN,
): ToolbarPosition {
  const centeredX = Math.round((viewport.width - toolbar.width) / 2);
  const bottomY = Math.round(viewport.height - toolbar.height - margin * 2);
  return clampToolbarPosition({ x: centeredX, y: bottomY }, toolbar, viewport, margin);
}
