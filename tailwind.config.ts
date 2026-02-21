import type { Config } from 'tailwindcss'

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}', './app/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        primary: '#0F172A',
        secondary: '#059669',
      },
      borderRadius: {
        custom: '6px',
      },
    },
  },
  
  plugins: [],
}
export default config
