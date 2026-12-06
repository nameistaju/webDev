export class DomNodeRegistry {
  private readonly elementToId = new WeakMap<Element, string>();
  private readonly idToElement = new Map<string, Element>();
  private counter = 0;

  getOrAssignId(element: Element): string {
    const existing = this.elementToId.get(element);
    if (existing) {
      this.idToElement.set(existing, element);
      return existing;
    }
    this.counter += 1;
    const id = `wis-node-${this.counter}`;
    this.elementToId.set(element, id);
    this.idToElement.set(id, element);
    return id;
  }

  getElement(nodeId: string): Element | null {
    const el = this.idToElement.get(nodeId);
    if (!el || !el.isConnected) {
      if (el) this.idToElement.delete(nodeId);
      return null;
    }
    return el;
  }

  clear(): void {
    this.idToElement.clear();
  }
}
