import type { InlineStyleSnapshot } from '@wis/shared-types';

export type EditOperation =
  | {
      readonly kind: 'style';
      readonly element: HTMLElement | SVGElement;
      readonly property: string;
      readonly before: InlineStyleSnapshot;
      readonly after: InlineStyleSnapshot;
    }
  | {
      readonly kind: 'text';
      readonly textNode: Text;
      readonly beforeText: string;
      readonly afterText: string;
    };

export interface HistoryEntry {
  readonly id: string;
  readonly label: string;
  readonly timestamp: number;
  readonly groupKey: string | null;
  readonly operations: readonly EditOperation[];
}

const MAX_HISTORY_DEPTH = 200;
const GROUP_WINDOW_MS = 650;

export class EditHistory {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private seq = 0;

  push(label: string, operations: readonly EditOperation[], groupKey: string | null = null): void {
    if (operations.length === 0) return;

    const now = Date.now();
    const top = this.undoStack[this.undoStack.length - 1];

    if (
      groupKey &&
      top &&
      top.groupKey === groupKey &&
      now - top.timestamp <= GROUP_WINDOW_MS &&
      top.operations.length === 1 &&
      operations.length === 1
    ) {
      const prevOp = top.operations[0]!;
      const nextOp = operations[0]!;
      if (
        prevOp.kind === 'style' &&
        nextOp.kind === 'style' &&
        prevOp.element === nextOp.element &&
        prevOp.property === nextOp.property
      ) {
        if (
          prevOp.before.value === nextOp.after.value &&
          prevOp.before.priority === nextOp.after.priority
        ) {
          this.undoStack.pop();
          this.redoStack = [];
          return;
        }
        // Merge consecutive rapid updates (e.g. slider/color picker) into one undo step.
        this.undoStack[this.undoStack.length - 1] = {
          ...top,
          timestamp: now,
          label,
          operations: [
            {
              kind: 'style',
              element: prevOp.element,
              property: prevOp.property,
              before: prevOp.before,
              after: nextOp.after,
            },
          ],
        };
        this.redoStack = [];
        return;
      }
      if (prevOp.kind === 'text' && nextOp.kind === 'text' && prevOp.textNode === nextOp.textNode) {
        if (prevOp.beforeText === nextOp.afterText) {
          this.undoStack.pop();
          this.redoStack = [];
          return;
        }
        this.undoStack[this.undoStack.length - 1] = {
          ...top,
          timestamp: now,
          label,
          operations: [
            {
              kind: 'text',
              textNode: prevOp.textNode,
              beforeText: prevOp.beforeText,
              afterText: nextOp.afterText,
            },
          ],
        };
        this.redoStack = [];
        return;
      }
    }

    this.seq += 1;
    this.undoStack.push({
      id: `edit-${this.seq}`,
      label,
      timestamp: now,
      groupKey,
      operations,
    });
    if (this.undoStack.length > MAX_HISTORY_DEPTH) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  popUndo(): HistoryEntry | null {
    const entry = this.undoStack.pop() ?? null;
    if (entry) {
      this.redoStack.push(entry);
    }
    return entry;
  }

  popRedo(): HistoryEntry | null {
    const entry = this.redoStack.pop() ?? null;
    if (entry) {
      this.undoStack.push(entry);
    }
    return entry;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  getUndoCount(): number {
    return this.undoStack.length;
  }

  getRedoCount(): number {
    return this.redoStack.length;
  }

  getUndoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  getRedoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
