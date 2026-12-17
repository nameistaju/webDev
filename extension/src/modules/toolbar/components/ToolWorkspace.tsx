import type { ElementDimensions, ToolbarPosition, ViewportSize } from '@wis/shared-types';
import {
  clampToolbarPosition,
  clampWorkspaceSize,
  computeSmartWorkspacePosition,
} from '@wis/shared-utils';
import { GripHorizontal, Maximize2, Minimize2, Minus, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useDrag } from '../hooks/useDrag.js';
import { useResize } from '../hooks/useResize.js';
import { getStudioTokens } from '../styles/tokens.js';
import { WorkspaceErrorBoundary } from './WorkspaceErrorBoundary.js';

export interface ToolbarAnchorRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface ToolWorkspaceProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly badge?: string;
  readonly dockSide?: 'center' | 'right';
  readonly theme: 'dark' | 'light';
  readonly toolbarRect: ToolbarAnchorRect;
  readonly defaultSize: ElementDimensions;
  readonly minSize?: ElementDimensions;
  readonly initialPosition: ToolbarPosition | null;
  readonly initialSize: ElementDimensions | null;
  readonly minimized: boolean;
  readonly maximized: boolean;
  readonly headerActions?: ReactNode;
  readonly onCommitPosition: (position: ToolbarPosition | null) => Promise<void>;
  readonly onCommitSize: (
    size: ElementDimensions | null,
    committedPosition?: ToolbarPosition,
  ) => Promise<void>;
  readonly onResetLayout: () => Promise<void>;
  readonly onToggleMinimize: () => void;
  readonly onToggleMaximize: () => void;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

const VIEWPORT_MARGIN = 12;

export function ToolWorkspace({
  title,
  subtitle,
  badge,
  dockSide = 'center',
  theme,
  toolbarRect,
  defaultSize,
  minSize = { width: 320, height: 260 },
  initialPosition,
  initialSize,
  minimized,
  maximized,
  headerActions,
  onCommitPosition,
  onCommitSize,
  onResetLayout,
  onToggleMinimize,
  onToggleMaximize,
  onClose,
  children,
}: ToolWorkspaceProps) {
  const tokens = getStudioTokens(theme === 'dark');
  const computedPosRef = useRef<ToolbarPosition>({ x: VIEWPORT_MARGIN, y: VIEWPORT_MARGIN });

  const computeDefaultPos = useCallback(
    (panelSize: ElementDimensions, vp: ViewportSize): ToolbarPosition => {
      if (dockSide === 'right') {
        const clamped = clampWorkspaceSize(panelSize, vp, minSize, VIEWPORT_MARGIN);
        const rightX = Math.max(VIEWPORT_MARGIN, vp.width - clamped.width - VIEWPORT_MARGIN);
        const maxBottomY = Math.max(VIEWPORT_MARGIN, toolbarRect.y - clamped.height - 10);
        const preferredY = Math.min(VIEWPORT_MARGIN + 4, maxBottomY);
        return clampToolbarPosition(
          { x: rightX, y: Math.max(VIEWPORT_MARGIN, preferredY) },
          clamped,
          vp,
          VIEWPORT_MARGIN,
        );
      }
      return computeSmartWorkspacePosition(toolbarRect, panelSize, vp, VIEWPORT_MARGIN);
    },
    [dockSide, minSize, toolbarRect],
  );

  const resolveSmartPosition = useCallback(
    (measuredSize: ElementDimensions, vp: ViewportSize) => {
      const clampedSize = clampWorkspaceSize(
        measuredSize.width > 0 ? measuredSize : defaultSize,
        vp,
        minSize,
        VIEWPORT_MARGIN,
      );
      return computeDefaultPos(clampedSize, vp);
    },
    [computeDefaultPos, defaultSize, minSize],
  );

  const {
    containerRef,
    viewport,
    position: draggedPos,
    announcement,
    dragHandlers,
    onHandleKeyDown,
    lockPosition,
    clearPosition,
  } = useDrag({
    initialPosition,
    fallbackSize: initialSize ?? defaultSize,
    label: `${title} workspace`,
    onResolveDefaultPosition: resolveSmartPosition,
    onCommitPosition: (nextPos) => onCommitPosition(nextPos),
  });

  const handleBeforeResizeStart = useCallback(() => {
    const locked = computedPosRef.current;
    lockPosition(locked);
    return locked;
  }, [lockPosition]);

  const { size, startResize, resizeMoveProps, resetSize } = useResize({
    initialSize,
    defaultSize,
    minSize,
    onBeforeStart: handleBeforeResizeStart,
    onCommitSize: (nextSize, origin) => onCommitSize(nextSize, origin),
  });

  const toolbarIsAtBottom =
    toolbarRect.y > viewport.height * 0.5 && toolbarRect.y < viewport.height;
  const maxHeightAboveDock = toolbarIsAtBottom
    ? Math.max(220, toolbarRect.y - VIEWPORT_MARGIN * 2)
    : Math.max(220, viewport.height - VIEWPORT_MARGIN * 2);

  const effectiveSize: ElementDimensions = useMemo(
    () =>
      maximized
        ? {
            width: Math.max(280, viewport.width - VIEWPORT_MARGIN * 2),
            height: Math.max(240, maxHeightAboveDock),
          }
        : minimized
          ? {
              width: Math.min(size.width, Math.max(260, viewport.width - VIEWPORT_MARGIN * 2)),
              height: 40,
            }
          : {
              width: Math.min(size.width, Math.max(280, viewport.width - VIEWPORT_MARGIN * 2)),
              height: draggedPos ? size.height : Math.min(size.height, maxHeightAboveDock),
            },
    [draggedPos, maxHeightAboveDock, maximized, minimized, size, viewport.width],
  );

  const computedPos = useMemo(
    () =>
      maximized
        ? { x: VIEWPORT_MARGIN, y: VIEWPORT_MARGIN }
        : draggedPos
          ? clampToolbarPosition(draggedPos, effectiveSize, viewport, VIEWPORT_MARGIN)
          : computeDefaultPos(effectiveSize, viewport),
    [computeDefaultPos, draggedPos, effectiveSize, maximized, viewport],
  );

  useEffect(() => {
    computedPosRef.current = computedPos;
  }, [computedPos]);

  return (
    <section
      ref={containerRef}
      role="region"
      aria-label={`${title} workspace`}
      data-testid="wis-workspace"
      data-wis-ui="true"
      data-theme={theme}
      data-maximized={maximized ? 'true' : 'false'}
      data-minimized={minimized ? 'true' : 'false'}
      style={{
        left: `${computedPos.x}px`,
        top: `${computedPos.y}px`,
        width: `${effectiveSize.width}px`,
        ...(minimized ? {} : { height: `${effectiveSize.height}px` }),
        maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
        maxHeight: draggedPos
          ? `calc(100dvh - ${VIEWPORT_MARGIN * 2}px)`
          : `${maxHeightAboveDock}px`,
        pointerEvents: 'auto',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className={`wis-surface fixed flex flex-col overflow-hidden rounded-xl border ${tokens.shellSurface}`}
    >
      <div className="wis-visually-hidden" aria-live="polite">
        {announcement}
      </div>

      {/* Workspace Draggable Header */}
      <header
        data-testid="wis-workspace-header"
        onDoubleClick={() => onToggleMaximize()}
        {...(maximized ? {} : dragHandlers)}
        className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 ${
          maximized ? '' : 'wis-drag-handle'
        } ${tokens.workspaceHeader}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {!maximized && (
            <button
              type="button"
              data-drag-handle="true"
              data-testid="wis-workspace-drag-handle"
              aria-label={`Move ${title} workspace. Use arrow keys to reposition.`}
              title="Drag or use arrow keys to move workspace"
              onKeyDown={onHandleKeyDown}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded ${tokens.iconBtn} wis-drag-handle`}
            >
              <GripHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <span className="h-2 w-2 shrink-0 rounded-full bg-violet-500" aria-hidden="true" />
          <h2 className="truncate text-[12px] font-semibold tracking-tight">{title}</h2>
          {subtitle && (
            <span className={`hidden truncate text-[10.5px] sm:inline ${tokens.textMuted}`}>
              {subtitle}
            </span>
          )}
          {badge && (
            <span
              className={`hidden shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium sm:inline-block ${tokens.badgeAccent}`}
            >
              {badge}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {headerActions}

          {(initialPosition || initialSize) && !maximized && (
            <button
              type="button"
              data-testid="wis-workspace-reset-layout"
              aria-label="Reset workspace position and size"
              title="Reset workspace layout"
              onClick={() => {
                resetSize();
                clearPosition();
                void onResetLayout();
              }}
              className={`inline-flex h-6 w-6 items-center justify-center rounded transition ${tokens.iconBtn}`}
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid="wis-workspace-minimize"
            aria-label={minimized ? 'Expand workspace' : 'Minimize workspace'}
            aria-expanded={!minimized}
            title={minimized ? 'Expand workspace' : 'Minimize workspace'}
            onClick={onToggleMinimize}
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition ${tokens.iconBtn}`}
          >
            {minimized ? (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="wis-workspace-maximize"
            aria-label={maximized ? 'Restore workspace size' : 'Maximize workspace'}
            aria-pressed={maximized}
            title={maximized ? 'Restore size' : 'Maximize'}
            onClick={onToggleMaximize}
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition ${tokens.iconBtn}`}
          >
            {maximized ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="wis-workspace-close"
            aria-label={`Close ${title} workspace`}
            title="Close workspace (Esc)"
            onClick={onClose}
            className={`inline-flex h-6 w-6 items-center justify-center rounded transition ${tokens.iconBtn}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Scrollable Workspace Content */}
      {!minimized && (
        <div
          data-testid="wis-workspace-body"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-3"
        >
          <WorkspaceErrorBoundary title={title} isDark={theme === 'dark'} onClose={onClose}>
            {children}
          </WorkspaceErrorBoundary>
        </div>
      )}

      {/* Resize Handles (Right, Bottom, Bottom-Right Corner) */}
      {!minimized && !maximized && (
        <>
          <div
            role="presentation"
            data-testid="wis-workspace-resize-e"
            onPointerDown={startResize('e')}
            {...resizeMoveProps}
            className="absolute top-9 right-0 bottom-3 w-1.5 cursor-ew-resize"
          />
          <div
            role="presentation"
            data-testid="wis-workspace-resize-s"
            onPointerDown={startResize('s')}
            {...resizeMoveProps}
            className="absolute right-3 bottom-0 left-3 h-1.5 cursor-ns-resize"
          />
          <div
            role="presentation"
            data-testid="wis-workspace-resize-se"
            title="Drag to resize workspace"
            onPointerDown={startResize('se')}
            {...resizeMoveProps}
            className="absolute right-0 bottom-0 flex h-3.5 w-3.5 cursor-nwse-resize items-end justify-end p-0.5 text-zinc-500 hover:text-violet-400"
          >
            <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" aria-hidden="true">
              <path
                d="M9 1L1 9M9 5L5 9"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </>
      )}
    </section>
  );
}
