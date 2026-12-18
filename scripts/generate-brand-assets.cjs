const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const brandDir = path.join(root, 'assets', 'brand')
const desktopResDir = path.join(root, 'packages', 'desktop', 'resources')
fs.mkdirSync(desktopResDir, { recursive: true })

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

app.setPath('userData', path.join(root, '.tmp-icon-gen'))

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 128,
    height: 128,
    show: false,
    webPreferences: { offscreen: true }
  })

  await win.loadURL('data:text/html;charset=utf-8,<html><body style="margin:0;background:transparent"></body></html>')

  async function renderSvgToPng(svgText, size) {
    const dataUrl = await win.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = ${size};
          canvas.height = ${size};
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, ${size}, ${size});
          ctx.drawImage(img, 0, 0, ${size}, ${size});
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

  const png1024 = await renderSvgToPng(mainSvg, 1024)
  const png256 = await renderSvgToPng(mainSvg, 256)
  const png48 = await renderSvgToPng(mainSvg, 48)
  const png32 = await renderSvgToPng(mainSvg, 32)
  const png16 = await renderSvgToPng(mainSvg, 16)
  const alertPng32 = await renderSvgToPng(alertSvg, 32)

  fs.writeFileSync(path.join(brandDir, 'chopchop-icon-1024.png'), png1024)
  fs.writeFileSync(path.join(brandDir, 'chopchop-icon-256.png'), png256)
  fs.writeFileSync(path.join(desktopResDir, 'icon.png'), png256)
  fs.writeFileSync(path.join(desktopResDir, 'tray-normal.png'), png32)
  fs.writeFileSync(path.join(desktopResDir, 'tray-alert.png'), alertPng32)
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
