import type { ElementDimensions, ToolbarPosition } from '@wis/shared-types';
import { DEFAULT_VIEWPORT_MARGIN, clampWorkspaceSize } from '@wis/shared-utils';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

interface UseResizeOptions {
  readonly initialSize: ElementDimensions | null;
  readonly defaultSize: ElementDimensions;
  readonly minSize?: ElementDimensions;
  readonly anchorOrigin?: ToolbarPosition | null;
  readonly onBeforeStart?: () => ToolbarPosition;
  readonly onCommitSize: (
    size: ElementDimensions,
    committedOrigin?: ToolbarPosition,
  ) => Promise<void>;
}

interface ActiveResize {
  readonly pointerId: number;
  readonly axis: 'se' | 'e' | 's';
  readonly startX: number;
  readonly startY: number;
  readonly originSize: ElementDimensions;
  readonly originPos: ToolbarPosition;
}

export function useResize({
  initialSize,
  defaultSize,
  minSize = { width: 320, height: 260 },
  anchorOrigin,
  onBeforeStart,
  onCommitSize,
}: UseResizeOptions) {
  const [storedSize, setStoredSize] = useState<ElementDimensions | null>(() => initialSize);
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const resizeRef = useRef<ActiveResize | null>(null);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const currentSize = clampWorkspaceSize(
    storedSize ?? initialSize ?? defaultSize,
    viewport,
    minSize,
  );

  const clampAgainstOrigin = useCallback(
    (desired: ElementDimensions, origin: ToolbarPosition): ElementDimensions => {
      const vp = { width: window.innerWidth, height: window.innerHeight };
      const base = clampWorkspaceSize(desired, vp, minSize);
      const maxRightWidth = Math.max(
        Math.min(minSize.width, vp.width - DEFAULT_VIEWPORT_MARGIN * 2),
        vp.width - origin.x - DEFAULT_VIEWPORT_MARGIN,
      );
      const maxBottomHeight = Math.max(
        Math.min(minSize.height, vp.height - DEFAULT_VIEWPORT_MARGIN * 2),
        vp.height - origin.y - DEFAULT_VIEWPORT_MARGIN,
      );
      return {
        width: Math.round(Math.min(base.width, maxRightWidth)),
        height: Math.round(Math.min(base.height, maxBottomHeight)),
      };
    },
    [minSize],
  );

  const startResize = useCallback(
    (axis: 'se' | 'e' | 's') => (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const lockedOrigin = onBeforeStart?.() ??
        anchorOrigin ?? { x: DEFAULT_VIEWPORT_MARGIN, y: DEFAULT_VIEWPORT_MARGIN };
      resizeRef.current = {
        pointerId: e.pointerId,
        axis,
        startX: e.clientX,
        startY: e.clientY,
        originSize: currentSize,
        originPos: lockedOrigin,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [anchorOrigin, currentSize, onBeforeStart],
  );

  const computeNextSize = useCallback(
    (active: ActiveResize, clientX: number, clientY: number): ElementDimensions => {
      const dx = active.axis === 's' ? 0 : clientX - active.startX;
      const dy = active.axis === 'e' ? 0 : clientY - active.startY;
      return clampAgainstOrigin(
        {
          width: active.originSize.width + dx,
          height: active.originSize.height + dy,
        },
        active.originPos,
      );
    },
    [clampAgainstOrigin],
  );

  const onResizeMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const active = resizeRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      setStoredSize(computeNextSize(active, e.clientX, e.clientY));
    },
    [computeNextSize],
  );

  const onResizeEnd = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const active = resizeRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      resizeRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const finalSize = computeNextSize(active, e.clientX, e.clientY);
      setStoredSize(finalSize);
      void onCommitSize(finalSize, active.originPos);
    },
    [computeNextSize, onCommitSize],
  );

  const resetSize = useCallback(() => {
    const clamped = clampWorkspaceSize(
      defaultSize,
      { width: window.innerWidth, height: window.innerHeight },
      minSize,
    );
    setStoredSize(null);
    return clamped;
  }, [defaultSize, minSize]);

  return {
    size: currentSize,
    startResize,
    resizeMoveProps: {
      onPointerMove: onResizeMove,
      onPointerUp: onResizeEnd,
      onPointerCancel: onResizeEnd,
    },
    resetSize,
  };
}
