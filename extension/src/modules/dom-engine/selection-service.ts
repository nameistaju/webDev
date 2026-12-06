import { elementFromPointDeep, isExtensionOwnElement } from './traversal.js';

export interface SelectionCallbacks {
  onHover(element: Element | null): void;
  onSelect(element: Element): void;
  onCancel(): void;
}

export class ElementSelectionService {
  private active = false;
  private rafId: number | null = null;
  private pendingPoint: { x: number; y: number } | null = null;
  private readonly topDocument: Document;
  private readonly attachedDocs = new Set<Document>();
  private readonly callbacks: SelectionCallbacks;

  constructor(topDocument: Document, callbacks: SelectionCallbacks) {
    this.topDocument = topDocument;
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.attachToDocument(this.topDocument);

    // Attach to accessible same-origin iframe documents as well.
    for (const frame of Array.from(this.topDocument.querySelectorAll('iframe'))) {
      try {
        if (frame.contentDocument) {
          this.attachToDocument(frame.contentDocument);
        }
      } catch {
        // Cross-origin iframe cannot be attached; ignored cleanly.
      }
    }
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.pendingPoint = null;
    for (const doc of this.attachedDocs) {
      doc.removeEventListener('pointermove', this.handlePointerMove, true);
      doc.removeEventListener('click', this.handleClick, true);
      doc.removeEventListener('keydown', this.handleKeyDown, true);
    }
    this.attachedDocs.clear();
    this.callbacks.onHover(null);
  }

  private attachToDocument(doc: Document): void {
    if (this.attachedDocs.has(doc)) return;
    this.attachedDocs.add(doc);
    doc.addEventListener('pointermove', this.handlePointerMove, true);
    doc.addEventListener('click', this.handleClick, true);
    doc.addEventListener('keydown', this.handleKeyDown, true);
  }

  private toTopClientPoint(event: MouseEvent): { x: number; y: number } {
    const targetDoc = (event.currentTarget as Document | null) ?? this.topDocument;
    if (targetDoc === this.topDocument) {
      return { x: event.clientX, y: event.clientY };
    }
    try {
      const frame = targetDoc.defaultView?.frameElement;
      if (frame) {
        const rect = frame.getBoundingClientRect();
        return { x: event.clientX + rect.left, y: event.clientY + rect.top };
      }
    } catch {
      // Ignore cross-origin frame offset fallback
    }
    return { x: event.clientX, y: event.clientY };
  }

  private isOwnEvent(event: Event): boolean {
    return event
      .composedPath()
      .some(
        (n) => n instanceof Element && (n.hasAttribute('data-wis-ui') || isExtensionOwnElement(n)),
      );
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this.active) return;
    if (this.isOwnEvent(event)) {
      return;
    }
    this.pendingPoint = this.toTopClientPoint(event);
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        if (!this.active || !this.pendingPoint) return;
        const target = elementFromPointDeep(
          this.pendingPoint.x,
          this.pendingPoint.y,
          this.topDocument,
        );
        this.callbacks.onHover(target);
      });
    }
  };

  private readonly handleClick = (event: MouseEvent): void => {
    if (!this.active) return;
    if (this.isOwnEvent(event)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const point = this.toTopClientPoint(event);
    const target = elementFromPointDeep(point.x, point.y, this.topDocument);
    if (target) {
      this.callbacks.onSelect(target);
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (!this.active || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.stop();
    this.callbacks.onCancel();
  };
}
