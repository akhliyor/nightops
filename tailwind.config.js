/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  /** Day / Night is one attribute on <html> (see src/lib/theme.ts), so `dark:` follows data-theme. */
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      opacity: { 62: '0.62', 72: '0.72' },
      colors: {
        canvas: 'rgb(var(--c-canvas) / <alpha-value>)',
        card: 'rgb(var(--c-card) / <alpha-value>)',
        inset: 'rgb(var(--c-inset) / <alpha-value>)',
        hairline: 'rgb(var(--c-hairline) / <alpha-value>)',
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        ink2: 'rgb(var(--c-ink2) / <alpha-value>)',
        ink3: 'rgb(var(--c-ink3) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
        accentSoft: 'rgb(var(--c-accent-soft) / <alpha-value>)',
        accentEdge: 'rgb(var(--c-accent-edge) / <alpha-value>)',
        route: 'rgb(var(--c-route) / <alpha-value>)',
        routeSoft: 'rgb(var(--c-route-soft) / <alpha-value>)',
        good: 'rgb(var(--c-good) / <alpha-value>)',
        goodSoft: 'rgb(var(--c-good-soft) / <alpha-value>)',
        bad: 'rgb(var(--c-bad) / <alpha-value>)',
        badSoft: 'rgb(var(--c-bad-soft) / <alpha-value>)',
        warn: 'rgb(var(--c-warn) / <alpha-value>)',
        active: 'rgb(var(--c-active) / <alpha-value>)',
        track: 'rgb(var(--c-track) / <alpha-value>)',
        dot: 'rgb(var(--c-dot) / <alpha-value>)',
      },
      fontFamily: {
        sans: [
          'Inter Variable',
          'Inter',
          'Noto Sans KR',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
      },
      borderRadius: {
        card: 'var(--radius-card, 22px)',
        inset: 'var(--radius-inset, 13px)',
        btn: 'var(--radius-btn, 16px)',
        chip: 'var(--radius-chip, 12px)',
        field: 'var(--radius-field, 14px)',
        dock: 'var(--radius-dock, 26px)',
        'dock-inner': 'var(--radius-dock-inner, 19px)',
      },
      boxShadow: {
        hero: 'var(--shadow-hero)',
        pill: 'var(--shadow-pill)',
        lift: 'var(--shadow-lift)',
      },
      keyframes: {
        riseIn: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseRing: {
          '0%': { transform: 'scale(0.8)', opacity: '0.9' },
          '100%': { transform: 'scale(1.7)', opacity: '0' },
        },
      },
      animation: {
        riseIn: 'riseIn 0.28s ease-out both',
      },
    },
  },
  plugins: [],
};
