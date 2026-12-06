import type { MeasurementSnapshot } from '@wis/shared-types';
import { Crosshair, RotateCcw } from 'lucide-react';

interface MeasurePanelProps {
  readonly snapshot: MeasurementSnapshot;
  readonly pickerMode: 'idle' | 'inspect' | 'measure-primary' | 'measure-target';
  readonly isDark: boolean;
  readonly onStartMeasure: () => void;
  readonly onClear: () => void;
}

export function MeasurePanel({
  snapshot,
  pickerMode,
  isDark,
  onStartMeasure,
  onClear,
}: MeasurePanelProps) {
  const surface = isDark ? 'border-zinc-800 bg-zinc-900/80' : 'border-zinc-200 bg-zinc-50';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/50'
    : 'border-zinc-300 bg-white text-zinc-800 hover:border-violet-500/60';

  const isMeasuring = pickerMode === 'measure-primary' || pickerMode === 'measure-target';
  const { primary, target, distance } = snapshot;

  return (
    <div
      data-testid="wis-panel-measure"
      className={`mt-2 rounded-lg border p-2.5 text-[11px] ${surface}`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="wis-measure-pick-btn"
          onClick={onStartMeasure}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${
            isMeasuring ? 'border-violet-500 bg-violet-500/20 text-violet-300' : btn
          }`}
        >
          <Crosshair className="h-3 w-3" aria-hidden="true" />
          {pickerMode === 'measure-primary'
            ? 'Click 1st element...'
            : pickerMode === 'measure-target'
              ? 'Click 2nd element...'
              : 'Measure Two Elements'}
        </button>

        <button
          type="button"
          onClick={onClear}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] ${btn}`}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" /> Clear
        </button>
      </div>

      {!primary ? (
        <p className={`mt-2 text-[10px] ${muted}`}>
          Select a first element and a second element to measure bounding box, margin, padding,
          gaps, and exact edge-to-edge distances.
        </p>
      ) : (
        <div className="mt-2 space-y-1.5 font-mono text-[10px]">
          <div className="rounded border border-zinc-700/50 p-1.5">
            <div className="font-semibold text-violet-400">Primary: {primary.label}</div>
            <div className={muted}>
              size: {primary.rect.width}×{primary.rect.height}px · pos: ({primary.rect.x},{' '}
              {primary.rect.y})
            </div>
            <div className={muted}>
              {primary.positioning.position} ({primary.positioning.display}) · z-index:{' '}
              {primary.positioning.zIndex} · gap: {primary.positioning.rowGap}/
              {primary.positioning.columnGap}
            </div>
            <div className={muted}>
              margin: {primary.boxModel.margin.top}/{primary.boxModel.margin.right}/
              {primary.boxModel.margin.bottom}/{primary.boxModel.margin.left} · padding:{' '}
              {primary.boxModel.padding.top}/{primary.boxModel.padding.right}/
              {primary.boxModel.padding.bottom}/{primary.boxModel.padding.left}
            </div>
          </div>

          {target && distance && (
            <div
              data-testid="wis-measure-distance"
              className="rounded border border-cyan-500/40 bg-cyan-500/5 p-1.5"
            >
              <div className="font-semibold text-cyan-400">Target: {target.label}</div>
              <div>
                Horizontal Gap: <strong>{distance.horizontalGap}px</strong> · Vertical Gap:{' '}
                <strong>{distance.verticalGap}px</strong>
              </div>
              <div className={muted}>
                Δleft: {distance.leftDelta}px · Δtop: {distance.topDelta}px · Δcenter: (
                {distance.centerDx}, {distance.centerDy})px
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
