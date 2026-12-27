/**
 * Keeps the windows of a test out of the way of whoever works at this PC: they open far beside the screen, take no focus
 * and do not stand in the task bar. The app notices nothing: to it the window is where it put it, and in front.
 * Loaded by harness.mjs before the app. MANGA_SHELF_TEST_VISIBLE=1 shows the windows again.
 */
const { unlinkSync } = require('node:fs')
const { basename, join } = require('node:path')
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, Notification, screen, shell } = require('electron')

/**
 * A slow main process and disk for the tests: MANGA_SHELF_TEST_LAG=80 makes every answer of the main process to the
 * window come 80 ms later, and "80-400" by a chance between the two. The chance comes from MANGA_SHELF_TEST_SEED, which
 * is printed, so that a failure can be played again. Events the main process sends by itself come late in the same way,
 * but never two of one name in another order.
 */
const LAG = process.env.MANGA_SHELF_TEST_LAG ?? ''
const [LAG_FROM = 0, LAG_TO = 0] = LAG.split('-').filter(Boolean).map(Number)
const LAG_HIGH = LAG_TO || LAG_FROM
let pause = () => 0
if (LAG && Number.isFinite(LAG_FROM) && LAG_FROM >= 0) {
  const seed = Number(process.env.MANGA_SHELF_TEST_SEED) || Math.floor(Math.random() * 2 ** 31) || 1
  let state = seed >>> 0
  // mulberry32
  const chance = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  pause = () => Math.round(LAG_FROM + (Math.max(LAG_HIGH, LAG_FROM) - LAG_FROM) * chance())
  console.log(`[lag] ${LAG_FROM === LAG_HIGH ? LAG_FROM : `${LAG_FROM}-${LAG_HIGH}`} ms, seed ${seed}`)
  const handle = ipcMain.handle.bind(ipcMain)
  ipcMain.handle = (channel, listener) => handle(channel, async (...args) => {
    try {
      const answer = await listener(...args)
      await new Promise((done) => setTimeout(done, pause()))
      return answer
    } catch (error) {
      await new Promise((done) => setTimeout(done, pause()))
      throw error
    }
  })
}

/** So far to the left no screen stands. */
const AWAY = 30000
// A window nobody can see is otherwise treated as covered, and its page is slowed down.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

const own = {}
const change = (name, make) => { own[name] = BrowserWindow.prototype[name]; BrowserWindow.prototype[name] = make(own[name]) }
/** What is known of a window: its size before it was made large, whether it is minimised, and whether it is in front. */
const states = new WeakMap()
const stateOf = (win) => { if (!states.has(win)) states.set(win, { large: null, full: null, small: false, front: false }); return states.get(win) }
const back = (bounds) => (bounds.x < -AWAY / 2 ? { ...bounds, x: bounds.x + AWAY } : bounds)
/** A window opens no larger than the screen. MANGA_SHELF_TEST_SCREEN=1024x768 does so for a screen of that size, on a PC with a larger one. */
const [WIDE = 0, HIGH = 0] = (process.env.MANGA_SHELF_TEST_SCREEN ?? '').split('x').filter(Boolean).map(Number)
const fitted = (bounds) => (WIDE ? { ...bounds, width: Math.min(bounds.width, WIDE), height: Math.min(bounds.height, HIGH) } : bounds)
const away = (bounds) => (typeof bounds.x === 'number' && bounds.x > -AWAY / 2 ? { ...bounds, x: bounds.x - AWAY } : bounds)

for (const name of ['getBounds', 'getContentBounds']) change(name, (real) => function () { return back(real.call(this)) })
change('getNormalBounds', (real) => function () { const { large, full } = stateOf(this); return back(full ?? large ?? real.call(this)) })
change('getPosition', (real) => function () { const [x, y] = real.call(this); return [x < -AWAY / 2 ? x + AWAY : x, y] })
for (const name of ['setBounds', 'setContentBounds']) change(name, (real) => function (bounds, ...rest) { return real.call(this, away(bounds), ...rest) })
change('setPosition', (real) => function (x, y, ...rest) { return real.call(this, x > -AWAY / 2 ? x - AWAY : x, y, ...rest) })
change('center', () => function () {
  const { workArea } = screen.getPrimaryDisplay(), { width, height } = this.getBounds()
  this.setPosition(Math.round(workArea.x + (workArea.width - width) / 2), Math.round(workArea.y + (workArea.height - height) / 2))
})

function toFront(win) {
  const state = stateOf(win)
  if (!state.front) { state.front = true; win.emit('focus') }
}
change('show', () => function () { own.setBounds.call(this, away(own.getBounds.call(this))); this.showInactive(); toFront(this) })
change('focus', () => function () { toFront(this) })
change('isFocused', () => function () { return this.isVisible() && !this.isMinimized() && stateOf(this).front })
/** Windows would let the window shrink towards the task bar, on the screen somebody looks at. Here it only goes away: its page is hidden in both cases. */
change('minimize', () => function () {
  const state = stateOf(this)
  if (state.small) return
  state.small = true
  this.hide()
  this.emit('minimize')
  if (state.front) { state.front = false; this.emit('blur') }
})
change('isMinimized', () => function () { return stateOf(this).small })
change('isVisible', (real) => function () { return stateOf(this).small || real.call(this) })
change('restore', () => function () {
  const state = stateOf(this)
  if (state.small) { state.small = false; this.showInactive(); this.emit('restore') }
  toFront(this)
})

/** Large and full screen are only sizes here: Windows would bring the window onto a screen for them. */
const grow = (win, key, area, name) => {
  const state = stateOf(win)
  if (state[key]) return
  state[key] = own.getBounds.call(win)
  own.setBounds.call(win, away(area))
  win.emit(name)
}
const shrink = (win, key, name) => {
  const state = stateOf(win), before = state[key]
  if (!before) return
  state[key] = null
  own.setBounds.call(win, away(before))
  win.emit(name)
}
change('maximize', () => function () { grow(this, 'large', fitted(screen.getPrimaryDisplay().workArea), 'maximize') })
change('unmaximize', () => function () { shrink(this, 'large', 'unmaximize') })
change('isMaximized', () => function () { return !!stateOf(this).large })
change('setFullScreen', () => function (on) {
  if (on) grow(this, 'full', fitted(screen.getPrimaryDisplay().bounds), 'enter-full-screen'); else shrink(this, 'full', 'leave-full-screen')
})
change('isFullScreen', () => function () { return !!stateOf(this).full })
BrowserWindow.getFocusedWindow = () => BrowserWindow.getAllWindows().find((win) => !win.isDestroyed() && win.isFocused()) ?? null

app.on('browser-window-created', (_, win) => { win.setSkipTaskbar(true); own.setBounds.call(win, away(fitted(own.getBounds.call(win)))) })
/**
 * A question or an error of the app itself is a window of Windows: it opens on the nearest screen, wherever the window of the
 * app stands. Nobody is here to answer it, so it stays open for the app and is only written down. A suite that wants to
 * answer one puts its own in this place.
 */
const written = (options) => { const { title, message, detail } = options.find((one) => one && typeof one === 'object' && 'message' in one) ?? { title: options[0], message: options[1] }; console.error(`[dialog] ${[title, message, detail].filter(Boolean).join(' | ')}`) }
for (const name of ['showMessageBox', 'showCertificateTrustDialog']) dialog[name] = (...options) => { written(options); return new Promise(() => {}) }
dialog.showErrorBox = (...options) => written(options)
dialog.showMessageBoxSync = (...options) => { written(options); const { cancelId = 0 } = options.at(-1) ?? {}; return cancelId }
for (const name of ['showOpenDialog', 'showSaveDialog']) dialog[name] = async (...options) => { written([{ title: name, message: options.at(-1)?.title ?? 'choose' }]); return { canceled: true, filePaths: [], filePath: '' } }
for (const name of ['showOpenDialogSync', 'showSaveDialogSync']) dialog[name] = () => undefined
// A notice of a test is no news for the person at the PC.
Notification.prototype.show = function () { this.emit('show', { preventDefault() {} }) }
/**
 * For notices Electron puts a shortcut to itself into the Start menu, with the id the app gave it. With the id of the app that is
 * installed Windows would show that one as "Electron" from then on, in the task bar and the Start menu. So a test has an id of its own,
 * and takes its shortcut away when it ends.
 */
const setId = app.setAppUserModelId.bind(app)
app.setAppUserModelId = (id) => setId(`${id}.test`)
app.on('quit', () => {
  const link = join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs', `${basename(process.execPath, '.exe')}.lnk`)
  try { if (shell.readShortcutLink(link).target.toLowerCase() === process.execPath.toLowerCase()) unlinkSync(link) } catch { /* There is none. */ }
})
// A new app translates into a language the person reads. Here it is always the same one, whatever computer the tests run on.
app.getPreferredSystemLanguages = () => (process.env.MANGA_SHELF_TEST_LANGUAGES ?? 'ar-SA').split(',')
// A page in the browser, a folder in Explorer or a menu of Windows would stand in front of that person just the same.
const outside = (name, answer) => { shell[name] = async (target) => { console.error(`[outside] ${name} | ${target}`); return answer } }
outside('openExternal')
outside('openPath', '')
shell.showItemInFolder = (path) => console.error(`[outside] showItemInFolder | ${path}`)
shell.beep = () => {}
Menu.prototype.popup = function () { console.error(`[outside] menu | ${this.items.map(({ label, role }) => label || role).join(' | ')}`) }
// What that person has copied stays theirs: the app gets a clipboard of its own, to be looked at as `__clipboard`.
const ownClipboard = globalThis.__clipboard = { text: '' }
clipboard.writeText = async (text) => { ownClipboard.text = text }
clipboard.readText = async () => ownClipboard.text
clipboard.write = async () => { ownClipboard.text = '' }
let sendsLagged = false
app.on('web-contents-created', (_, contents) => {
  // Whether something can be pasted goes by that clipboard as well, and not by what the person has copied.
  contents.prependListener('context-menu', (_event, { isEditable, editFlags }) => { editFlags.canPaste = isEditable && ownClipboard.text !== '' })
  contents.paste = () => { void contents.insertText(ownClipboard.text) }
  for (const name of ['copy', 'cut']) contents[name] = () => {}
  if (LAG && !sendsLagged) {
    sendsLagged = true
    const proto = Object.getPrototypeOf(contents)
    const real = proto.send
    const sentAt = new Map()
    proto.send = function (channel, ...args) {
      const target = this
      const key = `${target.id}:${channel}`
      const at = Date.now() + pause()
      // Strictly after the one before it of the same name, so two arrive in the order they were sent.
      const when = Math.max(at, (sentAt.get(key) ?? 0) + 1)
      sentAt.set(key, when)
      setTimeout(() => { if (!target.isDestroyed()) real.call(target, channel, ...args) }, Math.max(0, when - Date.now()))
    }
  }
})
