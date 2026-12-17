import type { TechStackCategory } from '@wis/shared-types';

interface TechStackIconProps {
  readonly id: string;
  readonly name: string;
  readonly category: TechStackCategory;
  readonly size?: 'sm' | 'lg';
  readonly isDark: boolean;
}

interface BadgeStyle {
  readonly bg: string;
  readonly ring: string;
  readonly svg: React.ReactNode;
}

function getTechGlyph(id: string, name: string, category: TechStackCategory): BadgeStyle {
  const lower = `${id} ${name}`.toLowerCase();

  if (lower.includes('tailwind')) {
    return {
      bg: 'bg-[#0b1e2d]',
      ring: 'ring-sky-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 6c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35C13.39 10.84 14.53 12 17 12c2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.31-.74-1.91-1.35C15.61 7.16 14.47 6 12 6zm-5 6c-2.67 0-4.33 1.33-5 4 1-1.33 2.17-1.83 3.5-1.5.76.19 1.31.74 1.91 1.35C8.39 16.84 9.53 18 12 18c2.67 0 4.33-1.33 5-4-1 1.33-2.17 1.83-3.5 1.5-.76-.19-1.31-.74-1.91-1.35C10.61 13.16 9.47 12 7 12z"
            fill="#38bdf8"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('solidjs') || lower.includes('fw-solid')) {
    return {
      bg: 'bg-[#0f1c30]',
      ring: 'ring-blue-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M18.5 5.5L9 4L4.5 9.5L14 11L18.5 5.5Z" fill="#76b3e1" />
          <path d="M19.5 10.5L10 9L5.5 14.5L15 16L19.5 10.5Z" fill="#4f88c6" />
          <path d="M18.5 15.5L9 14L4.5 19.5L14 21L18.5 15.5Z" fill="#2c4f7c" />
        </svg>
      ),
    };
  }

  if (lower.includes('cloudflare')) {
    return {
      bg: 'bg-[#2a170b]',
      ring: 'ring-orange-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M17.6 15.8H6.8a3.3 3.3 0 0 1-.4-6.58A4.8 4.8 0 0 1 15.7 8.4a3.4 3.4 0 0 1 1.9 7.4Z"
            fill="#f38020"
          />
          <path
            d="M16.2 15.8h2.6a2.2 2.2 0 0 0 .3-4.38"
            stroke="#faad3f"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('next.js') || lower.includes('nextjs')) {
    return {
      bg: 'bg-[#111114]',
      ring: 'ring-white/20',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="#ffffff" strokeWidth="1.4" />
          <path
            d="M8.5 15.5V8.5l8 9.2"
            stroke="#ffffff"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M15.5 8.5v4.5" stroke="#ffffff" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      ),
    };
  }

  if (lower.includes('react')) {
    return {
      bg: 'bg-[#0b212a]',
      ring: 'ring-cyan-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="2" fill="#61dafb" />
          <ellipse cx="12" cy="12" rx="9" ry="3.6" stroke="#61dafb" strokeWidth="1.3" />
          <ellipse
            cx="12"
            cy="12"
            rx="9"
            ry="3.6"
            transform="rotate(60 12 12)"
            stroke="#61dafb"
            strokeWidth="1.3"
          />
          <ellipse
            cx="12"
            cy="12"
            rx="9"
            ry="3.6"
            transform="rotate(120 12 12)"
            stroke="#61dafb"
            strokeWidth="1.3"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('vue')) {
    return {
      bg: 'bg-[#0b241a]',
      ring: 'ring-emerald-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M3 5h4.2L12 13.4 16.8 5H21L12 20.2 3 5z" fill="#42b883" />
          <path d="M7.2 5H10l2 3.5L14 5h2.8L12 13.4 7.2 5z" fill="#35495e" />
        </svg>
      ),
    };
  }

  if (lower.includes('nuxt')) {
    return {
      bg: 'bg-[#0a2319]',
      ring: 'ring-emerald-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M3 18L9.8 6.5 16.5 18H3z"
            stroke="#00dc82"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path d="M11.5 18l4.5-7.6L20.5 18h-9z" fill="#00dc82" fillOpacity="0.8" />
        </svg>
      ),
    };
  }

  if (lower.includes('angular')) {
    return {
      bg: 'bg-[#2a0f15]',
      ring: 'ring-rose-500/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 3l8 3-1.3 10.5L12 21l-6.7-4.5L4 6l8-3z"
            fill="#dd0031"
            fillOpacity="0.25"
            stroke="#ff3b5c"
            strokeWidth="1.5"
          />
          <path
            d="M12 7l3.6 8.5h-1.6l-.8-2H10.8l-.8 2H8.4L12 7zm0 3.2l-.9 2.1h1.8L12 10.2z"
            fill="#ff3b5c"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('svelte')) {
    return {
      bg: 'bg-[#2b130b]',
      ring: 'ring-orange-500/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M16.5 6.3c-1.5-2.1-4.4-2.6-6.5-1.2L7 7.1c-1.7 1.1-2.4 3.2-1.7 5 .3.8.9 1.5 1.6 1.9-.3.9-.3 1.9.1 2.8.9 2.1 3.3 3.1 5.5 2.2l4.4-2.9c1.7-1.1 2.4-3.2 1.7-5-.3-.8-.9-1.5-1.6-1.9.3-.9.2-2-.5-2.9Z"
            stroke="#ff3e00"
            strokeWidth="1.7"
            fill="#ff3e00"
            fillOpacity="0.2"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('astro')) {
    return {
      bg: 'bg-[#1d112b]',
      ring: 'ring-fuchsia-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M12 4l5.5 13.5-3.2-1.5-2.3-6.2-2.3 6.2-3.2 1.5L12 4z" fill="#e879f9" />
          <path d="M10 17.5c.8 1.4 3.2 1.4 4 0-.7 2.5-3.3 2.5-4 0z" fill="#fb923c" />
        </svg>
      ),
    };
  }

  if (lower.includes('css-vars') || lower.includes('custom properties')) {
    return {
      bg: 'bg-[#191730]',
      ring: 'ring-indigo-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M8.5 6.5C7 6.5 6.5 7.4 6.5 8.5v1.7c0 .9-.5 1.5-1.5 1.8 1 .3 1.5.9 1.5 1.8v1.7c0 1.1.5 2 2 2"
            stroke="#818cf8"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M15.5 6.5c1.5 0 2 .9 2 2v1.7c0 .9.5 1.5 1.5 1.8-1 .3-1.5.9-1.5 1.8v1.7c0 1.1-.5 2-2 2"
            stroke="#818cf8"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <circle cx="10.5" cy="12" r="1.1" fill="#c7d2fe" />
          <circle cx="13.5" cy="12" r="1.1" fill="#c7d2fe" />
        </svg>
      ),
    };
  }

  if (lower.includes('bootstrap')) {
    return {
      bg: 'bg-[#1e1233]',
      ring: 'ring-purple-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <rect
            x="4"
            y="4"
            width="16"
            height="16"
            rx="4"
            fill="#7952b3"
            fillOpacity="0.3"
            stroke="#a78bfa"
            strokeWidth="1.5"
          />
          <text
            x="12"
            y="16"
            textAnchor="middle"
            fill="#ddd6fe"
            fontSize="12"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            B
          </text>
        </svg>
      ),
    };
  }

  if (lower.includes('gsap')) {
    return {
      bg: 'bg-[#0e2612]',
      ring: 'ring-lime-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M13.5 4L6.5 13h5l-1 7 7-9h-5l1-7z" fill="#88ce02" />
        </svg>
      ),
    };
  }

  if (lower.includes('framer')) {
    return {
      bg: 'bg-[#22112b]',
      ring: 'ring-fuchsia-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M6 4h12v5.3h-6L6 4z" fill="#e879f9" />
          <path d="M6 9.3h6l6 5.4H6V9.3z" fill="#a855f7" />
          <path d="M6 14.7h6V20l-6-5.3z" fill="#7c3aed" />
        </svg>
      ),
    };
  }

  if (lower.includes('vercel')) {
    return {
      bg: 'bg-[#111113]',
      ring: 'ring-white/20',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path d="M12 5.5L20 19H4L12 5.5Z" fill="#ffffff" />
        </svg>
      ),
    };
  }

  if (lower.includes('google analytics') || lower.includes('analytics-ga')) {
    return {
      bg: 'bg-[#2b1f0b]',
      ring: 'ring-amber-400/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <rect x="15.5" y="5" width="3.5" height="14" rx="1.75" fill="#f59e0b" />
          <rect x="10.25" y="10" width="3.5" height="9" rx="1.75" fill="#fbbf24" />
          <circle cx="6.75" cy="17.25" r="1.75" fill="#fcd34d" />
        </svg>
      ),
    };
  }

  if (lower.includes('canvas') || lower.includes('three') || category === '3d-graphics') {
    return {
      bg: 'bg-[#26160c]',
      ring: 'ring-amber-500/30',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 3.5l7.5 4.3v8.4L12 20.5l-7.5-4.3V7.8L12 3.5z"
            stroke="#fb923c"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M12 12l7.5-4.2M12 12v8.5M12 12L4.5 7.8" stroke="#fdba74" strokeWidth="1.4" />
        </svg>
      ),
    };
  }

  if (
    lower.includes('wordpress') ||
    lower.includes('shopify') ||
    lower.includes('webflow') ||
    category === 'cms'
  ) {
    return {
      bg: 'bg-[#102033]',
      ring: 'ring-blue-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#60a5fa" strokeWidth="1.6" />
          <path
            d="M7.5 9l2.4 7 2.1-5.5 2.1 5.5 2.4-7"
            stroke="#93c5fd"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ),
    };
  }

  if (lower.includes('lucide') || lower.includes('font awesome') || category === 'icons') {
    return {
      bg: 'bg-[#261326]',
      ring: 'ring-pink-400/25',
      svg: (
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M12 4l2.1 5.9L20 12l-5.9 2.1L12 20l-2.1-5.9L4 12l5.9-2.1L12 4z"
            stroke="#f472b6"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      ),
    };
  }

  return {
    bg: 'bg-zinc-800/90',
    ring: 'ring-white/15',
    svg: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
        <path
          d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"
          stroke="#a78bfa"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  };
}

export function TechStackIcon({ id, name, category, size = 'sm', isDark }: TechStackIconProps) {
  const glyph = getTechGlyph(id, name, category);
  const dims = size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-8 w-8 rounded-lg';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ring-1 ${dims} ${glyph.bg} ${
        isDark ? glyph.ring : 'ring-black/10'
      }`}
    >
      {glyph.svg}
    </span>
  );
}
