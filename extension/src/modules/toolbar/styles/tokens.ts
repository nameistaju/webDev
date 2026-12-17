export interface StudioThemeTokens {
  readonly isDark: boolean;
  readonly shellSurface: string;
  readonly workspaceHeader: string;
  readonly cardSurface: string;
  readonly subtleSurface: string;
  readonly divider: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly textAccent: string;
  readonly textWarning: string;
  readonly textSuccess: string;
  readonly textDanger: string;
  readonly hoverAccentText: string;
  readonly focusRing: string;
  readonly iconBtn: string;
  readonly btn: string;
  readonly btnPrimary: string;
  readonly btnDanger: string;
  readonly pillActive: string;
  readonly input: string;
  readonly badgeAccent: string;
  readonly bannerSuccess: string;
  readonly bannerWarning: string;
  readonly bannerError: string;
  readonly checkerboardClass: string;
}

export function getStudioTokens(isDark: boolean): StudioThemeTokens {
  if (isDark) {
    return {
      isDark: true,
      shellSurface:
        'bg-[#0c0d12]/96 text-zinc-100 border-zinc-800/95 shadow-[0_18px_48px_rgba(0,0,0,0.68)]',
      workspaceHeader: 'border-zinc-800/90 bg-[#11131b]',
      cardSurface: 'border-zinc-800/90 bg-[#14161f]/90',
      subtleSurface: 'border-zinc-800/80 bg-[#181a24]/85',
      divider: 'border-zinc-800/90',
      textPrimary: 'text-zinc-100',
      textSecondary: 'text-zinc-300',
      textMuted: 'text-zinc-400',
      textAccent: 'text-violet-300',
      textWarning: 'text-amber-300',
      textSuccess: 'text-emerald-300',
      textDanger: 'text-rose-300',
      hoverAccentText: 'hover:text-violet-300',
      focusRing:
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400',
      iconBtn:
        'text-zinc-400 hover:bg-zinc-800/90 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400 disabled:pointer-events-none disabled:opacity-45',
      btn: 'border-zinc-700/90 bg-zinc-800/85 text-zinc-200 hover:border-zinc-600 hover:bg-zinc-700/80 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-400 disabled:pointer-events-none disabled:opacity-45',
      btnPrimary:
        'border border-violet-500/80 bg-violet-600 text-white hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-300 disabled:pointer-events-none disabled:opacity-45',
      btnDanger:
        'border border-red-500/45 bg-red-500/15 text-red-300 hover:bg-red-500/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-400 disabled:pointer-events-none disabled:opacity-45',
      pillActive: 'border-violet-500/80 bg-violet-500/20 text-violet-200',
      input:
        'border-zinc-700/90 bg-[#0f1118] text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500/80 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-violet-400',
      badgeAccent: 'border border-violet-500/35 bg-violet-500/15 text-violet-300',
      bannerSuccess: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      bannerWarning: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      bannerError: 'border-red-500/40 bg-red-500/15 text-red-300',
      checkerboardClass: 'wis-checkerboard-dark',
    };
  }

  return {
    isDark: false,
    shellSurface:
      'bg-white/97 text-zinc-900 border-zinc-200 shadow-[0_14px_38px_rgba(15,23,42,0.16)]',
    workspaceHeader: 'border-zinc-200 bg-zinc-50/95',
    cardSurface: 'border-zinc-200 bg-white',
    subtleSurface: 'border-zinc-200/90 bg-zinc-100/85',
    divider: 'border-zinc-200',
    textPrimary: 'text-zinc-900',
    textSecondary: 'text-zinc-700',
    textMuted: 'text-zinc-500',
    textAccent: 'text-violet-700',
    textWarning: 'text-amber-700',
    textSuccess: 'text-emerald-700',
    textDanger: 'text-rose-700',
    hoverAccentText: 'hover:text-violet-700',
    focusRing:
      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-600',
    iconBtn:
      'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-600 disabled:pointer-events-none disabled:opacity-45',
    btn: 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-100 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-600 disabled:pointer-events-none disabled:opacity-45',
    btnPrimary:
      'border border-violet-600 bg-violet-600 text-white hover:bg-violet-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-violet-600 disabled:pointer-events-none disabled:opacity-45',
    btnDanger:
      'border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600 disabled:pointer-events-none disabled:opacity-45',
    pillActive: 'border-violet-600 bg-violet-100 text-violet-800',
    input:
      'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-violet-500 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-violet-600',
    badgeAccent: 'border border-violet-300 bg-violet-100 text-violet-800',
    bannerSuccess: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    bannerWarning: 'border-amber-300 bg-amber-50 text-amber-800',
    bannerError: 'border-red-300 bg-red-50 text-red-800',
    checkerboardClass: 'wis-checkerboard-light',
  };
}
