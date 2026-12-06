import type { EditableTextNodeEntry, TextEditCapability } from '@wis/shared-types';
import { isExtensionOwnElement } from '../dom-engine/index.js';
import type { EditOperation } from './edit-history.js';
import type { EditSession } from './edit-session.js';

const UNSAFE_TEXT_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'iframe',
  'svg',
  'canvas',
  'img',
  'video',
  'audio',
  'input',
  'textarea',
  'select',
  'option',
  'object',
  'embed',
  'picture',
  'source',
  'track',
  'br',
  'hr',
  'wbr',
]);

export interface TextAssessment {
  readonly capability: TextEditCapability;
  readonly reason: string | null;
  readonly nodes: readonly Text[];
}

function collectEditableTextNodes(root: Element): Text[] {
  const result: Text[] = [];

  const walk = (el: Element): void => {
    const tag = el.tagName.toLowerCase();
    if (UNSAFE_TEXT_TAGS.has(tag) || isExtensionOwnElement(el)) return;
    if (el instanceof SVGElement) return;

    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const textNode = child as Text;
        if ((textNode.nodeValue ?? '').trim().length > 0) {
          result.push(textNode);
        }
      } else if (child instanceof Element) {
        walk(child);
      }
    }
  };

  walk(root);
  return result;
}

function isEditableHostElement(element: Element): boolean {
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  const closestEditable = element.closest('[contenteditable]');
  if (!closestEditable) return false;
  const attr = closestEditable.getAttribute('contenteditable')?.trim().toLowerCase();
  return attr === '' || attr === 'true' || attr === 'plaintext-only';
}

export function assessTextEditability(element: Element): TextAssessment {
  if (!element.isConnected) {
    return {
      capability: 'unsafe',
      reason: 'Selected element is no longer connected to the page.',
      nodes: [],
    };
  }
  if (isExtensionOwnElement(element)) {
    return {
      capability: 'unsafe',
      reason: 'Extension UI elements cannot be edited.',
      nodes: [],
    };
  }

  const tag = element.tagName.toLowerCase();
  if (UNSAFE_TEXT_TAGS.has(tag) || element instanceof SVGElement) {
    return {
      capability: 'unsafe',
      reason: `<${tag}> elements are not safe for inline text editing.`,
      nodes: [],
    };
  }

  if (isEditableHostElement(element)) {
    return {
      capability: 'unsafe',
      reason: 'Element is already managed as contentEditable by the website.',
      nodes: [],
    };
  }

  const nodes = collectEditableTextNodes(element);
  if (nodes.length === 0) {
    return {
      capability: 'unsafe',
      reason: 'Selected element contains no editable text nodes.',
      nodes: [],
    };
  }

  const hasNestedElements = element.children.length > 0;
  return {
    capability: hasNestedElements || nodes.length > 1 ? 'editable-nodes' : 'editable-direct',
    reason: null,
    nodes,
  };
}

export function buildEditableTextEntries(
  assessment: TextAssessment,
  session: EditSession,
): readonly EditableTextNodeEntry[] {
  return assessment.nodes.map((node, index) => {
    const originalText = session.getOriginalText(node) ?? node.nodeValue ?? '';
    return {
      index,
      originalText,
      currentText: node.nodeValue ?? '',
      parentTag: node.parentElement?.tagName.toLowerCase() ?? 'text',
    };
  });
}

export function applyTextNodeChange(
  textNode: Text,
  nextText: string,
  session: EditSession,
): EditOperation | null {
  if (!textNode.isConnected) return null;
  const beforeText = textNode.nodeValue ?? '';
  if (beforeText === nextText) return null;

  session.ensureTextBaseline(textNode);
  textNode.nodeValue = nextText;
  session.syncTextNodeValue(textNode, nextText);

  return {
    kind: 'text',
    textNode,
    beforeText,
    afterText: nextText,
  };
}

export function applyRawTextNodeSnapshot(
  textNode: Text,
  targetText: string,
  session: EditSession,
): boolean {
  if (!textNode.isConnected) return false;
  if ((textNode.nodeValue ?? '') === targetText) {
    session.syncTextNodeValue(textNode, targetText);
    return true;
  }
  session.ensureTextBaseline(textNode);
  textNode.nodeValue = targetText;
  session.syncTextNodeValue(textNode, targetText);
  return true;
}
