/** @type {import('tailwindcss').Config} */
const { fontFamily } = require('tailwindcss/defaultTheme')

module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Set from ACCENT_COLOR in app/layout.tsx. Written as channels so
        // opacity modifiers like `bg-accent/25` keep working.
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
      },
      fontFamily: {
        mont: ['var(--font-mont)', ...fontFamily.sans],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', ...fontFamily.mono],
      },
    },
  },
  plugins: [],
}
