import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// Recurrence, "today" and holiday logic is calendar-based: pin the zone so results are identical on every machine/CI.
process.env.TZ = 'Asia/Shanghai'

export default defineConfig({
  resolve: {
    alias: [
      // Test against shared sources, not a possibly stale dist build.
      { find: /^@chopchop\/shared$/, replacement: fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)) }
    ]
  },
  test: {
    env: { TZ: 'Asia/Shanghai' },
    hookTimeout: 60_000
  }
})
