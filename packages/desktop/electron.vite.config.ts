import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { cspPlugin } from './csp'

const proxyTarget = process.env.CHOPCHOP_PROXY_TARGET || 'https://chop.cone387.top'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@chopchop/shared'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@chopchop/shared'] })]
  },
  renderer: {
    server: {
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true, secure: true },
        '/auth': { target: proxyTarget, changeOrigin: true, secure: true },
        '/ws': { target: proxyTarget, changeOrigin: true, secure: true, ws: true }
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), cspPlugin()]
  }
})
