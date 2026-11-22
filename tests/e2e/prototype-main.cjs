// Opens the prototype in Electron at the app's window size, for side-by-side screenshots.
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 1320, height: 920, backgroundColor: '#131110', autoHideMenuBar: true })
  win.loadFile(path.join(__dirname, '../../prototype/manga-shelf.html'))
})
