import type { LayoutContainerInfo, LayoutScanResult, RectBox } from '@wis/shared-types';
import {
  buildCssSelector,
  formatElementLabel,
  getViewportRect,
  scanAccessibleDom,
  type DomNodeRegistry,
} from '../dom-engine/index.js';

function parseGridAreas(raw: string): readonly string[] {
  if (!raw || raw === 'none') return [];
  const matches = raw.match(/"([^"]+)"/g);
  if (!matches) return [];
  return matches.map((m) => m.slice(1, -1));
}

export function scanLayoutContainers(
  topDocument: Document,
  topWindow: Window,
  registry: DomNodeRegistry,
): LayoutScanResult {
  const traversal = scanAccessibleDom(topDocument);
  const containers: LayoutContainerInfo[] = [];

  for (const { element } of traversal.nodes) {
    const computed = getComputedStyle(element);
    const display = computed.display;
    const isFlex = display === 'flex' || display === 'inline-flex';
    const isGrid = display === 'grid' || display === 'inline-grid';
    if (!isFlex && !isGrid) continue;

    const rect = getViewportRect(element, topWindow);
    if (rect.width <= 0 || rect.height <= 0) continue;

    const childRects: RectBox[] = [];
    for (const child of Array.from(element.children)) {
      const childStyle = getComputedStyle(child);
      if (childStyle.display === 'none') continue;
      const cRect = getViewportRect(child, topWindow);
      if (cRect.width > 0 && cRect.height > 0) {
        childRects.push(cRect);
      }
    }

    containers.push({
      nodeId: registry.getOrAssignId(element),
      label: formatElementLabel(element),
      selector: buildCssSelector(element),
      kind: isGrid ? 'grid' : 'flex',
      rect,
      direction: isFlex ? computed.flexDirection || 'row' : computed.gridAutoFlow || 'row',
      alignItems: computed.alignItems || 'normal',
      justifyContent: computed.justifyContent || 'normal',
      wrap: isFlex ? computed.flexWrap || 'nowrap' : 'n/a',
      rowGap: computed.rowGap || '0px',
      columnGap: computed.columnGap || '0px',
      gridTemplateColumns: isGrid ? computed.gridTemplateColumns || 'none' : 'none',
      gridTemplateRows: isGrid ? computed.gridTemplateRows || 'none' : 'none',
      gridTemplateAreas: isGrid ? parseGridAreas(computed.gridTemplateAreas) : [],
      childRects,
    });
  }

  return {
    containers,
    limitations: traversal.limitations,
  };
}
