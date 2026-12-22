const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

const root = path.resolve(__dirname, '..')
const brandDir = path.join(root, 'assets', 'brand')
const desktopResDir = path.join(root, 'packages', 'desktop', 'resources')
const desktopAppxResDir = path.join(desktopResDir, 'appx')
const mobileAssetsDir = path.join(root, 'mobile', 'assets')
fs.mkdirSync(desktopResDir, { recursive: true })
fs.mkdirSync(desktopAppxResDir, { recursive: true })
fs.mkdirSync(mobileAssetsDir, { recursive: true })

function buildIco(pngEntries) {
  // Standard ICO header with embedded PNG images (supported since Windows Vista)
  const count = pngEntries.length
  const headerSize = 6 + count * 16
  const totalSize = headerSize + pngEntries.reduce((sum, e) => sum + e.buf.length, 0)
  const out = Buffer.alloc(totalSize)
  out.writeUInt16LE(0, 0) // reserved
  out.writeUInt16LE(1, 2) // type: icon
  out.writeUInt16LE(count, 4)

  let offset = headerSize
  for (let i = 0; i < count; i++) {
    const { size, buf } = pngEntries[i]
    const entryOffset = 6 + i * 16
    out.writeUInt8(size >= 256 ? 0 : size, entryOffset + 0)
    out.writeUInt8(size >= 256 ? 0 : size, entryOffset + 1)
    out.writeUInt8(0, entryOffset + 2) // palette
    out.writeUInt8(0, entryOffset + 3) // reserved
    out.writeUInt16LE(1, entryOffset + 4) // color planes
    out.writeUInt16LE(32, entryOffset + 6) // bpp
    out.writeUInt32LE(buf.length, entryOffset + 8)
    out.writeUInt32LE(offset, entryOffset + 12)
    buf.copy(out, offset)
    offset += buf.length
  }
  return out
}

app.setPath('userData', path.join(os.tmpdir(), 'chopchop-icon-gen'))

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 128,
    height: 128,
    show: false,
    webPreferences: { offscreen: true }
  })

  await win.loadURL('data:text/html;charset=utf-8,<html><body style="margin:0;background:transparent"></body></html>')

  async function renderSvgToPng(svgText, width, height = width) {
    const dataUrl = await win.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = ${width};
          canvas.height = ${height};
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, ${width}, ${height});
          ctx.drawImage(img, 0, 0, ${width}, ${height});
          resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = (e) => reject(new Error('Image load failed'));
        img.src = 'data:image/svg+xml;base64,' + ${JSON.stringify(Buffer.from(svgText, 'utf8').toString('base64'))};
      })
    `)
    return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
  }

  const mainSvg = fs.readFileSync(path.join(brandDir, 'chopchop-icon.svg'), 'utf8')
  const alertSvg = fs.readFileSync(path.join(brandDir, 'chopchop-tray-alert.svg'), 'utf8')

  // Full-bleed opaque 1024x1024 icon for iOS (no rounded corners / transparent margin -> zero white border)
  const mobileIconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 64 64" fill="none">
    <defs>
      <linearGradient id="cc-red" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#EA1C24"/>
        <stop offset="100%" stop-color="#C20C0C"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="64" height="64" fill="url(#cc-red)"/>
    <path d="M20.5 45L31 19" stroke="#FFFFFF" stroke-width="6.8" stroke-linecap="round"/>
    <path d="M33 45L43.5 19" stroke="#FFFFFF" stroke-width="6.8" stroke-linecap="round"/>
  </svg>`

  // Transparent foreground mark sized inside Android adaptive icon 66% safe zone
  const mobileAdaptiveSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 64 64" fill="none">
    <path d="M23.5 42L31.2 22" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round"/>
    <path d="M32.8 42L40.5 22" stroke="#FFFFFF" stroke-width="5.2" stroke-linecap="round"/>
  </svg>`

  // Clean white emblem for full-red native splash screen (no boxy icon container)
  const mobileSplashSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 64 64" fill="none">
    <path d="M21 44L31 20" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round"/>
    <path d="M33 44L43 20" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round"/>
  </svg>`

  // Wide 310x150 tile for Microsoft Store AppX
  const appxWideTileSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="310" height="150" viewBox="0 0 310 150" fill="none">
    <defs>
      <linearGradient id="cc-wide-red" x1="0" y1="0" x2="310" y2="150" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#EA1C24"/>
        <stop offset="100%" stop-color="#C20C0C"/>
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="310" height="150" fill="url(#cc-wide-red)"/>
    <g transform="translate(97.4, 17.4) scale(1.8)">
      <path d="M20.5 45L31 19" stroke="#FFFFFF" stroke-width="6.8" stroke-linecap="round"/>
      <path d="M33 45L43.5 19" stroke="#FFFFFF" stroke-width="6.8" stroke-linecap="round"/>
    </g>
  </svg>`

  const png1024 = await renderSvgToPng(mainSvg, 1024)
  const png256 = await renderSvgToPng(mainSvg, 256)
  const png48 = await renderSvgToPng(mainSvg, 48)
  const png32 = await renderSvgToPng(mainSvg, 32)
  const png16 = await renderSvgToPng(mainSvg, 16)
  const alertPng32 = await renderSvgToPng(alertSvg, 32)
  const mobileIconPng = await renderSvgToPng(mobileIconSvg, 1024)
  const mobileAdaptivePng = await renderSvgToPng(mobileAdaptiveSvg, 1024)
  const mobileSplashPng = await renderSvgToPng(mobileSplashSvg, 1024)

  const appxStoreLogo = await renderSvgToPng(mobileIconSvg, 50)
  const appxSquare44 = await renderSvgToPng(mainSvg, 44)
  const appxSmallTile = await renderSvgToPng(mobileIconSvg, 71)
  const appxSquare150 = await renderSvgToPng(mobileIconSvg, 150)
  const appxLargeTile = await renderSvgToPng(mobileIconSvg, 310)
  const appxWide310x150 = await renderSvgToPng(appxWideTileSvg, 310, 150)

  fs.writeFileSync(path.join(brandDir, 'chopchop-icon-1024.png'), png1024)
  fs.writeFileSync(path.join(brandDir, 'chopchop-icon-256.png'), png256)
  fs.writeFileSync(path.join(desktopResDir, 'icon.png'), png1024)
  fs.writeFileSync(path.join(desktopResDir, 'tray-normal.png'), png32)
  fs.writeFileSync(path.join(desktopResDir, 'tray-alert.png'), alertPng32)
  fs.writeFileSync(path.join(desktopAppxResDir, 'StoreLogo.png'), appxStoreLogo)
  fs.writeFileSync(path.join(desktopAppxResDir, 'Square44x44Logo.png'), appxSquare44)
  fs.writeFileSync(path.join(desktopAppxResDir, 'SmallTile.png'), appxSmallTile)
  fs.writeFileSync(path.join(desktopAppxResDir, 'Square150x150Logo.png'), appxSquare150)
  fs.writeFileSync(path.join(desktopAppxResDir, 'LargeTile.png'), appxLargeTile)
  fs.writeFileSync(path.join(desktopAppxResDir, 'Wide310x150Logo.png'), appxWide310x150)
  fs.writeFileSync(path.join(mobileAssetsDir, 'icon.png'), mobileIconPng)
  fs.writeFileSync(path.join(mobileAssetsDir, 'adaptive-icon.png'), mobileAdaptivePng)
  fs.writeFileSync(path.join(mobileAssetsDir, 'splash-icon.png'), mobileSplashPng)
  fs.writeFileSync(
    path.join(desktopResDir, 'icon.ico'),
    buildIco([
      { size: 16, buf: png16 },
      { size: 32, buf: png32 },
      { size: 48, buf: png48 },
      { size: 256, buf: png256 }
    ])
  )

  console.log('Generated ChopChop brand PNG & ICO assets successfully.')
  app.quit()
})
