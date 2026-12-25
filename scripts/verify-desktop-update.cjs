#!/usr/bin/env node
/**
 * Validates electron-builder generic update metadata (latest.yml / latest-mac.yml)
 * against the built artifacts before atomic upload to the official download feed.
 *
 * Usage: node scripts/verify-desktop-update.cjs <win|mac> [distDir]
 */
const { createHash } = require('node:crypto')
const { existsSync, readFileSync, statSync } = require('node:fs')
const { join, resolve } = require('node:path')

const [platform, customDistDir] = process.argv.slice(2)
if (!['win', 'mac'].includes(platform)) {
  console.error('Usage: node scripts/verify-desktop-update.cjs <win|mac> [distDir]')
  process.exit(1)
}

const repoRoot = resolve(__dirname, '..')
const desktopPkg = JSON.parse(readFileSync(join(repoRoot, 'packages/desktop/package.json'), 'utf8'))
const expectedVersion = String(desktopPkg.version || '').trim()
if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
  console.error(`Invalid desktop package.json version (expected strict semver X.Y.Z): ${expectedVersion}`)
  process.exit(1)
}

const distDir = customDistDir ? resolve(customDistDir) : join(repoRoot, 'packages/desktop/dist')
const manifestName = platform === 'mac' ? 'latest-mac.yml' : 'latest.yml'
const manifestPath = join(distDir, manifestName)
if (!existsSync(manifestPath)) {
  console.error(`Missing update manifest: ${manifestPath}`)
  process.exit(1)
}

const raw = readFileSync(manifestPath, 'utf8')
const versionMatch = /^version:\s*['"]?([^\s'"]+)['"]?\s*$/m.exec(raw)
if (!versionMatch || versionMatch[1] !== expectedVersion) {
  console.error(`Manifest version mismatch: expected ${expectedVersion}, got ${versionMatch?.[1] ?? 'none'}`)
  process.exit(1)
}

/** Parses simple electron-builder files list: [{ url, sha512, size }] */
const files = []
let current = null
for (const line of raw.split(/\r?\n/)) {
  const urlMatch = /^\s*-\s*url:\s*['"]?(.+?)['"]?\s*$/.exec(line)
  if (urlMatch) {
    current = { url: urlMatch[1], sha512: '', size: 0 }
    files.push(current)
    continue
  }
  if (!current) continue
  const shaMatch = /^\s+sha512:\s*['"]?([^\s'"]+)['"]?\s*$/.exec(line)
  if (shaMatch) {
    current.sha512 = shaMatch[1]
    continue
  }
  const sizeMatch = /^\s+size:\s*(\d+)\s*$/.exec(line)
  if (sizeMatch) {
    current.size = Number(sizeMatch[1])
    continue
  }
  if (/^\S/.test(line)) {
    current = null
  }
}

if (files.length === 0) {
  console.error(`No files listed in ${manifestPath}`)
  process.exit(1)
}

for (const entry of files) {
  if (/\s/.test(entry.url) || entry.url.includes('/') || entry.url.includes('\\')) {
    console.error(`Artifact filename must not contain spaces or path separators: "${entry.url}"`)
    process.exit(1)
  }
  const filePath = join(distDir, entry.url)
  if (!existsSync(filePath)) {
    console.error(`Artifact referenced by ${manifestName} does not exist: ${filePath}`)
    process.exit(1)
  }
  const stat = statSync(filePath)
  if (stat.size !== entry.size) {
    console.error(`Size mismatch for ${entry.url}: manifest=${entry.size}, actual=${stat.size}`)
    process.exit(1)
  }
  const digest = createHash('sha512').update(readFileSync(filePath)).digest('base64')
  if (digest !== entry.sha512) {
    console.error(`SHA-512 mismatch for ${entry.url}: manifest=${entry.sha512}, actual=${digest}`)
    process.exit(1)
  }
  const blockmapPath = `${filePath}.blockmap`
  if (!existsSync(blockmapPath)) {
    console.error(`Missing differential update blockmap: ${blockmapPath}`)
    process.exit(1)
  }
  console.log(`[ok] ${entry.url} (${stat.size} bytes, sha512 & blockmap verified)`)
}

console.log(`[ok] ${manifestName} v${expectedVersion} verified cleanly.`)
