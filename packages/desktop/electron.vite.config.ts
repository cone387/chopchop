import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { cspPlugin } from './csp'

const proxyTarget = process.env.CHOPCHOP_PROXY_TARGET || 'https://gochopchop.com'
const storeBuildFlag = process.env.CHOPCHOP_DISTRIBUTION === 'store' ? '1' : '0'

export default defineConfig({
  main: {
    define: {
      __CHOPCHOP_STORE_BUILD__: JSON.stringify(storeBuildFlag)
    },
    plugins: [externalizeDepsPlugin({ exclude: ['@chopchop/shared'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@chopchop/shared'] })]
  },
  renderer: {
    define: {
      __CHOPCHOP_DEV_PROXY_TARGET__: JSON.stringify(proxyTarget.replace(/\/+$/, ''))
    },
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
