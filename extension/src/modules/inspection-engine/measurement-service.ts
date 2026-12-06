import type {
  DistanceMeasurement,
  ElementPositionInfo,
  MeasurementSnapshot,
  RectBox,
} from '@wis/shared-types';
import { extractBoxModel } from '../css-engine/index.js';
import { formatElementLabel, getViewportRect, type DomNodeRegistry } from '../dom-engine/index.js';

export function computeRectDistance(a: RectBox, b: RectBox): DistanceMeasurement {
  const aRight = a.x + a.width;
  const aBottom = a.y + a.height;
  const bRight = b.x + b.width;
  const bBottom = b.y + b.height;

  const horizontalGap = b.x > aRight ? b.x - aRight : a.x > bRight ? a.x - bRight : 0;
  const verticalGap = b.y > aBottom ? b.y - aBottom : a.y > bBottom ? a.y - bBottom : 0;

  const aCx = a.x + a.width / 2;
  const aCy = a.y + a.height / 2;
  const bCx = b.x + b.width / 2;
  const bCy = b.y + b.height / 2;

  return {
    horizontalGap: Math.round(horizontalGap * 100) / 100,
    verticalGap: Math.round(verticalGap * 100) / 100,
    centerDx: Math.round((bCx - aCx) * 100) / 100,
    centerDy: Math.round((bCy - aCy) * 100) / 100,
    leftDelta: Math.round((b.x - a.x) * 100) / 100,
    topDelta: Math.round((b.y - a.y) * 100) / 100,
    rightDelta: Math.round((bRight - aRight) * 100) / 100,
    bottomDelta: Math.round((bBottom - aBottom) * 100) / 100,
  };
}

function extractPositionInfo(computed: CSSStyleDeclaration): ElementPositionInfo {
  return {
    position: computed.position || 'static',
    top: computed.top || 'auto',
    right: computed.right || 'auto',
    bottom: computed.bottom || 'auto',
    left: computed.left || 'auto',
    zIndex: computed.zIndex || 'auto',
    display: computed.display || 'block',
    rowGap: computed.rowGap || 'normal',
    columnGap: computed.columnGap || 'normal',
  };
}

export function measureSelectionPair(
  primaryEl: Element | null,
  targetEl: Element | null,
  registry: DomNodeRegistry,
  topWindow: Window,
): MeasurementSnapshot {
  if (!primaryEl || !primaryEl.isConnected) {
    return { primary: null, target: null, distance: null };
  }

  const primaryRect = getViewportRect(primaryEl, topWindow);
  const computed = getComputedStyle(primaryEl);
  const primary = {
    nodeId: registry.getOrAssignId(primaryEl),
    label: formatElementLabel(primaryEl),
    rect: primaryRect,
    boxModel: extractBoxModel(computed, primaryRect),
    positioning: extractPositionInfo(computed),
  };

  if (!targetEl || !targetEl.isConnected || targetEl === primaryEl) {
    return { primary, target: null, distance: null };
  }

  const targetRect = getViewportRect(targetEl, topWindow);
  const target = {
    nodeId: registry.getOrAssignId(targetEl),
    label: formatElementLabel(targetEl),
    rect: targetRect,
  };

  return {
    primary,
    target,
    distance: computeRectDistance(primaryRect, targetRect),
  };
}
