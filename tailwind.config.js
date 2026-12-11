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
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Space Grotesk', 'sans-serif'],
        mono: ['JetBrains Mono', 'Menlo', 'monospace']
      },
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#0070F3',
          600: '#2563eb',
          700: '#1d4ed8',
          violet: '#6366F1',
          dark: '#0B0F19'
        },
        zx: {
          bg: '#F8FAFC',
          card: '#FFFFFF',
          primary: '#0284C7',
          secondary: '#4F46E5',
        }
      },
      boxShadow: {
        'soft': '0 12px 34px -10px rgba(0, 80, 240, 0.08), 0 4px 12px -2px rgba(0, 0, 0, 0.03)',
        'card': '0 20px 40px -15px rgba(15, 23, 42, 0.05), 0 1px 3px 0 rgba(0, 0, 0, 0.02)',
        'glow': '0 8px 24px -4px rgba(37, 99, 235, 0.45)'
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
