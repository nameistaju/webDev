import type {
  ColorExtractionResult,
  DomTreeSnapshot,
  ElementInspection,
  HoverHighlightState,
  LayoutContainerInfo,
  LayoutScanResult,
  MeasurementSnapshot,
  RectBox,
  TypographyExtractionResult,
} from '@wis/shared-types';
import {
  DomNodeRegistry,
  ElementSelectionService,
  VisibilityManager,
  getViewportRect,
} from '../dom-engine/index.js';
import { extractPageColors } from './color-service.js';
import { buildDomTreeSnapshot } from './dom-layers-service.js';
import { buildHoverHighlight, inspectElementDetails } from './inspect-service.js';
import { scanLayoutContainers } from './layout-service.js';
import { measureSelectionPair } from './measurement-service.js';
import { extractPageTypography } from './typography-service.js';

export interface OverlayState {
  readonly hover: HoverHighlightState | null;
  readonly selected: HoverHighlightState | null;
  readonly measurement: MeasurementSnapshot | null;
  readonly activeLayoutContainer: LayoutContainerInfo | null;
  readonly allLayoutContainers: readonly LayoutContainerInfo[];
}

export type InspectionStateListener = (overlay: OverlayState) => void;

export interface InspectionServicePort {
  setPickerMode(mode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target'): void;
  getPickerMode(): 'idle' | 'inspect' | 'measure-primary' | 'measure-target';
  inspectNode(nodeId: string): ElementInspection | null;
  getSelectedInspection(): ElementInspection | null;
  toggleNodeHidden(nodeId: string): boolean;
  restoreAllHidden(): void;
  hoverNode(nodeId: string | null): void;
  extractColors(): ColorExtractionResult;
  extractTypography(): TypographyExtractionResult;
  getMeasurement(): MeasurementSnapshot;
  clearMeasurement(): void;
  scanDomTree(): DomTreeSnapshot;
  scanLayouts(): LayoutScanResult;
  highlightLayoutContainer(container: LayoutContainerInfo | null, showAll?: boolean): void;
  subscribeOverlay(listener: InspectionStateListener): () => void;
  refreshGeometry(): void;
  getRegistry(): DomNodeRegistry;
  destroy(): void;
}

export function createInspectionService(
  topDocument: Document,
  topWindow: Window,
): InspectionServicePort {
  const registry = new DomNodeRegistry();
  const visibility = new VisibilityManager();
  const listeners = new Set<InspectionStateListener>();

  let destroyed = false;
  let pickerMode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target' = 'idle';
  let selectedEl: Element | null = null;
  let hoveredEl: Element | null = null;
  let measurePrimaryEl: Element | null = null;
  let measureTargetEl: Element | null = null;
  let activeLayout: LayoutContainerInfo | null = null;
  let allLayouts: readonly LayoutContainerInfo[] = [];
  let cachedLayouts: readonly LayoutContainerInfo[] | null = null;
  let viewportRafId: number | null = null;

  const pruneStaleRefs = () => {
    if (selectedEl && !selectedEl.isConnected) selectedEl = null;
    if (hoveredEl && !hoveredEl.isConnected) hoveredEl = null;
    if (measurePrimaryEl && !measurePrimaryEl.isConnected) {
      measurePrimaryEl = null;
      measureTargetEl = null;
    }
    if (measureTargetEl && !measureTargetEl.isConnected) measureTargetEl = null;
  };

  const refreshContainerGeometry = (container: LayoutContainerInfo): LayoutContainerInfo | null => {
    const el = registry.getElement(container.nodeId);
    if (!el || !el.isConnected) return null;
    const rect = getViewportRect(el, topWindow);
    const childRects: RectBox[] = [];
    for (const child of Array.from(el.children)) {
      if (getComputedStyle(child).display === 'none') continue;
      const cRect = getViewportRect(child, topWindow);
      if (cRect.width > 0 && cRect.height > 0) {
        childRects.push(cRect);
      }
    }
    return { ...container, rect, childRects };
  };

  const emitOverlay = () => {
    if (destroyed) return;
    pruneStaleRefs();
    const hover = hoveredEl
      ? buildHoverHighlight(hoveredEl, registry, topDocument, topWindow)
      : null;
    const selected = selectedEl
      ? buildHoverHighlight(selectedEl, registry, topDocument, topWindow)
      : null;
    const measurement =
      measurePrimaryEl || pickerMode.startsWith('measure')
        ? measureSelectionPair(
            measurePrimaryEl,
            measureTargetEl ?? (pickerMode === 'measure-target' ? hoveredEl : null),
            registry,
            topWindow,
          )
        : null;

    const snapshot: OverlayState = {
      hover,
      selected,
      measurement,
      activeLayoutContainer: activeLayout,
      allLayoutContainers: allLayouts,
    };

    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const selectionService = new ElementSelectionService(topDocument, {
    onHover(el) {
      hoveredEl = el;
      emitOverlay();
    },
    onSelect(el) {
      if (pickerMode === 'inspect') {
        selectedEl = el;
        selectionService.stop();
        pickerMode = 'idle';
      } else if (pickerMode === 'measure-primary') {
        measurePrimaryEl = el;
        measureTargetEl = null;
        pickerMode = 'measure-target';
      } else if (pickerMode === 'measure-target') {
        measureTargetEl = el;
        selectionService.stop();
        pickerMode = 'idle';
      }
      hoveredEl = null;
      emitOverlay();
    },
    onCancel() {
      pickerMode = 'idle';
      hoveredEl = null;
      emitOverlay();
    },
  });

  const performGeometryUpdate = () => {
    if (destroyed) return;
    pruneStaleRefs();
    if (
      !selectedEl &&
      !hoveredEl &&
      !measurePrimaryEl &&
      !activeLayout &&
      allLayouts.length === 0
    ) {
      return;
    }

    if (allLayouts.length > 0) {
      allLayouts = allLayouts
        .map(refreshContainerGeometry)
        .filter((c): c is LayoutContainerInfo => c !== null);
      cachedLayouts = allLayouts;
    }
    if (activeLayout) {
      activeLayout = refreshContainerGeometry(activeLayout);
    }
    emitOverlay();
  };

  const onViewportChange = () => {
    if (destroyed) return;
    if (
      !selectedEl &&
      !hoveredEl &&
      !measurePrimaryEl &&
      !activeLayout &&
      allLayouts.length === 0
    ) {
      return;
    }
    if (viewportRafId === null) {
      viewportRafId = topWindow.requestAnimationFrame(() => {
        viewportRafId = null;
        performGeometryUpdate();
      });
    }
  };

  topWindow.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
  topWindow.addEventListener('resize', onViewportChange, { passive: true });

  return {
    setPickerMode(mode) {
      if (destroyed) return;
      pickerMode = mode;
      if (mode === 'idle') {
        selectionService.stop();
      } else {
        selectionService.start();
      }
      emitOverlay();
    },
    getPickerMode() {
      return pickerMode;
    },
    inspectNode(nodeId) {
      if (destroyed) return null;
      const el = registry.getElement(nodeId);
      if (!el) return null;
      selectedEl = el;
      emitOverlay();
      return inspectElementDetails(el, registry, visibility, topDocument, topWindow);
    },
    getSelectedInspection() {
      if (destroyed) return null;
      pruneStaleRefs();
      if (!selectedEl) return null;
      return inspectElementDetails(selectedEl, registry, visibility, topDocument, topWindow);
    },
    toggleNodeHidden(nodeId) {
      if (destroyed) return false;
      const el = registry.getElement(nodeId);
      if (!el) return false;
      const hidden = visibility.toggle(el);
      emitOverlay();
      return hidden;
    },
    restoreAllHidden() {
      if (destroyed) return;
      visibility.restoreAll();
      emitOverlay();
    },
    hoverNode(nodeId) {
      if (destroyed) return;
      hoveredEl = nodeId ? registry.getElement(nodeId) : null;
      emitOverlay();
    },
    extractColors() {
      return extractPageColors(topDocument);
    },
    extractTypography() {
      return extractPageTypography(topDocument);
    },
    getMeasurement() {
      pruneStaleRefs();
      return measureSelectionPair(
        measurePrimaryEl ?? selectedEl,
        measureTargetEl,
        registry,
        topWindow,
      );
    },
    clearMeasurement() {
      if (destroyed) return;
      measurePrimaryEl = null;
      measureTargetEl = null;
      emitOverlay();
    },
    scanDomTree() {
      return buildDomTreeSnapshot(topDocument, registry, visibility);
    },
    scanLayouts() {
      const result = scanLayoutContainers(topDocument, topWindow, registry);
      cachedLayouts = result.containers;
      return result;
    },
    highlightLayoutContainer(container, showAll = false) {
      if (destroyed) return;
      activeLayout = container;
      if (showAll) {
        if (!cachedLayouts) {
          cachedLayouts = scanLayoutContainers(topDocument, topWindow, registry).containers;
        }
        allLayouts = cachedLayouts;
      } else {
        allLayouts = [];
      }
      emitOverlay();
    },
    subscribeOverlay(listener) {
      listeners.add(listener);
      emitOverlay();
      return () => {
        listeners.delete(listener);
      };
    },
    refreshGeometry() {
      performGeometryUpdate();
    },
    getRegistry() {
      return registry;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (viewportRafId !== null) {
        topWindow.cancelAnimationFrame(viewportRafId);
        viewportRafId = null;
      }
      selectionService.stop();
      visibility.restoreAll();
      topWindow.removeEventListener('scroll', onViewportChange, true);
      topWindow.removeEventListener('resize', onViewportChange);
      selectedEl = null;
      hoveredEl = null;
      measurePrimaryEl = null;
      measureTargetEl = null;
      activeLayout = null;
      allLayouts = [];
      cachedLayouts = null;
      listeners.clear();
      registry.clear();
    },
  };
}
