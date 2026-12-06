import type { DomLayerNode, DomTreeSnapshot } from '@wis/shared-types';
import {
  buildCssSelector,
  getElementClasses,
  scanAccessibleDom,
  type DomNodeRegistry,
  type VisibilityManager,
} from '../dom-engine/index.js';

function getDirectTextPreview(element: Element): string {
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE && child.textContent) {
      const trimmed = child.textContent.trim().replace(/\s+/g, ' ');
      if (trimmed) {
        return trimmed.length > 42 ? `${trimmed.slice(0, 42)}...` : trimmed;
      }
    }
  }
  return '';
}

export function buildDomTreeSnapshot(
  topDocument: Document,
  registry: DomNodeRegistry,
  visibility: VisibilityManager,
): DomTreeSnapshot {
  const traversal = scanAccessibleDom(topDocument);
  const nodes: Record<string, DomLayerNode> = {};
  const childIdsByParent = new Map<string, string[]>();
  const rootIds: string[] = [];

  for (const entry of traversal.nodes) {
    const nodeId = registry.getOrAssignId(entry.element);
    const parentNodeId = entry.parent ? registry.getOrAssignId(entry.parent) : null;
    if (parentNodeId) {
      const siblings = childIdsByParent.get(parentNodeId) ?? [];
      siblings.push(nodeId);
      childIdsByParent.set(parentNodeId, siblings);
    } else {
      rootIds.push(nodeId);
    }

    const tagName = entry.element.tagName.toLowerCase();
    nodes[nodeId] = {
      nodeId,
      parentNodeId,
      tagName,
      elementId: entry.element.id || null,
      classes: getElementClasses(entry.element),
      selector: buildCssSelector(entry.element, false),
      textPreview: getDirectTextPreview(entry.element),
      depth: entry.depth,
      childIds: [],
      isHidden: visibility.isHidden(entry.element),
      inShadowDom: entry.inShadowDom,
      inIframe: entry.inIframe,
      isCanvas: tagName === 'canvas',
      isSvg: entry.element instanceof SVGElement,
    };
  }

  for (const [parentId, childIds] of childIdsByParent.entries()) {
    const existing = nodes[parentId];
    if (existing) {
      nodes[parentId] = { ...existing, childIds };
    }
  }

  return {
    rootIds,
    nodes,
    totalNodes: traversal.nodes.length,
    limitations: traversal.limitations,
  };
}

export function searchDomTree(
  snapshot: DomTreeSnapshot,
  rawQuery: string,
): {
  readonly matchedIds: ReadonlySet<string>;
  readonly expandedIds: ReadonlySet<string>;
} {
  const query = rawQuery.trim().toLowerCase();
  const matchedIds = new Set<string>();
  const expandedIds = new Set<string>();
  if (!query) return { matchedIds, expandedIds };

  const isIdQuery = query.startsWith('#');
  const isClassQuery = query.startsWith('.');
  const needle = isIdQuery || isClassQuery ? query.slice(1) : query;
  if (!needle) return { matchedIds, expandedIds };

  for (const node of Object.values(snapshot.nodes)) {
    let matched: boolean;
    if (isIdQuery) {
      matched = (node.elementId?.toLowerCase() ?? '').includes(needle);
    } else if (isClassQuery) {
      matched = node.classes.some((c) => c.toLowerCase().includes(needle));
    } else {
      matched =
        node.tagName.includes(needle) ||
        (node.elementId?.toLowerCase().includes(needle) ?? false) ||
        node.classes.some((c) => c.toLowerCase().includes(needle));
    }

    if (matched) {
      matchedIds.add(node.nodeId);
      let cursor = node.parentNodeId;
      while (cursor) {
        expandedIds.add(cursor);
        cursor = snapshot.nodes[cursor]?.parentNodeId ?? null;
      }
    }
  }

  return { matchedIds, expandedIds };
}
