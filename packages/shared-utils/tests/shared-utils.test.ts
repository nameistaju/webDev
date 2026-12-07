import { isContentCommand, isExtensionRequest } from '@wis/shared-types';
import {
  ADDITIONAL_TOOLS,
  DEFAULT_SETTINGS,
  MAIN_TOOLS,
  TOOL_REGISTRY,
  clampToolbarPosition,
  clampWorkspaceSize,
  computeSmartWorkspacePosition,
  getDefaultToolbarPosition,
  getToolById,
  isRestrictedBrowserUrl,
  sanitizeSettings,
  sanitizeToolbarUiState,
} from '@wis/shared-utils';
import { describe, expect, it } from 'vitest';

describe('TOOL_REGISTRY', () => {
  it('contains 14 main tools and 7 additional tools with unique IDs and honest planned status', () => {
    expect(TOOL_REGISTRY).toHaveLength(21);
    expect(MAIN_TOOLS).toHaveLength(14);
    expect(ADDITIONAL_TOOLS).toHaveLength(7);

    const ids = new Set(TOOL_REGISTRY.map((t) => t.id));
    expect(ids.size).toBe(21);

    for (const tool of TOOL_REGISTRY) {
      if (
        tool.plannedPhase === 2 ||
        tool.id === 'edit-text' ||
        tool.id === 'assets' ||
        tool.id === 'design-system' ||
        tool.id === 'design-md' ||
        tool.id === 'capture' ||
        tool.id === 'responsive' ||
        tool.id === 'visual-diff'
      ) {
        expect(tool.status).toBe('ready');
      } else {
        expect(tool.status).toBe('planned');
        expect([3, 4, 5]).toContain(tool.plannedPhase);
      }
      expect(getToolById(tool.id).label).toBe(tool.label);
    }
  });
});

describe('geometry clamping', () => {
  it('clamps out-of-bounds positions inside desktop and mobile viewports', () => {
    const toolbar = { width: 508, height: 180 };
    const desktop = { width: 1280, height: 800 };

    expect(clampToolbarPosition({ x: -100, y: -50 }, toolbar, desktop)).toEqual({
      x: 12,
      y: 12,
    });
    expect(clampToolbarPosition({ x: 2000, y: 2000 }, toolbar, desktop)).toEqual({
      x: 760,
      y: 608,
    });

    const mobileViewport = { width: 375, height: 812 };
    const mobileToolbar = { width: 351, height: 220 };
    const defaultMobile = getDefaultToolbarPosition(mobileToolbar, mobileViewport);
    expect(defaultMobile.x).toBe(12);
    expect(defaultMobile.y).toBe(568);

    const smartAbove = computeSmartWorkspacePosition(
      { x: 366, y: 610, width: 548, height: 156 },
      { width: 760, height: 420 },
      desktop,
    );
    expect(smartAbove.y).toBe(180);

    const smartBelow = computeSmartWorkspacePosition(
      { x: 366, y: 20, width: 548, height: 156 },
      { width: 760, height: 420 },
      desktop,
    );
    expect(smartBelow.y).toBe(186);

    expect(clampWorkspaceSize({ width: 9999, height: 9999 }, mobileViewport)).toEqual({
      width: 351,
      height: 788,
    });
  });
});

describe('isRestrictedBrowserUrl', () => {
  it('blocks internal browser and store URLs while allowing normal web pages', () => {
    expect(isRestrictedBrowserUrl(undefined)).toBe(true);
    expect(isRestrictedBrowserUrl('')).toBe(true);
    expect(isRestrictedBrowserUrl('chrome://extensions')).toBe(true);
    expect(isRestrictedBrowserUrl('chrome-extension://abc/popup.html')).toBe(true);
    expect(isRestrictedBrowserUrl('edge://settings')).toBe(true);
    expect(isRestrictedBrowserUrl('about:blank')).toBe(true);
    expect(isRestrictedBrowserUrl('https://chromewebstore.google.com/detail/xyz')).toBe(true);

    expect(isRestrictedBrowserUrl('https://example.com')).toBe(false);
    expect(isRestrictedBrowserUrl('http://127.0.0.1:4173/static')).toBe(false);
  });
});

describe('settings and message validation', () => {
  it('sanitizes settings and rejects invalid values', () => {
    const next = sanitizeSettings({
      theme: 'light',
      companionPort: 999999,
      cssUnit: 'rem',
    });
    expect(next.theme).toBe('light');
    expect(next.cssUnit).toBe('rem');
    expect(next.companionPort).toBe(DEFAULT_SETTINGS.companionPort);
  });

  it('sanitizes toolbar UI state safely', () => {
    const ui = sanitizeToolbarUiState({
      minimized: true,
      position: { x: 100.6, y: 200.2 },
      activeTool: 'inspect',
      workspacePosition: { x: 50.4, y: 80.7 },
      workspaceSize: { width: 640.2, height: 420.9 },
      workspaceMinimized: false,
      workspaceMaximized: true,
    });
    expect(ui).toEqual({
      minimized: true,
      moreExpanded: null,
      position: { x: 101, y: 200 },
      activeTool: 'inspect',
      workspacePosition: { x: 50, y: 81 },
      workspaceSize: { width: 640, height: 421 },
      workspaceMinimized: false,
      workspaceMaximized: true,
    });

    expect(
      sanitizeToolbarUiState({ workspaceSize: { width: 10, height: 10 } }).workspaceSize,
    ).toBeNull();
    expect(sanitizeToolbarUiState({ moreExpanded: true }).moreExpanded).toBe(true);
    expect(sanitizeToolbarUiState({ moreExpanded: false }).moreExpanded).toBe(false);
  });

  it('validates runtime message contracts', () => {
    expect(isExtensionRequest({ type: 'SETTINGS_GET', requestId: '1' })).toBe(true);
    expect(
      isExtensionRequest({ type: 'SETTINGS_SET', requestId: '2', payload: { theme: 'light' } }),
    ).toBe(true);
    expect(isExtensionRequest({ type: 'UNKNOWN', requestId: '3' })).toBe(false);
    expect(isContentCommand({ type: 'WIS_PING' })).toBe(true);
    expect(isContentCommand({ type: 'WIS_OPEN_TOOLBAR' })).toBe(false);
  });
});
