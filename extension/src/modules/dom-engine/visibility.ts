interface TrackedVisibility {
  readonly prevValue: string;
  readonly prevPriority: string;
  readonly appliedValue: string;
  readonly appliedPriority: string;
}

export class VisibilityManager {
  private readonly tracked = new Map<Element, TrackedVisibility>();

  private pruneDisconnected(): void {
    for (const el of Array.from(this.tracked.keys())) {
      if (!el.isConnected) {
        this.tracked.delete(el);
      }
    }
  }

  isHidden(element: Element): boolean {
    if (!element.isConnected) return false;
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      return getComputedStyle(element).visibility === 'hidden';
    }
    return false;
  }

  hide(element: Element): void {
    if (!element.isConnected) return;
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
    if (!this.tracked.has(element)) {
      this.tracked.set(element, {
        prevValue: element.style.getPropertyValue('visibility'),
        prevPriority: element.style.getPropertyPriority('visibility'),
        appliedValue: 'hidden',
        appliedPriority: 'important',
      });
    }
    element.style.setProperty('visibility', 'hidden', 'important');
  }

  show(element: Element): void {
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
    const entry = this.tracked.get(element);
    if (!element.isConnected) {
      this.tracked.delete(element);
      return;
    }

    if (entry) {
      this.tracked.delete(element);
      // Do not overwrite if the host website modified inline visibility itself while hidden/shown.
      const currentVal = element.style.getPropertyValue('visibility');
      const currentPrio = element.style.getPropertyPriority('visibility');
      if (currentVal !== entry.appliedValue || currentPrio !== entry.appliedPriority) {
        return;
      }

      if (entry.prevValue) {
        element.style.setProperty('visibility', entry.prevValue, entry.prevPriority);
      } else {
        element.style.removeProperty('visibility');
      }
      return;
    }

    // Element was hidden by page CSS (not yet tracked): temporarily force visible and track for clean restore.
    if (getComputedStyle(element).visibility === 'hidden') {
      this.tracked.set(element, {
        prevValue: element.style.getPropertyValue('visibility'),
        prevPriority: element.style.getPropertyPriority('visibility'),
        appliedValue: 'visible',
        appliedPriority: 'important',
      });
      element.style.setProperty('visibility', 'visible', 'important');
    }
  }

  toggle(element: Element): boolean {
    this.pruneDisconnected();
    if (!element.isConnected) return false;

    const entry = this.tracked.get(element);
    if (entry) {
      this.show(element);
      return this.isHidden(element);
    }

    if (this.isHidden(element)) {
      this.show(element);
      return this.isHidden(element);
    }

    this.hide(element);
    return true;
  }

  restoreAll(): void {
    for (const element of Array.from(this.tracked.keys())) {
      this.show(element);
    }
    this.tracked.clear();
  }
}
