import type {
  EditHistoryStatus,
  EditableCategory,
  EditableElementSnapshot,
  EditableStylePropertyState,
  ValidationResult,
} from '@wis/shared-types';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { parseCssColor } from '../../../css-engine/index.js';
import { getStudioTokens } from '../../styles/tokens.js';
import { copyText } from '../../utils/clipboard.js';
import { EditHistoryBar } from './EditHistoryBar.js';

interface VisualEditorPanelProps {
  readonly snapshot: EditableElementSnapshot;
  readonly historyStatus: EditHistoryStatus;
  readonly isDark: boolean;
  readonly onApplyStyle: (
    property: string,
    rawValue: string,
    groupKey?: string,
  ) => ValidationResult;
  readonly onResetProperty: (property: string) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetElement: () => void;
  readonly onResetPage: () => void;
}

interface FieldConfig {
  readonly property: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly options?: readonly string[];
  readonly kind?: 'text' | 'select' | 'slider' | 'gradient';
  readonly presets?: readonly { readonly label: string; readonly value: string }[];
}

const SVG_TAGS = new Set([
  'svg',
  'path',
  'circle',
  'rect',
  'polygon',
  'polyline',
  'line',
  'ellipse',
  'g',
  'text',
  'tspan',
]);

const COLOR_ROWS: readonly {
  readonly property: string;
  readonly label: string;
  readonly svgOnly?: boolean;
}[] = [
  { property: 'color', label: 'Text Color' },
  { property: 'background-color', label: 'Background Color' },
  { property: 'border-color', label: 'Border Color' },
  { property: 'fill', label: 'SVG Fill', svgOnly: true },
  { property: 'stroke', label: 'SVG Stroke', svgOnly: true },
];

const GRADIENT_PRESETS = [
  { label: 'None', value: 'none' },
  { label: 'Violet', value: 'linear-gradient(135deg, #6d28d9, #a855f7)' },
  { label: 'Ocean', value: 'linear-gradient(135deg, #0ea5e9, #6366f1)' },
  { label: 'Sunset', value: 'linear-gradient(135deg, #f97316, #ec4899)' },
] as const;

const SHADOW_PRESETS = [
  { label: 'None', value: 'none' },
  { label: 'Subtle', value: '0 2px 8px rgba(0, 0, 0, 0.14)' },
  { label: 'Card', value: '0 10px 25px rgba(15, 23, 42, 0.25)' },
  { label: 'Glow', value: '0 0 0 2px rgba(139, 92, 246, 0.45)' },
] as const;

const CATEGORY_FIELDS: Readonly<
  Record<Exclude<EditableCategory, 'color'>, readonly FieldConfig[]>
> = {
  typography: [
    {
      property: 'font-family',
      label: 'Font Family',
      placeholder: 'system-ui, sans-serif',
      presets: [
        { label: 'Sans', value: 'system-ui, -apple-system, sans-serif' },
        { label: 'Serif', value: 'Georgia, Cambria, serif' },
        { label: 'Mono', value: 'ui-monospace, SFMono-Regular, monospace' },
      ],
    },
    { property: 'font-size', label: 'Font Size', placeholder: '16px / 1rem' },
    {
      property: 'font-weight',
      label: 'Font Weight',
      kind: 'select',
      options: ['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900'],
    },
    { property: 'line-height', label: 'Line Height', placeholder: '1.5 / 24px / normal' },
    { property: 'letter-spacing', label: 'Letter Spacing', placeholder: 'normal / 0.04em' },
    {
      property: 'text-align',
      label: 'Text Align',
      kind: 'select',
      options: ['left', 'center', 'right', 'justify', 'start', 'end'],
    },
    {
      property: 'text-decoration',
      label: 'Text Decoration',
      kind: 'select',
      options: ['none', 'underline', 'overline', 'line-through'],
    },
    {
      property: 'text-transform',
      label: 'Text Transform',
      kind: 'select',
      options: ['none', 'uppercase', 'lowercase', 'capitalize'],
    },
    {
      property: 'font-style',
      label: 'Font Style',
      kind: 'select',
      options: ['normal', 'italic', 'oblique'],
    },
  ],
  spacing: [
    { property: 'width', label: 'Width', placeholder: 'auto / 240px / 100%' },
    { property: 'height', label: 'Height', placeholder: 'auto / 120px' },
    { property: 'min-width', label: 'Min Width', placeholder: 'auto / 0px' },
    { property: 'max-width', label: 'Max Width', placeholder: 'none / 640px' },
    { property: 'min-height', label: 'Min Height', placeholder: 'auto / 0px' },
    { property: 'max-height', label: 'Max Height', placeholder: 'none / 400px' },
    { property: 'margin-top', label: 'Margin Top', placeholder: '0px / auto' },
    { property: 'margin-right', label: 'Margin Right', placeholder: '0px / auto' },
    { property: 'margin-bottom', label: 'Margin Bottom', placeholder: '0px / auto' },
    { property: 'margin-left', label: 'Margin Left', placeholder: '0px / auto' },
    { property: 'padding-top', label: 'Padding Top', placeholder: '0px / 1rem' },
    { property: 'padding-right', label: 'Padding Right', placeholder: '0px / 1rem' },
    { property: 'padding-bottom', label: 'Padding Bottom', placeholder: '0px / 1rem' },
    { property: 'padding-left', label: 'Padding Left', placeholder: '0px / 1rem' },
    { property: 'row-gap', label: 'Row Gap', placeholder: '0px / 12px' },
    { property: 'column-gap', label: 'Column Gap', placeholder: '0px / 12px' },
    {
      property: 'box-sizing',
      label: 'Box Sizing',
      kind: 'select',
      options: ['content-box', 'border-box'],
    },
  ],
  appearance: [
    { property: 'border-width', label: 'Border Width', placeholder: '0px / 2px' },
    {
      property: 'border-style',
      label: 'Border Style',
      kind: 'select',
      options: ['none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge'],
    },
    { property: 'border-radius', label: 'Border Radius', placeholder: '0px / 8px / 50%' },
    {
      property: 'box-shadow',
      label: 'Box Shadow',
      placeholder: 'none / 0 4px 12px rgba(0,0,0,0.2)',
      presets: SHADOW_PRESETS,
    },
    { property: 'opacity', label: 'Opacity', kind: 'slider', placeholder: '0 to 1' },
    { property: 'background', label: 'Background', placeholder: 'CSS background or color' },
    {
      property: 'overflow',
      label: 'Overflow',
      kind: 'select',
      options: ['visible', 'hidden', 'auto', 'scroll', 'clip'],
    },
  ],
};

function toSevenCharHex(rawValue: string): string {
  const parsed = parseCssColor(rawValue);
  if (!parsed) return '#000000';
  return parsed.hex.slice(0, 7);
}

export function VisualEditorPanel({
  snapshot,
  historyStatus,
  isDark,
  onApplyStyle,
  onResetProperty,
  onUndo,
  onRedo,
  onResetElement,
  onResetPage,
}: VisualEditorPanelProps) {
  const [category, setCategory] = useState<EditableCategory>('color');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [copiedProp, setCopiedProp] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const draftKey = (prop: string) => `${snapshot.nodeId}:${prop}`;

  const clearAllDrafts = () => {
    setDrafts({});
    setErrors({});
  };

  const handleResetProp = (property: string) => {
    const key = draftKey(property);
    setDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    onResetProperty(property);
  };

  const handleUndo = () => {
    clearAllDrafts();
    onUndo();
  };

  const handleRedo = () => {
    clearAllDrafts();
    onRedo();
  };

  const handleResetElement = () => {
    clearAllDrafts();
    onResetElement();
  };

  const handleResetPage = () => {
    clearAllDrafts();
    onResetPage();
  };

  const muted = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const btn = isDark
    ? 'border-zinc-700 bg-zinc-800/80 text-zinc-200 hover:border-violet-500/60'
    : 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:border-violet-500';
  const inputSurface = isDark
    ? 'border-zinc-700 bg-zinc-950 text-zinc-100 focus:border-violet-500'
    : 'border-zinc-300 bg-white text-zinc-900 focus:border-violet-500';
  const rowCard = isDark ? 'border-zinc-800/90 bg-zinc-900/55' : 'border-zinc-200 bg-zinc-50';

  const commitValue = (property: string, value: string, keepDraftOnValid = false) => {
    const key = draftKey(property);
    const result = onApplyStyle(property, value, `${snapshot.nodeId}:${property}`);
    if (result.ok) {
      setErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (!keepDraftOnValid) {
        setDrafts((prev) => {
          if (!(key in prev)) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    } else {
      setErrors((prev) => ({ ...prev, [key]: result.error }));
    }
  };

  const handleCopyColor = async (property: string, value: string) => {
    await copyText(value, rootRef.current?.getRootNode());
    setCopiedProp(property);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedProp(null), 1300);
  };

  const getDisplayValue = (state: EditableStylePropertyState | undefined): string => {
    if (!state) return '';
    const key = draftKey(state.property);
    if (key in drafts) return drafts[key]!;
    return state.inlineValue || state.computedValue;
  };

  const isSvg = SVG_TAGS.has(snapshot.tagName);
  const elementModCount = snapshot.modifiedStyleCount + snapshot.modifiedTextCount;

  return (
    <div ref={rootRef} data-testid="wis-visual-editor" className="space-y-2">
      <EditHistoryBar
        status={historyStatus}
        isDark={isDark}
        selectedNodeId={snapshot.nodeId}
        selectedElementModifiedCount={elementModCount}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onResetElement={handleResetElement}
        onResetPage={handleResetPage}
      />

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1">
        {(
          [
            ['color', 'Colors'],
            ['typography', 'Typography'],
            ['spacing', 'Spacing'],
            ['appearance', 'Appearance'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`wis-editor-tab-${id}`}
            onClick={() => setCategory(id)}
            className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
              category === id ? getStudioTokens(isDark).pillActive : btn
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Category Controls */}
      <div className="max-h-[245px] space-y-1.5 overflow-y-auto pr-1">
        {category === 'color' && (
          <>
            {COLOR_ROWS.filter(
              (row) => !row.svgOnly || isSvg || Boolean(snapshot.styles[row.property]?.isModified),
            ).map((row) => {
              const state = snapshot.styles[row.property];
              const display = getDisplayValue(state);
              const key = draftKey(row.property);
              const err = errors[key];
              const parsed = parseCssColor(state?.inlineValue || state?.computedValue || display);
              const pickerHex = toSevenCharHex(
                state?.inlineValue || state?.computedValue || '#000000',
              );

              return (
                <div key={row.property} className={`space-y-1 rounded border p-1.5 ${rowCard}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-medium">
                      {row.label}
                      {state?.isModified && (
                        <span className="ml-1 text-[9px] text-violet-400">(edited)</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`wis-copy-style-${row.property}`}
                        title="Copy HEX value"
                        onClick={() => void handleCopyColor(row.property, parsed?.hex ?? display)}
                        className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[9px] ${btn}`}
                      >
                        {copiedProp === row.property ? (
                          <Check className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                        )}
                        {copiedProp === row.property ? 'Copied' : 'Copy'}
                      </button>
                      {state?.isModified && (
                        <button
                          type="button"
                          data-testid={`wis-reset-style-${row.property}`}
                          title={`Reset ${row.property}`}
                          onClick={() => handleResetProp(row.property)}
                          className={`rounded border p-0.5 ${btn}`}
                        >
                          <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      aria-label={`${row.label} picker`}
                      data-testid={`wis-picker-${row.property}`}
                      value={pickerHex}
                      onChange={(e) => {
                        setDrafts((prev) => ({ ...prev, [key]: e.target.value }));
                        commitValue(row.property, e.target.value, true);
                      }}
                      className="h-6 w-7 shrink-0 cursor-pointer rounded border border-zinc-700 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      aria-label={`${row.label} value`}
                      data-testid={`wis-style-input-${row.property}`}
                      value={display}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDrafts((prev) => ({ ...prev, [key]: val }));
                        commitValue(row.property, val, true);
                      }}
                      className={`min-w-0 flex-1 rounded border px-1.5 py-0.5 font-mono text-[10px] outline-none ${inputSurface}`}
                    />
                  </div>

                  {parsed && (
                    <div className={`flex flex-wrap gap-2 font-mono text-[9px] ${muted}`}>
                      <span>{parsed.rgb}</span>
                      <span>{parsed.hsl}</span>
                    </div>
                  )}
                  {err && (
                    <p
                      data-testid={`wis-error-${row.property}`}
                      className="text-[9.5px] text-amber-400"
                    >
                      {err}
                    </p>
                  )}
                </div>
              );
            })}

            {/* Background Gradient Editor */}
            {(() => {
              const state = snapshot.styles['background-image'];
              const key = draftKey('background-image');
              const display = getDisplayValue(state);
              const err = errors[key];
              return (
                <div className={`space-y-1 rounded border p-1.5 ${rowCard}`}>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-medium">Background Gradient</span>
                    {state?.isModified && (
                      <button
                        type="button"
                        data-testid="wis-reset-style-background-image"
                        onClick={() => handleResetProp('background-image')}
                        className={`rounded border p-0.5 ${btn}`}
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label="Background gradient"
                    data-testid="wis-style-input-background-image"
                    value={display}
                    placeholder="none or linear-gradient(...)"
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((prev) => ({ ...prev, [key]: val }));
                      commitValue('background-image', val, true);
                    }}
                    className={`w-full rounded border px-1.5 py-0.5 font-mono text-[10px] outline-none ${inputSurface}`}
                  />
                  <div className="flex flex-wrap gap-1">
                    {GRADIENT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => commitValue('background-image', preset.value)}
                        className={`rounded border px-1.5 py-0.5 text-[9px] ${btn}`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  {err && (
                    <p
                      data-testid="wis-error-background-image"
                      className="text-[9.5px] text-amber-400"
                    >
                      {err}
                    </p>
                  )}
                </div>
              );
            })()}
          </>
        )}

        {category !== 'color' &&
          CATEGORY_FIELDS[category].map((field) => {
            const state = snapshot.styles[field.property];
            const key = draftKey(field.property);
            const display = getDisplayValue(state);
            const err = errors[key];
            const computedOpacity = Math.max(
              0,
              Math.min(1, Number.parseFloat(display || state?.computedValue || '1') || 0),
            );

            return (
              <div key={field.property} className={`space-y-1 rounded border p-1.5 ${rowCard}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-medium">{field.label}</span>
                    <span className={`ml-1.5 font-mono text-[9px] ${muted}`}>
                      ({state?.computedValue || 'default'})
                    </span>
                  </div>
                  {state?.isModified && (
                    <button
                      type="button"
                      data-testid={`wis-reset-style-${field.property}`}
                      title={`Reset ${field.property}`}
                      onClick={() => handleResetProp(field.property)}
                      className={`rounded border p-0.5 ${btn}`}
                    >
                      <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {field.kind === 'select' && field.options ? (
                  <select
                    aria-label={field.label}
                    data-testid={`wis-style-input-${field.property}`}
                    value={field.options.includes(display) ? display : ''}
                    onChange={(e) => {
                      if (e.target.value) commitValue(field.property, e.target.value);
                    }}
                    className={`w-full rounded border px-1.5 py-1 text-[10px] outline-none ${inputSurface}`}
                  >
                    {!field.options.includes(display) && (
                      <option value="">{display || 'Computed'}</option>
                    )}
                    {field.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.kind === 'slider' ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      aria-label={`${field.label} slider`}
                      data-testid={`wis-slider-${field.property}`}
                      value={String(computedOpacity)}
                      onChange={(e) => {
                        setDrafts((prev) => ({ ...prev, [key]: e.target.value }));
                        commitValue(field.property, e.target.value, true);
                      }}
                      className="flex-1 accent-violet-500"
                    />
                    <input
                      type="text"
                      aria-label={field.label}
                      data-testid={`wis-style-input-${field.property}`}
                      value={display}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDrafts((prev) => ({ ...prev, [key]: val }));
                        commitValue(field.property, val, true);
                      }}
                      className={`w-14 rounded border px-1.5 py-0.5 font-mono text-[10px] outline-none ${inputSurface}`}
                    />
                  </div>
                ) : (
                  <input
                    type="text"
                    aria-label={field.label}
                    data-testid={`wis-style-input-${field.property}`}
                    value={display}
                    placeholder={field.placeholder}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDrafts((prev) => ({ ...prev, [key]: val }));
                      commitValue(field.property, val, true);
                    }}
                    className={`w-full rounded border px-1.5 py-0.5 font-mono text-[10px] outline-none ${inputSurface}`}
                  />
                )}

                {field.presets && (
                  <div className="flex flex-wrap gap-1">
                    {field.presets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => commitValue(field.property, preset.value)}
                        className={`rounded border px-1.5 py-0.5 text-[9px] ${btn}`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}

                {err && (
                  <p
                    data-testid={`wis-error-${field.property}`}
                    className="text-[9.5px] text-amber-400"
                  >
                    {err}
                  </p>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
}
