export class VisibilityManager {
  private readonly originals = new Map<
    Element,
    { readonly value: string; readonly priority: string }
  >();

  isHidden(element: Element): boolean {
    if (this.originals.has(element)) {
      return true;
    }
    if (element instanceof HTMLElement || element instanceof SVGElement) {
      return getComputedStyle(element).visibility === 'hidden';
    }
    return false;
  }

  hide(element: Element): void {
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
    if (!this.originals.has(element)) {
      this.originals.set(element, {
        value: element.style.getPropertyValue('visibility'),
        priority: element.style.getPropertyPriority('visibility'),
      });
    }
    element.style.setProperty('visibility', 'hidden', 'important');
  }

  show(element: Element): void {
    if (!(element instanceof HTMLElement || element instanceof SVGElement)) return;
    const prev = this.originals.get(element);
    if (prev) {
      if (prev.value) {
        element.style.setProperty('visibility', prev.value, prev.priority);
      } else {
        element.style.removeProperty('visibility');
      }
      this.originals.delete(element);
      return;
    }
    if (getComputedStyle(element).visibility === 'hidden') {
      element.style.setProperty('visibility', 'visible');
    }
  }

  toggle(element: Element): boolean {
    if (this.originals.has(element)) {
      this.show(element);
      return false;
    }
    this.hide(element);
    return true;
  }

  restoreAll(): void {
    for (const element of Array.from(this.originals.keys())) {
      this.show(element);
    }
    this.originals.clear();
  }
}
