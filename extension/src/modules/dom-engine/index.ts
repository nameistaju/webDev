export { DomNodeRegistry } from './node-registry.js';
export { VisibilityManager } from './visibility.js';
export {
  buildBreadcrumbs,
  buildCssSelector,
  buildXPath,
  escapeCssIdentifier,
  formatElementLabel,
  getElementClasses,
  getParentAcrossBoundaries,
  isInIframe,
  isInShadowRoot,
} from './selector.js';
export {
  EXTENSION_HOST_TAG,
  elementFromPointDeep,
  getViewportRect,
  isExtensionOwnElement,
  scanAccessibleDom,
  type DomTraversalResult,
  type TraversedNode,
} from './traversal.js';
export { ElementSelectionService, type SelectionCallbacks } from './selection-service.js';
