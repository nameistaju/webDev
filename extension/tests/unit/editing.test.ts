import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomNodeRegistry } from '../../src/modules/dom-engine/index.js';
import {
  EditHistory,
  EditSession,
  applyInlineStyleSnapshot,
  assessTextEditability,
  createEditManager,
  validateCssEdit,
} from '../../src/modules/editing-engine/index.js';

describe('validateCssEdit', () => {
  it('validates colors, gradients, lengths, line-heights, letter-spacing, opacity and shadows', () => {
    expect(validateCssEdit('color', '#a855f7')).toEqual({
      ok: true,
      normalized: '#a855f7',
    });
    expect(validateCssEdit('background-color', 'rgb(15, 23, 42)')).toEqual({
      ok: true,
      normalized: 'rgb(15, 23, 42)',
    });
    expect(validateCssEdit('background-image', 'linear-gradient(90deg, #a855f7, #06b6d4)')).toEqual(
      {
        ok: true,
        normalized: 'linear-gradient(90deg, #a855f7, #06b6d4)',
      },
    );
    expect(validateCssEdit('font-size', '18px')).toEqual({ ok: true, normalized: '18px' });
    expect(validateCssEdit('width', 'auto')).toEqual({ ok: true, normalized: 'auto' });
    expect(validateCssEdit('max-width', 'none')).toEqual({ ok: true, normalized: 'none' });
    expect(validateCssEdit('margin-left', '-12px')).toEqual({ ok: true, normalized: '-12px' });
    expect(validateCssEdit('line-height', '1.6')).toEqual({ ok: true, normalized: '1.6' });
    expect(validateCssEdit('letter-spacing', '0.05em')).toEqual({
      ok: true,
      normalized: '0.05em',
    });
    expect(validateCssEdit('opacity', '0.75')).toEqual({ ok: true, normalized: '0.75' });
    expect(validateCssEdit('box-shadow', '0 4px 12px rgba(0, 0, 0, 0.25)')).toEqual({
      ok: true,
      normalized: '0 4px 12px rgba(0, 0, 0, 0.25)',
    });
    expect(validateCssEdit('font-weight', '700')).toEqual({ ok: true, normalized: '700' });
    expect(validateCssEdit('text-align', 'center')).toEqual({ ok: true, normalized: 'center' });
  });

  it('rejects malformed units, negative padding/opacity > 1, and unsafe CSS tokens', () => {
    expect(validateCssEdit('font-size', '-4px').ok).toBe(false);
    expect(validateCssEdit('padding-top', '-8px').ok).toBe(false);
    expect(validateCssEdit('opacity', '1.5').ok).toBe(false);
    expect(validateCssEdit('color', 'notacolor').ok).toBe(false);
    expect(validateCssEdit('background', 'url(javascript:alert(1))').ok).toBe(false);
    expect(validateCssEdit('color', 'red; background: blue').ok).toBe(false);
    expect(validateCssEdit('font-size', '16lightyears').ok).toBe(false);
    expect(validateCssEdit('text-align', 'diagonal').ok).toBe(false);
  });
});

describe('text-editor and edit-manager', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('edits direct and nested text nodes without destroying child elements', () => {
    const registry = new DomNodeRegistry();
    const mutations = vi.fn();
    const manager = createEditManager(registry, mutations);

    const button = document.createElement('button');
    button.innerHTML = 'Launch <span>Studio</span> Now';
    document.body.appendChild(button);

    const nodeId = registry.getOrAssignId(button);
    const snapshot = manager.getEditableSnapshot(nodeId);
    expect(snapshot?.textCapability).toBe('editable-nodes');
    expect(snapshot?.textNodes).toHaveLength(3);
    expect(snapshot?.textNodes.map((n) => n.currentText)).toEqual(['Launch ', 'Studio', ' Now']);

    const spanBefore = button.querySelector('span');
    expect(manager.setTextNode(nodeId, 1, 'Inspector')).toEqual({
      ok: true,
      normalized: 'Inspector',
    });

    expect(button.querySelector('span')).toBe(spanBefore);
    expect(button.textContent).toBe('Launch Inspector Now');
    expect(mutations).toHaveBeenCalledTimes(1);

    expect(manager.undo()).toBe(true);
    expect(button.textContent).toBe('Launch Studio Now');

    expect(manager.redo()).toBe(true);
    expect(button.textContent).toBe('Launch Inspector Now');

    manager.resetText(nodeId);
    expect(button.textContent).toBe('Launch Studio Now');
    manager.destroy();
  });

  it('marks script, input, svg, contenteditable, and extension UI as unsafe for text editing', () => {
    const registry = new DomNodeRegistry();
    const manager = createEditManager(registry, () => {});

    const script = document.createElement('script');
    script.textContent = 'console.log(1)';
    const input = document.createElement('input');
    input.value = 'abc';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const ce = document.createElement('div');
    ce.setAttribute('contenteditable', 'true');
    ce.textContent = 'Editable';
    const extEl = document.createElement('div');
    extEl.setAttribute('data-wis-ui', 'true');
    extEl.textContent = 'Toolbar';

    document.body.append(script, input, svg, ce, extEl);

    expect(assessTextEditability(script).capability).toBe('unsafe');
    expect(assessTextEditability(input).capability).toBe('unsafe');
    expect(assessTextEditability(svg).capability).toBe('unsafe');
    expect(assessTextEditability(ce).capability).toBe('unsafe');
    expect(assessTextEditability(extEl).capability).toBe('unsafe');

    const ceId = registry.getOrAssignId(ce);
    expect(manager.getEditableSnapshot(ceId)?.textCapability).toBe('unsafe');
    expect(manager.setTextNode(ceId, 0, 'Hacked').ok).toBe(false);
    manager.destroy();
  });

  it('preserves !important inline priority and existing inline styles on undo and reset', () => {
    const registry = new DomNodeRegistry();
    const manager = createEditManager(registry, () => {});

    const box = document.createElement('div');
    box.style.setProperty('color', 'rgb(10, 20, 30)', 'important');
    box.style.setProperty('padding-top', '12px');
    document.body.appendChild(box);

    const id = registry.getOrAssignId(box);
    expect(manager.setStyleProperty(id, 'color', '#a855f7')).toEqual({
      ok: true,
      normalized: 'rgb(168, 85, 247)',
    });
    expect(box.style.getPropertyPriority('color')).toBe('important');

    expect(manager.setStyleProperty(id, 'padding-top', '24px')).toEqual({
      ok: true,
      normalized: '24px',
    });

    manager.resetStyleProperty(id, 'color');
    expect(box.style.getPropertyValue('color')).toBe('rgb(10, 20, 30)');
    expect(box.style.getPropertyPriority('color')).toBe('important');
    expect(box.style.getPropertyValue('padding-top')).toBe('24px');

    manager.resetElement(id);
    expect(box.style.getPropertyValue('padding-top')).toBe('12px');
    manager.destroy();
  });

  it('does not overwrite external website inline style changes made after our edit', () => {
    const session = new EditSession();
    const box = document.createElement('div');
    box.style.setProperty('opacity', '1');
    document.body.appendChild(box);

    session.ensureStyleBaseline(box, 'opacity');
    box.style.setProperty('opacity', '0.5');
    session.updateLastAppliedStyle(box, 'opacity', { value: '0.5', priority: '' });

    // Website script mutates opacity directly to 0.25
    box.style.setProperty('opacity', '0.25');

    const applied = applyInlineStyleSnapshot(
      box,
      'opacity',
      { value: '1', priority: '' },
      session,
      true,
    );
    expect(applied).toBe(false);
    expect(box.style.getPropertyValue('opacity')).toBe('0.25');
  });

  it('groups rapid style updates with the same groupKey and drops merged no-ops', () => {
    vi.useFakeTimers();
    const history = new EditHistory();
    const el = document.createElement('div');
    document.body.appendChild(el);

    history.push(
      'Edit opacity',
      [
        {
          kind: 'style',
          element: el,
          property: 'opacity',
          before: { value: '1', priority: '' },
          after: { value: '0.8', priority: '' },
        },
      ],
      'opacity:1',
    );
    vi.advanceTimersByTime(100);
    history.push(
      'Edit opacity',
      [
        {
          kind: 'style',
          element: el,
          property: 'opacity',
          before: { value: '0.8', priority: '' },
          after: { value: '0.4', priority: '' },
        },
      ],
      'opacity:1',
    );

    expect(history.getUndoCount()).toBe(1);

    // Grouping back to the exact initial value collapses into a no-op
    vi.advanceTimersByTime(100);
    history.push(
      'Edit opacity',
      [
        {
          kind: 'style',
          element: el,
          property: 'opacity',
          before: { value: '0.4', priority: '' },
          after: { value: '1', priority: '' },
        },
      ],
      'opacity:1',
    );

    expect(history.getUndoCount()).toBe(0);
    expect(history.canUndo()).toBe(false);
  });

  it('supports multiple edited elements, resetAllPageEdits, and safely handles detached SPA nodes', () => {
    const registry = new DomNodeRegistry();
    const manager = createEditManager(registry, () => {});

    const first = document.createElement('h1');
    first.textContent = 'Title';
    const second = document.createElement('p');
    second.textContent = 'Body';
    document.body.append(first, second);

    const firstId = registry.getOrAssignId(first);
    const secondId = registry.getOrAssignId(second);

    manager.setStyleProperty(firstId, 'color', '#ff0000');
    manager.setTextNode(secondId, 0, 'Updated body');
    manager.setStyleProperty(secondId, 'margin-top', '20px');

    expect(manager.getHistoryStatus().totalEditedElements).toBe(2);
    expect(manager.getHistoryStatus().totalActiveEdits).toBe(3);

    // Detach `first` like an SPA route change
    first.remove();
    expect(manager.getEditableSnapshot(firstId)).toBeNull();
    expect(manager.undo()).toBe(true); // undoes second's margin-top
    expect(second.style.getPropertyValue('margin-top')).toBe('');

    // Undo should still safely skip detached `first` when encountered
    manager.undo(); // undoes second's text
    expect(second.textContent).toBe('Body');

    manager.resetAllPageEdits();
    expect(manager.getHistoryStatus().totalActiveEdits).toBe(0);
    manager.destroy();
  });
});
