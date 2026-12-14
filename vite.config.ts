import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function versionDate() {
  try {
    return execSync('git log -1 --format=%cI').toString().trim()
  } catch {
    return '' // not a git checkout
  }
}

export default defineConfig({
  // Relative paths + HashRouter: the build works on GitHub Pages and Cloudflare Pages alike
  base: './',
  build: { target: 'es2022' }, // top-level await in main.tsx
  define: { __VERSION_DATE__: JSON.stringify(versionDate()) },
  plugins: [react(), tailwindcss()],
})
