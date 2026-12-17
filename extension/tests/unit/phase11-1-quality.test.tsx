import { formatBytes } from '@wis/shared-utils';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  downloadBlob,
  downloadTextBlob,
  sanitizeDownloadFilename,
} from '../../src/modules/shared/download.js';
import { ToolWorkspace } from '../../src/modules/toolbar/components/ToolWorkspace.js';
import { WorkspaceErrorBoundary } from '../../src/modules/toolbar/components/WorkspaceErrorBoundary.js';
import { getStudioTokens } from '../../src/modules/toolbar/styles/tokens.js';

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
  vi.restoreAllMocks();
});

function renderIntoDom(node: React.ReactNode): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(node);
  });
  return container;
}

describe('Phase 11.1 — WorkspaceErrorBoundary', () => {
  it('catches child render errors, logs them, renders fallback, and supports Retry recovery', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;

    function FlakyPanel() {
      if (shouldThrow) {
        throw new Error('Simulated panel crash on exotic DOM');
      }
      return <div data-testid="recovered-panel">Recovered Panel Content</div>;
    }

    const onClose = vi.fn();
    const host = renderIntoDom(
      <WorkspaceErrorBoundary title="Inspect" isDark={true} onClose={onClose}>
        <FlakyPanel />
      </WorkspaceErrorBoundary>,
    );

    expect(host.querySelector('[data-testid="wis-workspace-error-fallback"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="wis-workspace-error-message"]')?.textContent).toBe(
      'Simulated panel crash on exotic DOM',
    );
    expect(errorSpy).toHaveBeenCalled();

    // Fix underlying fault and click Retry
    shouldThrow = false;
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="wis-workspace-error-retry"]')?.click();
    });

    expect(host.querySelector('[data-testid="wis-workspace-error-fallback"]')).toBeNull();
    expect(host.querySelector('[data-testid="recovered-panel"]')?.textContent).toBe(
      'Recovered Panel Content',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes errored workspace cleanly while keeping surrounding toolbar UI alive', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    function BrokenPanel(): React.ReactNode {
      throw new Error('Fatal chart error');
    }

    function StudioHarness() {
      const [open, setOpen] = useState(true);
      const [counter, setCounter] = useState(0);
      return (
        <div>
          <button
            type="button"
            data-testid="toolbar-alive-btn"
            onClick={() => setCounter((c) => c + 1)}
          >
            Clicks: {counter}
          </button>
          {open && (
            <ToolWorkspace
              title="Broken Tool"
              theme="light"
              toolbarRect={{ x: 100, y: 600, width: 520, height: 120 }}
              defaultSize={{ width: 480, height: 320 }}
              initialPosition={null}
              initialSize={null}
              minimized={false}
              maximized={false}
              onCommitPosition={() => Promise.resolve()}
              onCommitSize={() => Promise.resolve()}
              onResetLayout={() => Promise.resolve()}
              onToggleMinimize={() => {}}
              onToggleMaximize={() => {}}
              onClose={() => setOpen(false)}
            >
              <BrokenPanel />
            </ToolWorkspace>
          )}
        </div>
      );
    }

    const host = renderIntoDom(<StudioHarness />);
    expect(host.querySelector('[data-testid="wis-workspace-error-fallback"]')).not.toBeNull();

    // Sibling toolbar stays interactive while workspace is in error state
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="toolbar-alive-btn"]')?.click();
    });
    expect(host.querySelector('[data-testid="toolbar-alive-btn"]')?.textContent).toBe('Clicks: 1');

    // Close Tool unmounts errored workspace cleanly
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-testid="wis-workspace-error-close"]')?.click();
    });
    expect(host.querySelector('[data-testid="wis-workspace"]')).toBeNull();
    expect(host.querySelector('[data-testid="toolbar-alive-btn"]')?.textContent).toBe('Clicks: 1');
  });
});

describe('Phase 11.1 — Shared Utilities & Browser Download Helper', () => {
  it('formats byte values cleanly across edge cases and units', () => {
    expect(formatBytes(null)).toBe('');
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(Number.NaN)).toBe('');
    expect(formatBytes(-5)).toBe('');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB');
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.00 GB');
  });

  it('sanitizes unsafe download filenames and preserves extensions', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeDownloadFilename('my report: <v1>?.pdf')).toBe('my-report-v1-.pdf');
    expect(sanitizeDownloadFilename('...')).toBe('download');
    expect(sanitizeDownloadFilename('', 'fallback.zip')).toBe('fallback.zip');
    const veryLong = `${'a'.repeat(160)}.json`;
    const bounded = sanitizeDownloadFilename(veryLong);
    expect(bounded.length).toBeLessThanOrEqual(128);
    expect(bounded.endsWith('.json')).toBe(true);
  });

  it('triggers download cleanly, removes temporary anchor, and revokes object URLs on success and failure', () => {
    vi.useFakeTimers();
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-1');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    const ok = downloadTextBlob(document, 'report.md', '# Hello', 'text/markdown');
    expect(ok).toBe(true);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(document.body.querySelectorAll('a')).toHaveLength(0);

    vi.advanceTimersByTime(1600);
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-1');

    // Failure path: anchor.click throws -> must still remove anchor and revoke immediately
    createSpy.mockReturnValueOnce('blob:mock-fail');
    clickSpy.mockImplementationOnce(() => {
      throw new Error('Blocked click');
    });
    const failed = downloadBlob(document, 'bad.zip', new Blob(['x']), { revokeDelayMs: 1000 });
    expect(failed).toBe(false);
    expect(document.body.querySelectorAll('a')).toHaveLength(0);
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-fail');
    vi.useRealTimers();
  });

  it('provides distinct high-contrast semantic text tokens for dark vs light themes', () => {
    const dark = getStudioTokens(true);
    const light = getStudioTokens(false);
    expect(dark.textAccent).toBe('text-violet-300');
    expect(light.textAccent).toBe('text-violet-700');
    expect(dark.textWarning).toBe('text-amber-300');
    expect(light.textWarning).toBe('text-amber-700');
    expect(dark.textSuccess).toBe('text-emerald-300');
    expect(light.textSuccess).toBe('text-emerald-700');
    expect(dark.textDanger).toBe('text-rose-300');
    expect(light.textDanger).toBe('text-rose-700');
  });
});
