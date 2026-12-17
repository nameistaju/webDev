import { AlertTriangle, RotateCcw, X } from 'lucide-react';
import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { getStudioTokens } from '../styles/tokens.js';

export interface WorkspaceErrorBoundaryProps {
  readonly title: string;
  readonly isDark: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

interface WorkspaceErrorBoundaryState {
  readonly hasError: boolean;
  readonly errorMessage: string;
  readonly retryCount: number;
}

function toSafeFallbackMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const singleLine = raw.replace(/\s+/g, ' ').trim();
  if (!singleLine) {
    return 'An unexpected error occurred while rendering this tool workspace.';
  }
  return singleLine.length > 180 ? `${singleLine.slice(0, 177)}...` : singleLine;
}

export class WorkspaceErrorBoundary extends Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  override state: WorkspaceErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
    retryCount: 0,
  };

  static getDerivedStateFromError(error: unknown): Partial<WorkspaceErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: toSafeFallbackMessage(error),
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[Web Inspector Studio] Workspace "${this.props.title}" encountered a render error:`,
      error,
      info.componentStack,
    );
  }

  private readonly handleRetry = (): void => {
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      retryCount: prev.retryCount + 1,
    }));
  };

  private readonly handleClose = (): void => {
    this.setState({
      hasError: false,
      errorMessage: '',
    });
    try {
      this.props.onClose();
    } catch (closeErr) {
      console.error('[Web Inspector Studio] Failed to close errored workspace:', closeErr);
    }
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return <Fragment key={this.state.retryCount}>{this.props.children}</Fragment>;
    }

    const tokens = getStudioTokens(this.props.isDark);
    const safeTitle = this.props.title || 'Tool';

    return (
      <div
        role="alert"
        data-testid="wis-workspace-error-fallback"
        className={`flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border p-4 text-center ${tokens.cardSurface}`}
      >
        <div
          className={`flex h-9 w-9 items-center justify-center rounded-full border ${tokens.bannerError}`}
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
        </div>

        <div className="max-w-sm space-y-1">
          <h3 className={`text-xs font-semibold ${tokens.textPrimary}`}>
            {safeTitle} encountered an error
          </h3>
          <p
            data-testid="wis-workspace-error-message"
            className={`text-[11px] ${tokens.textMuted}`}
          >
            {this.state.errorMessage}
          </p>
          <p className={`text-[10px] ${tokens.textMuted}`}>
            The floating toolbar and other tools remain unaffected.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            data-testid="wis-workspace-error-retry"
            onClick={this.handleRetry}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium transition ${tokens.btnPrimary}`}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Retry
          </button>
          <button
            type="button"
            data-testid="wis-workspace-error-close"
            onClick={this.handleClose}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition ${tokens.btn}`}
          >
            <X className="h-3 w-3" aria-hidden="true" />
            Close Tool
          </button>
        </div>
      </div>
    );
  }
}
