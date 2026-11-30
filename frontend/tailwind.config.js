/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      keyframes: {
        'fade-up': { '0%': { opacity: '0', transform: 'translateY(14px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        'slide-in': { '0%': { opacity: '0', transform: 'translateX(-16px)' }, '100%': { opacity: '1', transform: 'translateX(0)' } },
        'pulse-ring': { '0%': { transform: 'scale(1)', opacity: '.7' }, '100%': { transform: 'scale(2.6)', opacity: '0' } },
        'float': { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        'shimmer': { '0%': { backgroundPosition: '-400px 0' }, '100%': { backgroundPosition: '400px 0' } },
        'glow': { '0%,100%': { boxShadow: '0 0 0 0 rgba(255,255,255,.35)' }, '50%': { boxShadow: '0 0 0 10px rgba(255,255,255,0)' } },
        'gradient-shift': { '0%,100%': { backgroundPosition: '0% 50%' }, '50%': { backgroundPosition: '100% 50%' } },
      },
      animation: {
        'fade-up': 'fade-up .55s cubic-bezier(.22,1,.36,1) backwards',
        'fade-in': 'fade-in .35s ease-out backwards',
        'slide-in': 'slide-in .45s cubic-bezier(.22,1,.36,1) backwards',
        'pulse-ring': 'pulse-ring 1.8s ease-out infinite',
        'float': 'float 6s ease-in-out infinite',
        'shimmer': 'shimmer 1.4s linear infinite',
        'glow': 'glow 2.2s ease-in-out infinite',
        'gradient-shift': 'gradient-shift 12s ease infinite',
      },
    },
  },
  plugins: [],
};
