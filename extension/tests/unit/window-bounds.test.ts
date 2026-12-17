import type { DisplayWorkArea } from '@wis/shared-types';
import { clampToolbarPosition, sanitizeToolbarUiState } from '@wis/shared-utils';
import { describe, expect, it, vi } from 'vitest';
import { handleExtensionMessage, type BackgroundAdapter } from '../../src/background/controller.js';
import {
  computeSafeWindowUpdateBounds,
  computeVisibleOverlapRatio,
  safeSetChromeWindowBounds,
  type ChromeWindowLike,
  type ChromeWindowRuntimePort,
} from '../../src/background/window-bounds.js';

describe('Window Bounds Validation & Multi-Monitor Safety', () => {
  it('keeps resized window >= 50% (100%) inside a normal desktop display when positioned near screen edge', () => {
    const workArea: DisplayWorkArea = { left: 0, top: 0, width: 1440, height: 900 };
    const safe = computeSafeWindowUpdateBounds(
      { left: 1050, top: 500, width: 600, height: 600, state: 'normal' },
      { width: 1280, height: 768, displayWorkArea: workArea },
    );

    expect(safe.width).toBe(1280);
    expect(safe.height).toBe(768);
    expect(safe.left).toBe(160);
    expect(safe.top).toBe(132);
    expect(safe.clampedToDisplay).toBe(true);
    expect(
      computeVisibleOverlapRatio(
        { left: safe.left!, top: safe.top!, width: safe.width, height: safe.height },
        workArea,
      ),
    ).toBeGreaterThanOrEqual(0.5);
  });

  it('preserves active monitor across multiple monitors cleanly', () => {
    const primary: DisplayWorkArea = { left: 0, top: 0, width: 1920, height: 1040 };
    const rightMonitor: DisplayWorkArea = { left: 1920, top: 0, width: 1920, height: 1040 };

    const safe = computeSafeWindowUpdateBounds(
      { left: 2600, top: 100, width: 1000, height: 700, state: 'normal' },
      {
        width: 1440,
        height: 900,
        availableWorkAreas: [primary, rightMonitor],
      },
    );

    expect(safe.left).toBeGreaterThanOrEqual(1920);
    expect(safe.left! + safe.width).toBeLessThanOrEqual(3840);
    expect(
      computeVisibleOverlapRatio(
        { left: safe.left!, top: safe.top!, width: safe.width, height: safe.height },
        rightMonitor,
      ),
    ).toBe(1);
  });

  it('clamps stale/disconnected secondary monitor coordinates back onto visible screen space', () => {
    const activeDesktop: DisplayWorkArea = { left: 0, top: 0, width: 1440, height: 900 };

    const safe = computeSafeWindowUpdateBounds(
      { left: 2800, top: -900, width: 1200, height: 800, state: 'normal' },
      {
        width: 1024,
        height: 768,
        left: 2800,
        top: -900,
        displayWorkArea: activeDesktop,
      },
    );

    expect(safe.left).toBe(416);
    expect(safe.top).toBe(0);
    expect(
      computeVisibleOverlapRatio(
        { left: safe.left!, top: safe.top!, width: safe.width, height: safe.height },
        activeDesktop,
      ),
    ).toBe(1);
  });

  it('supports valid negative monitor coordinates on left/top extended displays', () => {
    const leftMonitor: DisplayWorkArea = { left: -1920, top: 0, width: 1920, height: 1040 };

    const safe = computeSafeWindowUpdateBounds(
      { left: -1700, top: 80, width: 1200, height: 800, state: 'normal' },
      { width: 1366, height: 768, displayWorkArea: leftMonitor },
    );

    expect(safe.left).toBe(-1700);
    expect(safe.top).toBe(80);
    expect(
      computeVisibleOverlapRatio(
        { left: safe.left!, top: safe.top!, width: safe.width, height: safe.height },
        leftMonitor,
      ),
    ).toBe(1);
  });

  it('clamps stale saved toolbar/popup positions safely into active viewport', () => {
    const staleUi = sanitizeToolbarUiState({
      position: { x: 4500, y: -600 },
      workspacePosition: { x: 99999, y: -1200 },
      workspaceSize: { width: Number.NaN, height: 500 },
    });
    expect(staleUi.workspaceSize).toBeNull();
    const clampedToolbar = clampToolbarPosition(
      staleUi.position!,
      { width: 640, height: 72 },
      { width: 1280, height: 720 },
    );
    expect(clampedToolbar.x).toBeGreaterThanOrEqual(12);
    expect(clampedToolbar.y).toBeGreaterThanOrEqual(12);
    expect(clampedToolbar.x + 640).toBeLessThanOrEqual(1268);
  });

  it('clamps very large requested window dimensions cleanly to display work area', () => {
    const laptopDisplay: DisplayWorkArea = { left: 0, top: 0, width: 1366, height: 768 };

    const safe = computeSafeWindowUpdateBounds(
      { left: 100, top: 50, width: 1200, height: 700, state: 'normal' },
      { width: 3840, height: 2160, displayWorkArea: laptopDisplay },
    );

    expect(safe.width).toBe(1366);
    expect(safe.height).toBe(768);
    expect(safe.left).toBe(0);
    expect(safe.top).toBe(0);
    expect(safe.clampedToDisplay).toBe(true);
  });

  it('handles invalid stored/requested bounds safely without hardcoded screen assumptions', () => {
    const safe = computeSafeWindowUpdateBounds(
      { left: Number.NaN, top: Infinity, width: -100, height: 720, state: 'normal' },
      { width: Number.NaN, height: -50, left: Infinity, top: Number.NaN },
    );

    expect(safe.width).toBeGreaterThanOrEqual(240);
    expect(safe.height).toBe(720);
    expect(safe.left).toBeUndefined();
    expect(safe.top).toBeUndefined();
  });

  it('performs one safe fallback on Chrome bounds rejection and never repeats invalid coords', async () => {
    const calls: { width?: number; height?: number; left?: number; top?: number }[] = [];
    const port: ChromeWindowRuntimePort = {
      getWindow: () =>
        Promise.resolve<ChromeWindowLike>({
          id: 7,
          left: 60,
          top: 40,
          width: 1100,
          height: 700,
          state: 'normal',
        }),
      updateWindow: vi.fn<ChromeWindowRuntimePort['updateWindow']>((_id, info) => {
        calls.push(info);
        if (calls.length === 1) {
          return Promise.reject(
            new Error(
              'Invalid value for bounds. Bounds must be at least 50% within visible screen space.',
            ),
          );
        }
        return Promise.resolve({
          id: 7,
          left: info.left ?? 0,
          top: info.top ?? 0,
          width: info.width ?? 1100,
          height: info.height ?? 700,
          state: 'normal',
        });
      }),
    };

    const res = await safeSetChromeWindowBounds(7, port, { width: 1440, height: 900 });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.width).toBe(1100);
    expect(calls[1]?.height).toBe(700);
    expect(res.adjustedByBrowser).toBe(true);
    expect(res.width).toBe(1100);
  });

  it('propagates chrome.runtime.lastError cleanly as WINDOW_BOUNDS_ERROR (never STORAGE_ERROR)', async () => {
    const port: ChromeWindowRuntimePort = {
      getWindow: () =>
        Promise.resolve({ id: 9, left: 0, top: 0, width: 1000, height: 700, state: 'normal' }),
      updateWindow: () =>
        Promise.resolve({ id: 9, left: 0, top: 0, width: 1000, height: 700, state: 'normal' }),
      getLastError: () =>
        'Invalid value for bounds. Bounds must be at least 50% within visible screen space.',
    };

    await expect(safeSetChromeWindowBounds(9, port, { width: 1440, height: 900 })).rejects.toThrow(
      /50% within visible screen space/i,
    );

    const adapter: BackgroundAdapter = {
      storage: { get: () => Promise.resolve({}), set: () => Promise.resolve() },
      queryActiveTab: () => Promise.resolve({ id: 1, url: 'https://sitepeel.dev/' }),
      sendTabCommand: () => Promise.resolve(undefined),
      injectContentScript: () => Promise.resolve(),
      setTabWarningBadge: () => Promise.resolve(),
      clearTabBadge: () => Promise.resolve(),
      probe3DRuntime: () => Promise.resolve(null),
      setWindowBounds: () => safeSetChromeWindowBounds(9, port, { width: 1440, height: 900 }),
    };

    const res = await handleExtensionMessage(adapter, {
      type: 'WINDOW_BOUNDS_SET',
      requestId: 'bounds-err-1',
      payload: { width: 1440, height: 900 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('WINDOW_BOUNDS_ERROR');
      expect(res.error.code).not.toBe('STORAGE_ERROR');
    }
  });
});
