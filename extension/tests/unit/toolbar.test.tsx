import type { StudioSettings, StudioStateSnapshot, ToolbarUiState } from '@wis/shared-types';
import { DEFAULT_STUDIO_SNAPSHOT } from '@wis/shared-utils';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToolbarApp, type ToolbarBridge } from '../../src/modules/toolbar/index.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function createMockBridge(initial: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT): ToolbarBridge {
  let settings: StudioSettings = { ...initial.settings };
  let uiState: ToolbarUiState = { ...initial.uiState };

  return {
    updateSettings: vi.fn<ToolbarBridge['updateSettings']>((patch) => {
      settings = { ...settings, ...patch };
      return Promise.resolve(settings);
    }),
    resetSettings: vi.fn<ToolbarBridge['resetSettings']>(() => {
      settings = { ...DEFAULT_STUDIO_SNAPSHOT.settings };
      return Promise.resolve(settings);
    }),
    updateUiState: vi.fn<ToolbarBridge['updateUiState']>((patch) => {
      uiState = { ...uiState, ...patch };
      return Promise.resolve(uiState);
    }),
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mountToolbar(
  bridge: ToolbarBridge,
  onClose: () => void = () => {},
  snapshot: StudioStateSnapshot = DEFAULT_STUDIO_SNAPSHOT,
) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <ToolbarApp initialSnapshot={snapshot} bridge={bridge} onRequestClose={onClose} />,
    );
  });
  return container;
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
});

function byTestId(host: HTMLElement, id: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) {
    throw new Error(`Missing element with data-testid="${id}"`);
  }
  return el;
}

async function clickAndFlush(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
    await Promise.resolve();
  });
}

describe('ToolbarApp', () => {
  it('renders 14 main tools and reveals 7 additional tools when expanded', async () => {
    const host = mountToolbar(createMockBridge());

    const mainContainer = byTestId(host, 'wis-main-tools');
    expect(mainContainer.querySelectorAll('button')).toHaveLength(14);
    expect(host.querySelector('[data-testid="wis-more-tools"]')).toBeNull();

    await clickAndFlush(byTestId(host, 'wis-more-toggle'));

    const moreContainer = byTestId(host, 'wis-more-tools');
    expect(moreContainer.querySelectorAll('button')).toHaveLength(7);
  });

  it('shows honest planned status card when any tool is selected', async () => {
    const host = mountToolbar(createMockBridge());

    await clickAndFlush(byTestId(host, 'wis-tool-inspect'));

    const card = byTestId(host, 'wis-planned-card');
    expect(card.textContent).toContain('Inspect');
    expect(card.textContent).toContain('Planned · Phase 2');
  });

  it('supports minimize/restore, theme toggle, settings panel, and close callback', async () => {
    const onClose = vi.fn();
    const host = mountToolbar(createMockBridge(), onClose);

    await clickAndFlush(byTestId(host, 'wis-theme-toggle'));
    expect(byTestId(host, 'wis-toolbar').getAttribute('data-theme')).toBe('light');

    await clickAndFlush(byTestId(host, 'wis-settings-toggle'));
    expect(byTestId(host, 'wis-settings-panel')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-minimize-btn'));
    expect(byTestId(host, 'wis-toolbar-minimized')).toBeTruthy();

    await clickAndFlush(byTestId(host, 'wis-restore-btn'));
    expect(byTestId(host, 'wis-toolbar')).toBeTruthy();

    byTestId(host, 'wis-close-btn').click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('honors defaultExpandedMore on initial mount and syncs live when toggled in settings', async () => {
    const initialWithDefault: StudioStateSnapshot = {
      settings: { ...DEFAULT_STUDIO_SNAPSHOT.settings, defaultExpandedMore: true },
      uiState: { ...DEFAULT_STUDIO_SNAPSHOT.uiState, moreExpanded: null },
    };
    const host = mountToolbar(createMockBridge(initialWithDefault), () => {}, initialWithDefault);

    // Extra tools drawer is expanded immediately on initial mount
    expect(byTestId(host, 'wis-more-tools').querySelectorAll('button')).toHaveLength(7);

    // Selecting a tool preserves expanded state
    await clickAndFlush(byTestId(host, 'wis-tool-inspect'));
    expect(byTestId(host, 'wis-more-tools').querySelectorAll('button')).toHaveLength(7);

    // Unchecking "Expand extra tools by default" in settings collapses live drawer immediately
    await clickAndFlush(byTestId(host, 'wis-settings-toggle'));
    await clickAndFlush(byTestId(host, 'wis-setting-default-expanded'));
    expect(host.querySelector('[data-testid="wis-more-tools"]')).toBeNull();
  });
});
