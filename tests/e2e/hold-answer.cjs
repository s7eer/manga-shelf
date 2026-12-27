/**
 * For a test that holds one answer or one event back: MANGA_SHELF_HOLD_HANDLE names a channel of ipcMain.handle,
 * MANGA_SHELF_HOLD_SEND one that the main process sends by itself; its answer comes MANGA_SHELF_HOLD_MS later.
 */
const { app, ipcMain } = require('electron')
const HOLD = Number(process.env.MANGA_SHELF_HOLD_MS) || 0
const HANDLE = process.env.MANGA_SHELF_HOLD_HANDLE ?? ''
const SEND = process.env.MANGA_SHELF_HOLD_SEND ?? ''
if (HOLD > 0 && HANDLE) {
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) => handle(channel, async (...args) => {
    const answer = await listener(...args)
    if (channel === HANDLE) await new Promise((done) => setTimeout(done, HOLD))
    return answer
  })
}
if (HOLD > 0 && SEND) {
  let patched = false
  app.on('web-contents-created', (_, contents) => {
    if (patched) return
    patched = true
    const proto = Object.getPrototypeOf(contents), real = proto.send
    proto.send = function (channel, ...args) {
      const target = this
      if (channel !== SEND) return real.call(target, channel, ...args)
      setTimeout(() => { if (!target.isDestroyed()) real.call(target, channel, ...args) }, HOLD)
    }
  })
}
