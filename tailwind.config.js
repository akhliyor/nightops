/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#0B0F14',
        surface: '#141B24',
        surface2: '#1B2532',
        line: '#223041',
        ink: '#F2F6FA',
        muted: '#8FA2B7',
        emerald: '#22C55E',
        cyan: '#22D3EE',
        amber: '#FFB020',
        danger: '#FF5A5F',
        violet: '#A78BFA',
      },
      fontFamily: {
        sans: ['Inter Variable', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Display', 'Segoe UI', 'Roboto', 'Noto Sans KR', 'Noto Sans', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 40px rgba(34,197,94,0.18)',
        card: '0 20px 45px -20px rgba(0,0,0,0.75)',
      },
      keyframes: {
        pulseDot: {
          '0%,100%': { transform: 'scale(1)', opacity: '0.9' },
          '50%': { transform: 'scale(1.6)', opacity: '0.35' },
        },
        riseIn: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        pulseDot: 'pulseDot 1.6s ease-in-out infinite',
        riseIn: 'riseIn 0.28s ease-out both',
        shimmer: 'shimmer 2.4s linear infinite',
      },
    },
  },
  plugins: [],
};
