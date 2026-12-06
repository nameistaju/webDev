import type { ColorFormat, CssUnit, StudioSettings, ThemeMode } from '@wis/shared-types';
import { DEFAULT_SETTINGS } from '@wis/shared-utils';
import { RotateCcw } from 'lucide-react';
import { useState } from 'react';

interface SettingsViewProps {
  readonly settings: StudioSettings;
  readonly isDark: boolean;
  readonly onUpdateSettings: (patch: Partial<StudioSettings>) => Promise<void>;
  readonly onResetSettings: () => Promise<void>;
  readonly onResetPosition: () => Promise<void>;
  readonly onClose: () => void;
}

export function SettingsView({
  settings,
  isDark,
  onUpdateSettings,
  onResetSettings,
  onResetPosition,
  onClose,
}: SettingsViewProps) {
  const [portDraft, setPortDraft] = useState(String(settings.companionPort));

  const cardBg = isDark ? 'bg-zinc-900/90 border-zinc-800' : 'bg-zinc-100 border-zinc-200';
  const labelText = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const pillBase = isDark
    ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
    : 'border-zinc-300 text-zinc-700 hover:bg-zinc-200';
  const pillActive = isDark
    ? 'bg-violet-500/20 border-violet-400/70 text-violet-300'
    : 'bg-violet-50 border-violet-600 text-violet-700';

  const commitPort = async () => {
    const parsed = Number.parseInt(portDraft, 10);
    if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
      await onUpdateSettings({ companionPort: parsed });
    } else {
      setPortDraft(String(settings.companionPort));
    }
  };

  return (
    <div
      data-testid="wis-settings-panel"
      className={`mt-2 rounded-lg border p-2.5 text-[11px] ${cardBg}`}
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold tracking-tight">Studio Settings</span>
        <button
          type="button"
          onClick={onClose}
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${pillBase} border`}
        >
          Done
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className={`mb-1 text-[10px] font-medium ${labelText}`}>Theme</div>
          <div className="flex gap-1">
            {(['dark', 'light'] satisfies readonly ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                data-testid={`wis-setting-theme-${mode}`}
                onClick={() => void onUpdateSettings({ theme: mode })}
                className={`flex-1 rounded border px-2 py-1 capitalize transition ${
                  settings.theme === mode ? pillActive : pillBase
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className={`mb-1 text-[10px] font-medium ${labelText}`}>CSS Unit</div>
          <div className="flex gap-1">
            {(['px', 'rem'] satisfies readonly CssUnit[]).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => void onUpdateSettings({ cssUnit: unit })}
                className={`flex-1 rounded border px-2 py-1 font-mono transition ${
                  settings.cssUnit === unit ? pillActive : pillBase
                }`}
              >
                {unit}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className={`mb-1 text-[10px] font-medium ${labelText}`}>Color Format</div>
          <div className="grid grid-cols-4 gap-1">
            {(['hex', 'rgb', 'hsl', 'oklch'] satisfies readonly ColorFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => void onUpdateSettings({ colorFormat: fmt })}
                className={`rounded border px-1 py-1 font-mono text-[10px] uppercase transition ${
                  settings.colorFormat === fmt ? pillActive : pillBase
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className={`mb-1 text-[10px] font-medium ${labelText}`}>
            Companion Port (Phase 4)
          </div>
          <input
            type="number"
            min={1024}
            max={65535}
            value={portDraft}
            onChange={(e) => setPortDraft(e.target.value)}
            onBlur={() => void commitPort()}
            aria-label="Local companion port"
            className={`w-full rounded border px-2 py-1 font-mono text-[11px] outline-none ${
              isDark
                ? 'border-zinc-700 bg-zinc-950 text-zinc-100 focus:border-violet-400'
                : 'border-zinc-300 bg-white text-zinc-900 focus:border-violet-600'
            }`}
          />
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-zinc-700/40 pt-2">
        <label className="flex cursor-pointer items-center gap-1.5 select-none">
          <input
            type="checkbox"
            data-testid="wis-setting-default-expanded"
            checked={settings.defaultExpandedMore}
            onChange={(e) => void onUpdateSettings({ defaultExpandedMore: e.target.checked })}
            className="accent-violet-500"
          />
          <span className={labelText}>Expand extra tools by default</span>
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void onResetPosition()}
            className={`rounded border px-2 py-0.5 text-[10px] ${pillBase}`}
          >
            Reset Pos
          </button>
          <button
            type="button"
            onClick={() => {
              setPortDraft(String(DEFAULT_SETTINGS.companionPort));
              void onResetSettings();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] ${pillBase}`}
          >
            <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
            Defaults
          </button>
        </div>
      </div>
    </div>
  );
}
