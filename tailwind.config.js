// Built at build time (it used to be the Tailwind CDN script, which the CSP blocks and which
// could read every key pasted into the app). Same settings as the old inline tailwind.config.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      // Design rules: docs/DESIGN.md. Inter everywhere ("display" is kept as a name, it is Inter now),
      // one mono font for identifiers, one accent (blue-600), neutral shadows only.
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Menlo', 'monospace']
      },
      colors: {
        // Theme-aware tokens from src/index.css (they follow light/dark): bg-surface, border-line, text-muted...
        surface: 'var(--surface)',
        line: 'var(--border)',
        muted: 'var(--text-muted)',
        accent: 'var(--accent)',
        // Legacy names, all mapped to the one accent or to slate.
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#2563eb',
          600: '#2563eb',
          700: '#1d4ed8',
          violet: '#2563eb',
          dark: '#0f172a'
        },
        zx: {
          bg: '#F8FAFC',
          card: '#FFFFFF',
          primary: '#2563eb',
          secondary: '#475569',
        }
      },
      boxShadow: {
        'soft': '0 1px 2px rgba(15, 23, 42, 0.04)',
        'card': '0 1px 2px rgba(15, 23, 42, 0.04)',
        'glow': '0 1px 2px rgba(15, 23, 42, 0.06)'
      },
      animation: {
        'blob': 'blob 7s infinite',
        'fade-in': 'fadeIn 1s ease-out forwards',
      },
      keyframes: {
        blob: {
          '0%': { transform: 'translate(0px, 0px) scale(1)' },
          '33%': { transform: 'translate(30px, -50px) scale(1.1)' },
          '66%': { transform: 'translate(-20px, 20px) scale(0.9)' },
          '100%': { transform: 'translate(0px, 0px) scale(1)' },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        }
      }
    }
  }
}
