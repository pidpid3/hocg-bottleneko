/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bn: {
          rail: '#0e1116',
          bg: '#12161d',
          surface: '#191e27',
          surface2: '#222834',
          border: '#2c3444',
          mint: '#3ecf8e',
          mintDark: '#2da871',
          text: '#edf2f7',
          muted: '#94a3b8',
        },
        prism: {
          cyan: '#38bdf8',
          mint: '#3ecf8e',
          violet: '#a78bfa',
          pink: '#f472b6',
        },
      },
      boxShadow: {
        prism: '0 0 28px -8px rgba(56, 189, 248, 0.35), 0 0 18px -6px rgba(62, 207, 142, 0.25)',
      },
    },
  },
  plugins: [],
};
