import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { codeInspectorPlugin } from 'code-inspector-plugin'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    // Dev only: hold Alt + Shift (Option + Shift on Mac) and click any element
    // in the browser to open its source line in your editor.
    codeInspectorPlugin({ bundler: 'vite' }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 1000 },
  server: {
    port: 5173,
    open: true,
    // Forward /api calls to the Hono server during development.
    // The API only listens on 127.0.0.1 (not reachable from other computers).
    proxy: { '/api': 'http://127.0.0.1:3001' },
  },
})
