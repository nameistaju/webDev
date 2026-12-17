import type { MeasurementSnapshot } from '@wis/shared-types';
import { Crosshair, RotateCcw } from 'lucide-react';
import { getStudioTokens } from '../../styles/tokens.js';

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
  const tokens = getStudioTokens(isDark);
  const muted = tokens.textMuted;
  const btn = tokens.btn;

  const isMeasuring = pickerMode === 'measure-primary' || pickerMode === 'measure-target';
  const { primary, target, distance } = snapshot;

  return (
    <div data-testid="wis-panel-measure" className="flex min-h-0 flex-1 flex-col gap-2 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="wis-measure-pick-btn"
          onClick={onStartMeasure}
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-medium ${
            isMeasuring ? tokens.pillActive : btn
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
          <div className={`rounded border p-1.5 ${tokens.divider}`}>
            <div className={`font-semibold ${isDark ? 'text-violet-400' : 'text-violet-700'}`}>
              Primary: {primary.label}
            </div>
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
