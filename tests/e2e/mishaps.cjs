/**
 * Loaded before the app by mishaps.mjs. It writes down every file the app writes, and which of them it sends to the drive
 * (fsync), so that a power cut can be played afterwards. MANGA_SHELF_TEST_HOLD=0.05 plays a virus scanner as well: it looks
 * at one fresh file in twenty for a tenth of a second, and nobody may rename that file meanwhile. Else the app is as it is.
 */
const fs = require('node:fs')
const { resolve } = require('node:path')

const LOG = process.env.MANGA_SHELF_TEST_WRITES
if (LOG && process.type === 'browser') {
  const real = { ...fs }
  const log = real.openSync(LOG, 'a')
  const note = (kind, ...paths) => { try { real.writeSync(log, `${JSON.stringify([Date.now(), kind, ...paths.map((path) => resolve(String(path)))])}\n`) } catch { /* only a note */ } }
  const writes = (flags) => /[wa+]/.test(String(flags ?? 'r'))

  const byNumber = new Map()
  fs.openSync = (path, flags, ...rest) => { const file = real.openSync(path, flags, ...rest); byNumber.set(file, path); if (writes(flags)) note('write', path); return file }
  fs.closeSync = (file) => { byNumber.delete(file); return real.closeSync(file) }
  fs.fsyncSync = (file) => { real.fsyncSync(file); if (byNumber.has(file)) note('flush', byNumber.get(file)) }
  fs.writeFileSync = (path, ...rest) => { real.writeFileSync(path, ...rest); note('write', typeof path === 'number' ? byNumber.get(path) : path) }
  fs.renameSync = (from, to) => { real.renameSync(from, to); note('rename', from, to) }
  fs.copyFileSync = (from, to, ...rest) => { real.copyFileSync(from, to, ...rest); note('write', to) }

  const share = Number(process.env.MANGA_SHELF_TEST_HOLD ?? 0)
  /** Files the scanner looks at, and until when. */
  const held = new Map()
  const wrote = (path) => { note('write', path); if (Math.random() < share) held.set(resolve(path), Date.now() + 100) }
  const own = { ...fs.promises }
  Object.assign(fs.promises, {
    writeFile: async (path, ...rest) => { const answer = await own.writeFile(path, ...rest); if (typeof path === 'string') wrote(path); return answer },
    copyFile: async (from, to, ...rest) => { await own.copyFile(from, to, ...rest); wrote(to) },
    rename: async (from, to) => {
      if (held.get(resolve(from)) > Date.now()) { note('refused', from); throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}'`), { code: 'EPERM', syscall: 'rename' }) }
      await own.rename(from, to)
      note('rename', from, to)
    },
    open: async (path, flags, ...rest) => {
      const file = await own.open(path, flags, ...rest)
      if (!writes(flags)) return file
      note('write', path)
      for (const name of ['sync', 'datasync']) { const flush = file[name].bind(file); file[name] = async () => { await flush(); note('flush', path) } }
      const { close } = file
      file.close = async () => { await close.call(file); if (Math.random() < share) held.set(resolve(path), Date.now() + 100) }
      return file
    }
  })
}
