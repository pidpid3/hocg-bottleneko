/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bn: {
          rail: '#111317',
          bg: '#181b20',
          surface: '#1f2329',
          surface2: '#262b34',
          border: '#2e3440',
          mint: '#3ecf8e',
          mintDark: '#2da871',
          text: '#e6edf3',
          muted: '#9aa4b2',
        },
      },
    },
  },
  plugins: [],
};
