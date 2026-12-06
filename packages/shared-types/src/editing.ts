export type EditableCategory = 'color' | 'typography' | 'spacing' | 'appearance';

export type TextEditCapability = 'editable-direct' | 'editable-nodes' | 'unsafe';

export interface EditableTextNodeEntry {
  readonly index: number;
  readonly originalText: string;
  readonly currentText: string;
  readonly parentTag: string;
}

export interface InlineStyleSnapshot {
  readonly value: string;
  readonly priority: string;
}

export interface EditableStylePropertyState {
  readonly property: string;
  readonly category: EditableCategory;
  readonly computedValue: string;
  readonly inlineValue: string;
  readonly inlinePriority: string;
  readonly isModified: boolean;
  readonly originalInline: InlineStyleSnapshot | null;
}

export interface EditableElementSnapshot {
  readonly nodeId: string;
  readonly label: string;
  readonly tagName: string;
  readonly selector: string;
  readonly isConnected: boolean;
  readonly textCapability: TextEditCapability;
  readonly textReason: string | null;
  readonly textNodes: readonly EditableTextNodeEntry[];
  readonly styles: Readonly<Record<string, EditableStylePropertyState>>;
  readonly modifiedStyleCount: number;
  readonly modifiedTextCount: number;
}

export interface EditHistoryStatus {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoCount: number;
  readonly redoCount: number;
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
  readonly totalEditedElements: number;
  readonly totalActiveEdits: number;
}

export type ValidationResult =
  | { readonly ok: true; readonly normalized: string }
  | { readonly ok: false; readonly error: string };
