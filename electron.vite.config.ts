import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: { build: { externalizeDeps: false, rollupOptions: { external: ['node-pty'] } } },
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.js' } } } },
  renderer: {
    plugins: [react()],
    build: { target: 'chrome130', chunkSizeWarningLimit: 4000 },
    worker: { format: 'es' }
  }
})
