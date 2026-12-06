import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractCssCustomProperties } from '../../src/modules/css-engine/index.js';
import {
  DomNodeRegistry,
  VisibilityManager,
  buildXPath,
} from '../../src/modules/dom-engine/index.js';
import { createInspectionService } from '../../src/modules/inspection-engine/index.js';
import { copyText } from '../../src/modules/toolbar/utils/clipboard.js';

afterEach(() => {
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});

describe('Phase 2.1 VisibilityManager hardening', () => {
  it('restores multiple hidden elements with different original inline visibility values', () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    a.style.setProperty('visibility', 'visible', 'important');
    document.body.append(a, b);

    const vis = new VisibilityManager();
    vis.hide(a);
    vis.hide(b);
    expect(a.style.visibility).toBe('hidden');
    expect(b.style.visibility).toBe('hidden');

    vis.restoreAll();
    expect(a.style.getPropertyValue('visibility')).toBe('visible');
    expect(a.style.getPropertyPriority('visibility')).toBe('important');
    expect(b.style.getPropertyValue('visibility')).toBe('');
  });

  it('does not overwrite website-made inline visibility changes while element was hidden', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);

    const vis = new VisibilityManager();
    vis.hide(el);
    expect(el.style.visibility).toBe('hidden');

    // Website script modifies visibility itself while extension had hidden it
    el.style.setProperty('visibility', 'collapse');

    vis.restoreAll();
    expect(el.style.getPropertyValue('visibility')).toBe('collapse');
  });

  it('handles disconnected elements safely during toggle and restoreAll', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);

    const vis = new VisibilityManager();
    vis.hide(el);
    el.remove();

    expect(() => vis.restoreAll()).not.toThrow();
    expect(vis.toggle(el)).toBe(false);
  });
});

describe('Phase 2.1 InspectionService lifecycle & stale DOM handling', () => {
  it('handles SPA DOM replacement safely and makes destroy() idempotent', () => {
    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const target = document.createElement('div');
    target.id = 'spa-node';
    document.body.appendChild(target);

    const service = createInspectionService(document, window);
    const tree = service.scanDomTree();
    const match = Object.values(tree.nodes).find((n) => n.elementId === 'spa-node');
    expect(match).toBeDefined();

    const inspected = service.inspectNode(match!.nodeId);
    expect(inspected?.elementId).toBe('spa-node');

    // Simulate SPA route change removing the selected node
    target.remove();
    expect(service.getSelectedInspection()).toBeNull();
    expect(service.getMeasurement()).toEqual({ primary: null, target: null, distance: null });

    // Idempotent destroy
    service.destroy();
    service.destroy();
    expect(removeWindowSpy).toHaveBeenCalledTimes(2);
    removeWindowSpy.mockRestore();
  });

  it('caches layout scan across repeated highlightLayoutContainer(..., true) calls', () => {
    const flex = document.createElement('div');
    flex.style.display = 'flex';
    flex.getBoundingClientRect = () => new DOMRect(0, 0, 200, 50);
    document.body.appendChild(flex);

    const service = createInspectionService(document, window);
    const spy = vi.spyOn(document.documentElement, 'children', 'get');
    service.highlightLayoutContainer(null, true);
    const firstCallCount = spy.mock.calls.length;
    service.highlightLayoutContainer(null, true);
    expect(spy.mock.calls.length).toBe(firstCallCount);
    spy.mockRestore();
    service.destroy();
  });
});

describe('Phase 2.1 CSS @layer custom properties, SVG XPath, and clipboard isolation', () => {
  it('extracts CSS custom properties inside nested @layer/@media blocks', () => {
    const style = document.createElement('style');
    style.textContent = '@layer theme { :root { --nested-violet: #7c3aed; } }';
    document.head.appendChild(style);

    const res = extractCssCustomProperties([document]);
    expect(res.customProperties).toContainEqual({
      name: '--nested-violet',
      value: '#7c3aed',
      resolvedHex: '#7C3AED',
      scope: ':root',
    });
  });

  it('generates namespace-safe XPath for SVG elements', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    svg.appendChild(circle);
    document.body.appendChild(svg);

    const xpath = buildXPath(circle, document);
    expect(xpath).toContain("*[local-name()='svg']");
    expect(xpath).toContain("*[local-name()='circle']");
    // Also verify DomNodeRegistry assigns unique IDs cleanly
    const reg = new DomNodeRegistry();
    expect(reg.getOrAssignId(circle)).toMatch(/^wis-node-/);
  });

  it('never mutates host document.body during clipboard fallback when no shadow container is provided', async () => {
    const appendSpy = vi.spyOn(document.body, 'appendChild');
    await copyText('selector-text', null);
    expect(appendSpy).not.toHaveBeenCalled();
    appendSpy.mockRestore();
  });
});
