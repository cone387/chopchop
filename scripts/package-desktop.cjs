#!/usr/bin/env node
/**
 * Cross-platform helper for building ChopChop desktop packages in direct or store mode.
 * Usage: node scripts/package-desktop.cjs <win|mac> <direct|store>
 */
const { execFileSync } = require('node:child_process')
const { resolve } = require('node:path')

const [platform, mode] = process.argv.slice(2)
if (!['win', 'mac'].includes(platform) || !['direct', 'store'].includes(mode)) {
  console.error('Usage: node scripts/package-desktop.cjs <win|mac> <direct|store>')
  process.exit(1)
}

const desktopDir = resolve(__dirname, '../packages/desktop')
const env = {
  ...process.env,
  CHOPCHOP_DISTRIBUTION: mode,
  ...(mode === 'store'
    ? {
        MS_STORE_IDENTITY_NAME: process.env.MS_STORE_IDENTITY_NAME || '414B0932.ChopChopTodo',
        MS_STORE_PUBLISHER: process.env.MS_STORE_PUBLISHER || 'CN=41D54E7E-EE24-437E-9C63-4449A52FC082',
        MS_STORE_PUBLISHER_DISPLAY_NAME: process.env.MS_STORE_PUBLISHER_DISPLAY_NAME || 'ChopChop'
      }
    : {})
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const run = (cmd, args) => {
  execFileSync(cmd, args, {
    cwd: desktopDir,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  })
}

run(npx, ['electron-vite', 'build'])

const builderArgs = [`--${platform}`]
if (mode === 'store') {
  builderArgs.push('--config', 'electron-builder.store.yml')
}
// When running store builds without signing secrets locally, allow --publish never
builderArgs.push('--publish', 'never')

run(npx, ['electron-builder', ...builderArgs])
