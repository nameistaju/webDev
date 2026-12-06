import type { InlineStyleSnapshot } from '@wis/shared-types';

export interface TrackedStyleState {
  readonly original: InlineStyleSnapshot;
  lastApplied: InlineStyleSnapshot;
}

export interface TrackedTextState {
  readonly originalText: string;
}

export class EditSession {
  private readonly elementStyles = new Map<Element, Map<string, TrackedStyleState>>();
  private readonly textNodes = new Map<Text, TrackedTextState>();

  pruneDisconnected(): void {
    for (const el of Array.from(this.elementStyles.keys())) {
      if (!el.isConnected) {
        this.elementStyles.delete(el);
      }
    }
    for (const node of Array.from(this.textNodes.keys())) {
      if (!node.isConnected) {
        this.textNodes.delete(node);
      }
    }
  }

  ensureStyleBaseline(element: HTMLElement | SVGElement, property: string): TrackedStyleState {
    let propMap = this.elementStyles.get(element);
    if (!propMap) {
      propMap = new Map();
      this.elementStyles.set(element, propMap);
    }
    const existing = propMap.get(property);
    if (existing) {
      return existing;
    }

    const original: InlineStyleSnapshot = {
      value: element.style.getPropertyValue(property),
      priority: element.style.getPropertyPriority(property),
    };
    const tracked: TrackedStyleState = {
      original,
      lastApplied: original,
    };
    propMap.set(property, tracked);
    return tracked;
  }

  getStyleBaseline(element: Element, property: string): TrackedStyleState | null {
    return this.elementStyles.get(element)?.get(property) ?? null;
  }

  updateLastAppliedStyle(
    element: HTMLElement | SVGElement,
    property: string,
    snapshot: InlineStyleSnapshot,
  ): void {
    const tracked = this.ensureStyleBaseline(element, property);
    tracked.lastApplied = snapshot;
    if (
      snapshot.value === tracked.original.value &&
      snapshot.priority === tracked.original.priority
    ) {
      const propMap = this.elementStyles.get(element);
      propMap?.delete(property);
      if (propMap && propMap.size === 0) {
        this.elementStyles.delete(element);
      }
    }
  }

  ensureTextBaseline(textNode: Text): string {
    const existing = this.textNodes.get(textNode);
    if (existing) {
      return existing.originalText;
    }
    const originalText = textNode.nodeValue ?? '';
    this.textNodes.set(textNode, { originalText });
    return originalText;
  }

  getOriginalText(textNode: Text): string | null {
    return this.textNodes.get(textNode)?.originalText ?? null;
  }

  syncTextNodeValue(textNode: Text, currentValue: string): void {
    const tracked = this.textNodes.get(textNode);
    if (tracked && currentValue === tracked.originalText) {
      this.textNodes.delete(textNode);
    }
  }

  getModifiedPropertiesForElement(element: Element): readonly string[] {
    const propMap = this.elementStyles.get(element);
    return propMap ? Array.from(propMap.keys()) : [];
  }

  getTrackedElements(): readonly (HTMLElement | SVGElement)[] {
    this.pruneDisconnected();
    return Array.from(this.elementStyles.keys()).filter(
      (el): el is HTMLElement | SVGElement => el instanceof HTMLElement || el instanceof SVGElement,
    );
  }

  getTrackedTextNodes(): readonly Text[] {
    this.pruneDisconnected();
    return Array.from(this.textNodes.keys());
  }

  getModifiedElementCount(): number {
    this.pruneDisconnected();
    const set = new Set<Element>();
    for (const el of this.elementStyles.keys()) {
      set.add(el);
    }
    for (const textNode of this.textNodes.keys()) {
      if (textNode.parentElement) {
        set.add(textNode.parentElement);
      }
    }
    return set.size;
  }

  getTotalActiveEditCount(): number {
    this.pruneDisconnected();
    let total = this.textNodes.size;
    for (const propMap of this.elementStyles.values()) {
      total += propMap.size;
    }
    return total;
  }

  clear(): void {
    this.elementStyles.clear();
    this.textNodes.clear();
  }
}
