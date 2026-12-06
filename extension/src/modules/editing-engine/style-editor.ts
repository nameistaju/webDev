import type { EditableStylePropertyState, InlineStyleSnapshot } from '@wis/shared-types';
import type { EditOperation } from './edit-history.js';
import type { EditSession } from './edit-session.js';
import { EDITABLE_PROPERTY_SPECS, validateCssEdit } from './edit-validation.js';

export type StyleEditApplyResult =
  | { readonly ok: true; readonly operation: EditOperation | null }
  | { readonly ok: false; readonly error: string };

export function readEditableStyleStates(
  element: Element,
  session: EditSession,
): Readonly<Record<string, EditableStylePropertyState>> {
  const computed = getComputedStyle(element);
  const inlineStyle =
    element instanceof HTMLElement || element instanceof SVGElement ? element.style : null;

  const states: Record<string, EditableStylePropertyState> = {};

  for (const spec of EDITABLE_PROPERTY_SPECS) {
    const computedValue = computed.getPropertyValue(spec.property);
    const inlineValue = inlineStyle ? inlineStyle.getPropertyValue(spec.property) : '';
    const inlinePriority = inlineStyle ? inlineStyle.getPropertyPriority(spec.property) : '';
    const tracked = session.getStyleBaseline(element, spec.property);
    const isModified =
      tracked !== null &&
      (inlineValue !== tracked.original.value || inlinePriority !== tracked.original.priority);

    states[spec.property] = {
      property: spec.property,
      category: spec.category,
      computedValue,
      inlineValue,
      inlinePriority,
      isModified,
      originalInline: tracked ? tracked.original : null,
    };
  }

  return states;
}

export function setValidatedInlineStyle(
  element: HTMLElement | SVGElement,
  property: string,
  rawValue: string,
  session: EditSession,
): StyleEditApplyResult {
  if (!element.isConnected) {
    return { ok: false, error: 'Element is no longer connected to the page' };
  }

  const validation = validateCssEdit(property, rawValue);
  if (!validation.ok) {
    return validation;
  }

  const before: InlineStyleSnapshot = {
    value: element.style.getPropertyValue(property),
    priority: element.style.getPropertyPriority(property),
  };

  session.ensureStyleBaseline(element, property);

  element.style.setProperty(property, validation.normalized, before.priority);

  const after: InlineStyleSnapshot = {
    value: element.style.getPropertyValue(property),
    priority: element.style.getPropertyPriority(property),
  };

  if (after.value === before.value && after.priority === before.priority) {
    session.updateLastAppliedStyle(element, property, after);
    return { ok: true, operation: null };
  }

  session.updateLastAppliedStyle(element, property, after);

  return {
    ok: true,
    operation: {
      kind: 'style',
      element,
      property,
      before,
      after,
    },
  };
}

export function applyInlineStyleSnapshot(
  element: HTMLElement | SVGElement,
  property: string,
  target: InlineStyleSnapshot,
  session: EditSession,
  respectExternalMutation: boolean,
): boolean {
  if (!element.isConnected) return false;

  if (respectExternalMutation) {
    const tracked = session.getStyleBaseline(element, property);
    if (tracked) {
      const currentVal = element.style.getPropertyValue(property);
      const currentPrio = element.style.getPropertyPriority(property);
      if (
        currentVal !== tracked.lastApplied.value ||
        currentPrio !== tracked.lastApplied.priority
      ) {
        // Website modified this inline style externally; preserve site's value.
        return false;
      }
    }
  }

  session.ensureStyleBaseline(element, property);
  if (target.value) {
    element.style.setProperty(property, target.value, target.priority);
  } else {
    element.style.removeProperty(property);
  }
  session.updateLastAppliedStyle(element, property, {
    value: element.style.getPropertyValue(property),
    priority: element.style.getPropertyPriority(property),
  });
  return true;
}
