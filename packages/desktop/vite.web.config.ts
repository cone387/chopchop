import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cspPlugin } from './csp'

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: '/app/',
  plugins: [react(), cspPlugin()],
  resolve: {
    alias: {
      '@renderer': resolve(__dirname, 'src/renderer/src')
    }
  },
  build: {
    outDir: resolve(__dirname, 'dist-web'),
    emptyOutDir: true
  }
})
