// Renders build/icon.svg to build/icon.png (512x512) with Electron itself, so no
// native image libraries are needed. electron-builder turns icon.png into the .ico.
// Run: npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const svg = readFileSync(join(__dirname, '../build/icon.svg'), 'utf8')
  const size = 512
  const win = new BrowserWindow({ width: size, height: size, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } })
  const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}"></body></html>`
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
  await new Promise((resolve) => setTimeout(resolve, 400))
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
  writeFileSync(join(__dirname, '../build/icon.png'), image.resize({ width: size, height: size }).toPNG())
  console.log('wrote build/icon.png', image.getSize())
  app.quit()
})
