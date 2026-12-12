import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // Relative paths + HashRouter: the build works on GitHub Pages and Cloudflare Pages alike
  base: './',
  build: { target: 'es2022' }, // top-level await in main.tsx
  plugins: [react(), tailwindcss()],
})
