import type { ArrangeConflictWarning, ArrangeLayoutSnapshot } from '@wis/shared-types';
import {
  buildCssSelector,
  isExtensionOwnElement,
  type DomNodeRegistry,
} from '../dom-engine/index.js';
import type { EditManagerPort } from '../editing-engine/index.js';

export type ArrangePreviewState = {
  readonly element: HTMLElement;
  readonly originals: ReadonlyMap<string, { readonly value: string; readonly priority: string }>;
};

export function inspectArrangeLayout(
  nodeId: string,
  registry: DomNodeRegistry,
  win: Window,
): ArrangeLayoutSnapshot | null {
  const el = registry.getElement(nodeId);
  if (!el || !el.isConnected || !(el instanceof HTMLElement) || isExtensionOwnElement(el)) {
    return null;
  }

  const cs = win.getComputedStyle(el);
  const parentEl = el.parentElement;
  const parentDisplay = parentEl ? win.getComputedStyle(parentEl).display : 'block';

  const isFlexContainer = cs.display === 'flex' || cs.display === 'inline-flex';
  const isGridContainer = cs.display === 'grid' || cs.display === 'inline-grid';
  const parentIsFlexOrGrid =
    parentDisplay === 'flex' ||
    parentDisplay === 'inline-flex' ||
    parentDisplay === 'grid' ||
    parentDisplay === 'inline-grid';

  const conflicts: ArrangeConflictWarning[] = [];
  if (cs.display === 'inline') {
    conflicts.push({
      code: 'inline-element-layout',
      message:
        'Element is display: inline. Switch to flex, grid, or inline-block to control alignment and spacing.',
    });
  } else if (!isFlexContainer && !isGridContainer) {
    conflicts.push({
      code: 'non-flex-grid-container',
      message:
        'Container is not Flexbox or Grid. Alignment, distribution, and gap controls require display: flex or grid.',
    });
  }
  if (cs.position === 'static') {
    conflicts.push({
      code: 'static-position-offset',
      message:
        'Position is static; top/left offsets only take effect on relative, absolute, fixed, or sticky.',
    });
  }
  if (!parentIsFlexOrGrid) {
    conflicts.push({
      code: 'non-flex-grid-parent',
      message: 'Parent is not Flexbox or Grid; align-self and order will not affect this item.',
    });
  }

  return {
    nodeId,
    selector: buildCssSelector(el),
    tagName: el.tagName.toLowerCase(),
    display: cs.display || 'block',
    position: cs.position || 'static',
    flexDirection: cs.flexDirection || 'row',
    flexWrap: cs.flexWrap || 'nowrap',
    justifyContent: cs.justifyContent || 'normal',
    alignItems: cs.alignItems || 'normal',
    justifyItems: cs.justifyItems || 'normal',
    gap: cs.gap && cs.gap !== 'normal' ? cs.gap : '0px',
    rowGap: cs.rowGap && cs.rowGap !== 'normal' ? cs.rowGap : '0px',
    columnGap: cs.columnGap && cs.columnGap !== 'normal' ? cs.columnGap : '0px',
    gridTemplateColumns: cs.gridTemplateColumns || 'none',
    alignSelf: cs.alignSelf || 'auto',
    order: cs.order || '0',
    top: cs.top || 'auto',
    left: cs.left || 'auto',
    parentDisplay,
    childCount: el.children.length,
    isFlexContainer,
    isGridContainer,
    parentIsFlexOrGrid,
    conflicts,
  };
}

export function createArrangePreviewController(registry: DomNodeRegistry) {
  let activePreview: ArrangePreviewState | null = null;

  const clearPreview = (): void => {
    if (!activePreview) return;
    const { element, originals } = activePreview;
    if (element.isConnected) {
      for (const [prop, orig] of originals.entries()) {
        if (orig.value) {
          element.style.setProperty(prop, orig.value, orig.priority);
        } else {
          element.style.removeProperty(prop);
        }
      }
    }
    activePreview = null;
  };

  const previewPatch = (nodeId: string, styles: Readonly<Record<string, string>>): boolean => {
    clearPreview();
    const el = registry.getElement(nodeId);
    if (!el || !el.isConnected || !(el instanceof HTMLElement) || isExtensionOwnElement(el)) {
      return false;
    }
    const originals = new Map<string, { readonly value: string; readonly priority: string }>();
    for (const [prop, val] of Object.entries(styles)) {
      originals.set(prop, {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      });
      el.style.setProperty(prop, val);
    }
    activePreview = { element: el, originals };
    return true;
  };

  const applyPatch = (
    nodeId: string,
    styles: Readonly<Record<string, string>>,
    editManager: EditManagerPort,
  ): { readonly ok: boolean; readonly errors: readonly string[] } => {
    clearPreview();
    return editManager.setStylePropertiesBatch(nodeId, styles, 'Arrange layout');
  };

  return {
    previewPatch,
    clearPreview,
    applyPatch,
    hasActivePreview: () => activePreview !== null,
  };
}
