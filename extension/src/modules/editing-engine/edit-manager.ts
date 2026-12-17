import type {
  EditHistoryStatus,
  EditableElementSnapshot,
  ValidationResult,
} from '@wis/shared-types';
import {
  buildCssSelector,
  formatElementLabel,
  isExtensionOwnElement,
  type DomNodeRegistry,
} from '../dom-engine/index.js';
import { EditHistory, type EditOperation } from './edit-history.js';
import { EditSession } from './edit-session.js';
import {
  applyInlineStyleSnapshot,
  readEditableStyleStates,
  setValidatedInlineStyle,
} from './style-editor.js';
import {
  applyRawTextNodeSnapshot,
  applyTextNodeChange,
  assessTextEditability,
  buildEditableTextEntries,
} from './text-editor.js';

export type EditStateListener = (status: EditHistoryStatus) => void;

export interface EditManagerPort {
  getEditableSnapshot(nodeId: string): EditableElementSnapshot | null;
  setTextNode(nodeId: string, textIndex: number, nextText: string): ValidationResult;
  setStyleProperty(
    nodeId: string,
    property: string,
    rawValue: string,
    groupKey?: string,
  ): ValidationResult;
  setStylePropertiesBatch(
    nodeId: string,
    styles: Readonly<Record<string, string>>,
    label?: string,
  ): { readonly ok: boolean; readonly errors: readonly string[] };
  resetStyleProperty(nodeId: string, property: string): void;
  resetText(nodeId: string): void;
  resetElement(nodeId: string): void;
  resetAllPageEdits(): void;
  undo(): boolean;
  redo(): boolean;
  getHistoryStatus(): EditHistoryStatus;
  subscribe(listener: EditStateListener): () => void;
  destroy(): void;
}

export function createEditManager(
  registry: DomNodeRegistry,
  onDomMutated: () => void,
): EditManagerPort {
  const session = new EditSession();
  const history = new EditHistory();
  const listeners = new Set<EditStateListener>();
  let destroyed = false;

  const getHistoryStatus = (): EditHistoryStatus => ({
    canUndo: history.canUndo(),
    canRedo: history.canRedo(),
    undoCount: history.getUndoCount(),
    redoCount: history.getRedoCount(),
    undoLabel: history.getUndoLabel(),
    redoLabel: history.getRedoLabel(),
    totalEditedElements: session.getModifiedElementCount(),
    totalActiveEdits: session.getTotalActiveEditCount(),
  });

  const emit = () => {
    if (destroyed) return;
    const status = getHistoryStatus();
    for (const listener of listeners) {
      listener(status);
    }
    onDomMutated();
  };

  return {
    getEditableSnapshot(nodeId) {
      if (destroyed) return null;
      const el = registry.getElement(nodeId);
      if (!el || !el.isConnected || isExtensionOwnElement(el)) return null;

      const assessment = assessTextEditability(el);
      const textNodes = buildEditableTextEntries(assessment, session);
      const styles = readEditableStyleStates(el, session);
      const modifiedStyleCount = Object.values(styles).filter((s) => s.isModified).length;
      const modifiedTextCount = textNodes.filter((t) => t.currentText !== t.originalText).length;

      return {
        nodeId,
        label: formatElementLabel(el),
        tagName: el.tagName.toLowerCase(),
        selector: buildCssSelector(el),
        isConnected: el.isConnected,
        textCapability: assessment.capability,
        textReason: assessment.reason,
        textNodes,
        styles,
        modifiedStyleCount,
        modifiedTextCount,
      };
    },

    setTextNode(nodeId, textIndex, nextText) {
      if (destroyed) return { ok: false, error: 'Editing session is closed' };
      const el = registry.getElement(nodeId);
      if (!el || !el.isConnected) {
        return { ok: false, error: 'Element is no longer in the document' };
      }
      const assessment = assessTextEditability(el);
      if (assessment.capability === 'unsafe') {
        return { ok: false, error: assessment.reason ?? 'Element cannot be safely edited' };
      }
      const targetNode = assessment.nodes[textIndex];
      if (!targetNode) {
        return { ok: false, error: 'Target text node was not found' };
      }

      const op = applyTextNodeChange(targetNode, nextText, session);
      if (op) {
        history.push(`Edit text on ${formatElementLabel(el)}`, [op], `text:${nodeId}:${textIndex}`);
        emit();
      }
      return { ok: true, normalized: nextText };
    },

    setStyleProperty(nodeId, property, rawValue, groupKey) {
      if (destroyed) return { ok: false, error: 'Editing session is closed' };
      const el = registry.getElement(nodeId);
      if (
        !el ||
        !el.isConnected ||
        isExtensionOwnElement(el) ||
        !(el instanceof HTMLElement || el instanceof SVGElement)
      ) {
        return { ok: false, error: 'Element cannot be styled' };
      }

      const res = setValidatedInlineStyle(el, property, rawValue, session);
      if (!res.ok) return { ok: false, error: res.error };

      if (res.operation) {
        history.push(
          `Set ${property} on ${formatElementLabel(el)}`,
          [res.operation],
          groupKey ?? null,
        );
        emit();
      }
      return {
        ok: true,
        normalized: res.operation?.kind === 'style' ? res.operation.after.value : rawValue.trim(),
      };
    },

    setStylePropertiesBatch(nodeId, styles, label) {
      if (destroyed) return { ok: false, errors: ['Editing session is closed'] };
      const el = registry.getElement(nodeId);
      if (
        !el ||
        !el.isConnected ||
        isExtensionOwnElement(el) ||
        !(el instanceof HTMLElement || el instanceof SVGElement)
      ) {
        return { ok: false, errors: ['Element cannot be styled'] };
      }

      const ops: EditOperation[] = [];
      const errors: string[] = [];
      for (const [property, rawValue] of Object.entries(styles)) {
        const res = setValidatedInlineStyle(el, property, rawValue, session);
        if (!res.ok) {
          errors.push(`${property}: ${res.error}`);
        } else if (res.operation) {
          ops.push(res.operation);
        }
      }

      if (ops.length > 0) {
        history.push(label ?? `Arrange ${formatElementLabel(el)}`, ops, null);
        emit();
      }
      return { ok: errors.length === 0, errors };
    },

    resetStyleProperty(nodeId, property) {
      if (destroyed) return;
      const el = registry.getElement(nodeId);
      if (!el || !el.isConnected || !(el instanceof HTMLElement || el instanceof SVGElement)) {
        return;
      }
      const tracked = session.getStyleBaseline(el, property);
      if (!tracked) return;

      const before = {
        value: el.style.getPropertyValue(property),
        priority: el.style.getPropertyPriority(property),
      };
      if (
        before.value === tracked.original.value &&
        before.priority === tracked.original.priority
      ) {
        return;
      }

      const applied = applyInlineStyleSnapshot(el, property, tracked.original, session, true);
      if (applied) {
        history.push(`Reset ${property} on ${formatElementLabel(el)}`, [
          {
            kind: 'style',
            element: el,
            property,
            before,
            after: tracked.original,
          },
        ]);
        emit();
      }
    },

    resetText(nodeId) {
      if (destroyed) return;
      const el = registry.getElement(nodeId);
      if (!el || !el.isConnected) return;
      const assessment = assessTextEditability(el);
      const ops: EditOperation[] = [];

      for (const textNode of assessment.nodes) {
        const originalText = session.getOriginalText(textNode);
        if (originalText === null) continue;
        const beforeText = textNode.nodeValue ?? '';
        if (beforeText === originalText) continue;
        if (applyRawTextNodeSnapshot(textNode, originalText, session)) {
          ops.push({
            kind: 'text',
            textNode,
            beforeText,
            afterText: originalText,
          });
        }
      }

      if (ops.length > 0) {
        history.push(`Reset text on ${formatElementLabel(el)}`, ops);
        emit();
      }
    },

    resetElement(nodeId) {
      if (destroyed) return;
      const el = registry.getElement(nodeId);
      if (!el || !el.isConnected) return;

      const ops: EditOperation[] = [];
      if (el instanceof HTMLElement || el instanceof SVGElement) {
        for (const prop of session.getModifiedPropertiesForElement(el)) {
          const tracked = session.getStyleBaseline(el, prop);
          if (!tracked) continue;
          const before = {
            value: el.style.getPropertyValue(prop),
            priority: el.style.getPropertyPriority(prop),
          };
          if (applyInlineStyleSnapshot(el, prop, tracked.original, session, true)) {
            ops.push({
              kind: 'style',
              element: el,
              property: prop,
              before,
              after: tracked.original,
            });
          }
        }
      }

      const assessment = assessTextEditability(el);
      for (const textNode of assessment.nodes) {
        const originalText = session.getOriginalText(textNode);
        if (originalText === null) continue;
        const beforeText = textNode.nodeValue ?? '';
        if (
          beforeText !== originalText &&
          applyRawTextNodeSnapshot(textNode, originalText, session)
        ) {
          ops.push({
            kind: 'text',
            textNode,
            beforeText,
            afterText: originalText,
          });
        }
      }

      if (ops.length > 0) {
        history.push(`Reset ${formatElementLabel(el)}`, ops);
        emit();
      }
    },

    resetAllPageEdits() {
      if (destroyed) return;
      const ops: EditOperation[] = [];

      for (const el of session.getTrackedElements()) {
        for (const prop of session.getModifiedPropertiesForElement(el)) {
          const tracked = session.getStyleBaseline(el, prop);
          if (!tracked) continue;
          const before = {
            value: el.style.getPropertyValue(prop),
            priority: el.style.getPropertyPriority(prop),
          };
          if (applyInlineStyleSnapshot(el, prop, tracked.original, session, true)) {
            ops.push({
              kind: 'style',
              element: el,
              property: prop,
              before,
              after: tracked.original,
            });
          }
        }
      }

      for (const textNode of session.getTrackedTextNodes()) {
        const originalText = session.getOriginalText(textNode);
        if (originalText === null) continue;
        const beforeText = textNode.nodeValue ?? '';
        if (
          beforeText !== originalText &&
          applyRawTextNodeSnapshot(textNode, originalText, session)
        ) {
          ops.push({
            kind: 'text',
            textNode,
            beforeText,
            afterText: originalText,
          });
        }
      }

      if (ops.length > 0) {
        history.push('Reset all page edits', ops);
        emit();
      }
    },

    undo() {
      if (destroyed) return false;
      const entry = history.popUndo();
      if (!entry) return false;

      for (let i = entry.operations.length - 1; i >= 0; i -= 1) {
        const op = entry.operations[i]!;
        if (op.kind === 'style') {
          if (!op.element.isConnected) continue;
          applyInlineStyleSnapshot(op.element, op.property, op.before, session, true);
        } else {
          if (!op.textNode.isConnected) continue;
          applyRawTextNodeSnapshot(op.textNode, op.beforeText, session);
        }
      }
      emit();
      return true;
    },

    redo() {
      if (destroyed) return false;
      const entry = history.popRedo();
      if (!entry) return false;

      for (const op of entry.operations) {
        if (op.kind === 'style') {
          if (!op.element.isConnected) continue;
          applyInlineStyleSnapshot(op.element, op.property, op.after, session, false);
        } else {
          if (!op.textNode.isConnected) continue;
          applyRawTextNodeSnapshot(op.textNode, op.afterText, session);
        }
      }
      emit();
      return true;
    },

    getHistoryStatus,

    subscribe(listener) {
      listeners.add(listener);
      listener(getHistoryStatus());
      return () => {
        listeners.delete(listener);
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;
      listeners.clear();
      session.clear();
      history.clear();
    },
  };
}
