/** Goes before the app: remembers the colour of a corner in every picture its window draws, from the very first one. */
const { app } = require('electron')

globalThis.corners = []
app.on('browser-window-created', (_event, win) => {
  // Its options are read once it is there.
  setImmediate(() => { if (!win.isDestroyed()) globalThis.corners.push(`window ${win.getBackgroundColor().toLowerCase()}`) })
  const look = (image) => {
    const { width, height } = image.getSize()
    if (!width || !height) return
    const at = (Math.floor(height * 0.5) * width + width - 40) * 4, data = image.toBitmap()
    const colour = `#${[2, 1, 0].map((part) => data[at + part].toString(16).padStart(2, '0')).join('')}`
    if (globalThis.corners.at(-1) !== colour) globalThis.corners.push(colour)
  }
  // A page that begins has a new place to draw in.
  win.webContents.on('did-navigate', () => win.webContents.beginFrameSubscription(false, look))
})
