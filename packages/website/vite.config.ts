import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: resolve(__dirname),
  base: '/',
  plugins: [react()],
  server: {
    port: 5178,
    proxy: {
      '/app': 'http://127.0.0.1:3410',
      '/api': 'http://127.0.0.1:3410',
      '/auth': 'http://127.0.0.1:3410',
      '/legal': 'http://127.0.0.1:3410',
      '/ws': {
        target: 'ws://127.0.0.1:3410',
        ws: true
      }
    }
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'vendor-react'
          }
          if (id.includes('node_modules/lunar-typescript')) {
            return 'vendor-lunar'
          }
          return undefined
        }
      }
    }
  }
})
