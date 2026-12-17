import { DEFAULT_SETTINGS } from '@wis/shared-utils';
import { describe, expect, it, vi } from 'vitest';
import {
  handleExtensionMessage,
  toggleToolbarOnTab,
  type BackgroundAdapter,
} from '../../src/background/controller.js';

function createMemoryAdapter(overrides?: Partial<BackgroundAdapter>): {
  adapter: BackgroundAdapter;
  store: Record<string, unknown>;
} {
  const store: Record<string, unknown> = {};
  const adapter: BackgroundAdapter = {
    storage: {
      get: vi.fn((keys: string[]) => {
        const out: Record<string, unknown> = {};
        for (const k of keys) {
          if (k in store) out[k] = store[k];
        }
        return Promise.resolve(out);
      }),
      set: vi.fn((items: Record<string, unknown>) => {
        Object.assign(store, items);
        return Promise.resolve();
      }),
    },
    queryActiveTab: vi.fn(() => Promise.resolve({ id: 1, url: 'https://example.com' })),
    sendTabCommand: vi.fn<BackgroundAdapter['sendTabCommand']>(() => Promise.resolve(undefined)),
    injectContentScript: vi.fn(() => Promise.resolve()),
    setTabWarningBadge: vi.fn(() => Promise.resolve()),
    clearTabBadge: vi.fn(() => Promise.resolve()),
    probe3DRuntime: vi.fn(() => Promise.resolve(null)),
    ...overrides,
  };
  return { adapter, store };
}

describe('background toggleToolbarOnTab', () => {
  it('blocks restricted browser URLs and shows a warning badge', async () => {
    const { adapter } = createMemoryAdapter();
    const res = await toggleToolbarOnTab(adapter, { id: 7, url: 'chrome://extensions' });
    expect(res).toEqual({ action: 'blocked', reason: 'RESTRICTED_URL' });
    expect(adapter.setTabWarningBadge).toHaveBeenCalledTimes(1);
    expect(adapter.injectContentScript).not.toHaveBeenCalled();
  });

  it('injects content.js and opens toolbar when ping indicates script is not mounted', async () => {
    const { adapter } = createMemoryAdapter({
      sendTabCommand: vi.fn<BackgroundAdapter['sendTabCommand']>((_tabId, cmd) => {
        if (cmd.type === 'WIS_PING')
          return Promise.reject(new Error('Receiving end does not exist'));
        return Promise.resolve(undefined);
      }),
    });

    const res = await toggleToolbarOnTab(adapter, { id: 12, url: 'https://example.com' });
    expect(res).toEqual({ action: 'injected' });
    expect(adapter.injectContentScript).toHaveBeenCalledWith(12);
    expect(adapter.sendTabCommand).toHaveBeenCalledWith(
      12,
      expect.objectContaining({ type: 'WIS_OPEN_TOOLBAR' }),
    );
  });

  it('toggles without reinjecting when content script responds to ping', async () => {
    const { adapter } = createMemoryAdapter({
      sendTabCommand: vi.fn<BackgroundAdapter['sendTabCommand']>((_tabId, cmd) => {
        if (cmd.type === 'WIS_PING') return Promise.resolve({ ok: true as const, mounted: true });
        return Promise.resolve(undefined);
      }),
    });

    const res = await toggleToolbarOnTab(adapter, { id: 15, url: 'https://example.com' });
    expect(res).toEqual({ action: 'toggled' });
    expect(adapter.injectContentScript).not.toHaveBeenCalled();
    expect(adapter.sendTabCommand).toHaveBeenCalledWith(
      15,
      expect.objectContaining({ type: 'WIS_TOGGLE_TOOLBAR' }),
    );
  });
});

describe('background message handler', () => {
  it('gets, sets, and resets settings in storage', async () => {
    const { adapter } = createMemoryAdapter();

    const initial = await handleExtensionMessage(adapter, {
      type: 'SETTINGS_GET',
      requestId: 'r1',
    });
    expect(initial).toEqual({ ok: true, requestId: 'r1', data: DEFAULT_SETTINGS });

    const updated = await handleExtensionMessage(adapter, {
      type: 'SETTINGS_SET',
      requestId: 'r2',
      payload: { theme: 'light', cssUnit: 'rem' },
    });
    expect(updated).toEqual({
      ok: true,
      requestId: 'r2',
      data: { ...DEFAULT_SETTINGS, theme: 'light', cssUnit: 'rem' },
    });

    const reset = await handleExtensionMessage(adapter, {
      type: 'SETTINGS_RESET',
      requestId: 'r3',
    });
    expect(reset).toEqual({ ok: true, requestId: 'r3', data: DEFAULT_SETTINGS });
  });

  it('returns INVALID_MESSAGE for malformed requests', async () => {
    const { adapter } = createMemoryAdapter();
    const res = await handleExtensionMessage(adapter, { bad: true });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('INVALID_MESSAGE');
    }
  });

  it('loads settings before establishing initial UI state and syncs defaultExpandedMore', async () => {
    const { adapter } = createMemoryAdapter();

    // Update defaultExpandedMore to true; persisted UI state must sync immediately
    await handleExtensionMessage(adapter, {
      type: 'SETTINGS_SET',
      requestId: 's1',
      payload: { defaultExpandedMore: true },
    });

    const snapshot = await handleExtensionMessage(adapter, {
      type: 'STUDIO_SNAPSHOT_GET',
      requestId: 's2',
    });
    expect(snapshot.ok).toBe(true);
    if (snapshot.ok) {
      const data = snapshot.data as {
        settings: { defaultExpandedMore: boolean };
        uiState: { moreExpanded: boolean | null };
      };
      expect(data.settings.defaultExpandedMore).toBe(true);
      expect(data.uiState.moreExpanded).toBe(true);
    }

    // Resetting settings resets synchronized moreExpanded state back to false
    await handleExtensionMessage(adapter, {
      type: 'SETTINGS_RESET',
      requestId: 's3',
    });
    const uiAfterReset = await handleExtensionMessage(adapter, {
      type: 'TOOLBAR_STATE_GET',
      requestId: 's4',
    });
    expect(uiAfterReset.ok).toBe(true);
    if (uiAfterReset.ok) {
      expect((uiAfterReset.data as { moreExpanded: boolean | null }).moreExpanded).toBe(false);
    }
  });

  it('normalizes pasted companion bearer tokens (strips Bearer prefix, quotes, and trailing commas)', async () => {
    const { adapter } = createMemoryAdapter();
    const res = await handleExtensionMessage(adapter, {
      type: 'COMPANION_CONFIG_SET',
      requestId: 'c1',
      payload: { token: '  Bearer "abcdef1234567890", ' },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect((res.data as { token: string }).token).toBe('abcdef1234567890');
    }
  });
});
