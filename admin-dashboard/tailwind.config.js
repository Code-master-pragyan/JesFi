/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          yellow: '#FFD21C',
          dark: '#151515',
          red: '#E53935',
          green: '#16834A',
          surface: '#F5F6F8'
        }
      }
    },
  },
  plugins: [],
}

