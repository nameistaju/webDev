export { EditHistory, type EditOperation, type HistoryEntry } from './edit-history.js';
export { createEditManager, type EditManagerPort, type EditStateListener } from './edit-manager.js';
export { EditSession, type TrackedStyleState, type TrackedTextState } from './edit-session.js';
export {
  EDITABLE_PROPERTY_SPECS,
  getEditablePropertySpec,
  isEditableProperty,
  validateCssEdit,
  type EditablePropertyKind,
  type EditablePropertySpec,
} from './edit-validation.js';
export {
  applyInlineStyleSnapshot,
  readEditableStyleStates,
  setValidatedInlineStyle,
  type StyleEditApplyResult,
} from './style-editor.js';
export {
  applyRawTextNodeSnapshot,
  applyTextNodeChange,
  assessTextEditability,
  buildEditableTextEntries,
  type TextAssessment,
} from './text-editor.js';
