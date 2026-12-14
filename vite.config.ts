import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: 'chrome130', chunkSizeWarningLimit: 1100 },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
