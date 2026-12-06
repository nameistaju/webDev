import type {
  ColorExtractionResult,
  DomTreeSnapshot,
  ElementInspection,
  HoverHighlightState,
  LayoutContainerInfo,
  LayoutScanResult,
  MeasurementSnapshot,
  TypographyExtractionResult,
} from '@wis/shared-types';
import {
  DomNodeRegistry,
  ElementSelectionService,
  VisibilityManager,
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
  destroy(): void;
}

export function createInspectionService(
  topDocument: Document,
  topWindow: Window,
): InspectionServicePort {
  const registry = new DomNodeRegistry();
  const visibility = new VisibilityManager();
  const listeners = new Set<InspectionStateListener>();

  let pickerMode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target' = 'idle';
  let selectedEl: Element | null = null;
  let hoveredEl: Element | null = null;
  let measurePrimaryEl: Element | null = null;
  let measureTargetEl: Element | null = null;
  let activeLayout: LayoutContainerInfo | null = null;
  let allLayouts: readonly LayoutContainerInfo[] = [];

  const emitOverlay = () => {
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

  const onViewportChange = () => {
    if (selectedEl || hoveredEl || measurePrimaryEl || activeLayout || allLayouts.length > 0) {
      if (allLayouts.length > 0) {
        allLayouts = scanLayoutContainers(topDocument, topWindow, registry).containers;
      }
      if (activeLayout) {
        const matchEl = registry.getElement(activeLayout.nodeId);
        if (matchEl) {
          const updated = scanLayoutContainers(topDocument, topWindow, registry).containers.find(
            (c) => c.nodeId === activeLayout?.nodeId,
          );
          activeLayout = updated ?? null;
        }
      }
      emitOverlay();
    }
  };

  topWindow.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
  topWindow.addEventListener('resize', onViewportChange, { passive: true });

  return {
    setPickerMode(mode) {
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
      const el = registry.getElement(nodeId);
      if (!el) return null;
      selectedEl = el;
      emitOverlay();
      return inspectElementDetails(el, registry, visibility, topDocument, topWindow);
    },
    getSelectedInspection() {
      if (!selectedEl || !selectedEl.isConnected) return null;
      return inspectElementDetails(selectedEl, registry, visibility, topDocument, topWindow);
    },
    toggleNodeHidden(nodeId) {
      const el = registry.getElement(nodeId);
      if (!el) return false;
      const hidden = visibility.toggle(el);
      emitOverlay();
      return hidden;
    },
    restoreAllHidden() {
      visibility.restoreAll();
      emitOverlay();
    },
    hoverNode(nodeId) {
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
      return measureSelectionPair(
        measurePrimaryEl ?? selectedEl,
        measureTargetEl,
        registry,
        topWindow,
      );
    },
    clearMeasurement() {
      measurePrimaryEl = null;
      measureTargetEl = null;
      emitOverlay();
    },
    scanDomTree() {
      return buildDomTreeSnapshot(topDocument, registry, visibility);
    },
    scanLayouts() {
      return scanLayoutContainers(topDocument, topWindow, registry);
    },
    highlightLayoutContainer(container, showAll = false) {
      activeLayout = container;
      allLayouts = showAll ? scanLayoutContainers(topDocument, topWindow, registry).containers : [];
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
      onViewportChange();
    },
    destroy() {
      selectionService.stop();
      visibility.restoreAll();
      topWindow.removeEventListener('scroll', onViewportChange, true);
      topWindow.removeEventListener('resize', onViewportChange);
      listeners.clear();
      registry.clear();
    },
  };
}
