import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: 'var(--brand-accent, #0284c7)',
          dark: 'var(--brand-accent-dark, #0369a1)',
        },
      },
    },
  },
  plugins: [],
};

export default config;
