import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { getStudioTokens } from '../styles/tokens.js';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastNotice {
  readonly id: string;
  readonly kind: ToastKind;
  readonly message: string;
}

interface ToastStackProps {
  readonly toasts: readonly ToastNotice[];
  readonly isDark: boolean;
  readonly onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, isDark, onDismiss }: ToastStackProps) {
  const tokens = getStudioTokens(isDark);
  if (toasts.length === 0) return null;

  return (
    <div
      data-testid="wis-toast-stack"
      data-wis-ui="true"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-xs flex-col gap-1.5"
    >
      {toasts.map((toast) => {
        const toneClass =
          toast.kind === 'error'
            ? tokens.bannerError
            : toast.kind === 'warning'
              ? tokens.bannerWarning
              : toast.kind === 'success'
                ? tokens.bannerSuccess
                : tokens.cardSurface;
        return (
          <div
            key={toast.id}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            data-testid={`wis-toast-${toast.kind}`}
            className={`wis-surface pointer-events-auto flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] shadow-lg ${toneClass}`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : toast.kind === 'warning' ? (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : toast.kind === 'error' ? (
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 rounded p-0.5 opacity-75 hover:opacity-100"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
