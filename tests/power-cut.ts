/**
 * Plays a power cut, for the tests of everything the app keeps. Windows notes the name and the size of a file at once, but
 * writes what is in it some seconds later, unless the program sends it to the drive (fsync). So after a cut a file that was
 * written a moment ago is there, as large as it should be, and full of zeros. tests/e2e/mishaps.mjs plays the same in the app.
 */
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { resolve, sep } from 'node:path'

export interface PowerCut {
  /** The power goes now: every file that was written since the start, and not sent to the drive, holds zeros. Answers with their names. */
  cut(): string[]
  /** Files that would be lost now. */
  atRisk(): string[]
  stop(): void
}

export function watchWrites(): PowerCut {
  const real = { ...fs }
  const own = { ...fs.promises }
  /** Files that were written, and whether the drive has them. */
  const files = new Map<string, boolean>()
  const byNumber = new Map<number, string>()
  const wrote = (path: unknown): void => { files.set(resolve(String(path)), false) }
  const flushed = (path: string): void => { files.set(path, true) }
  const renamed = (from: unknown, to: unknown): void => {
    const [old, next] = [resolve(String(from)), resolve(String(to))]
    const known = files.get(old)
    files.delete(old)
    files.delete(next)
    if (known !== undefined) files.set(next, known)
    // A folder takes along what is in it.
    for (const [path, state] of [...files]) if (path.startsWith(old + sep)) { files.delete(path); files.set(next + path.slice(old.length), state) }
  }
  const writes = (flags: unknown): boolean => /[wa]/.test(String(flags ?? 'r'))

  Object.assign(fs, {
    openSync: (path: string, flags: string, ...rest: []) => { const file = real.openSync(path, flags, ...rest); byNumber.set(file, resolve(path)); if (writes(flags)) wrote(path); return file },
    closeSync: (file: number) => { byNumber.delete(file); real.closeSync(file) },
    fsyncSync: (file: number) => { real.fsyncSync(file); const path = byNumber.get(file); if (path) flushed(path) },
    writeFileSync: (path: string | number, ...rest: [string]) => { real.writeFileSync(path, ...rest); wrote(typeof path === 'number' ? byNumber.get(path) : path) },
    renameSync: (from: string, to: string) => { real.renameSync(from, to); renamed(from, to) },
    copyFileSync: (from: string, to: string, ...rest: []) => { real.copyFileSync(from, to, ...rest); wrote(to) }
  })
  Object.assign(fs.promises, {
    writeFile: async (path: string, ...rest: [string]) => { await own.writeFile(path, ...rest); if (typeof path === 'string') wrote(path) },
    rename: async (from: string, to: string) => { await own.rename(from, to); renamed(from, to) },
    copyFile: async (from: string, to: string, ...rest: []) => { await own.copyFile(from, to, ...rest); wrote(to) },
    open: async (path: string, flags: string, ...rest: []) => {
      const handle = await own.open(path, flags, ...rest)
      if (writes(flags)) wrote(path)
      const sync = handle.sync.bind(handle)
      handle.sync = async () => { await sync(); flushed(resolve(path)) }
      return handle
    }
  })
  syncBuiltinESMExports()

  const atRisk = (): string[] => [...files].flatMap(([path, safe]) => (!safe && real.existsSync(path) && real.statSync(path).isFile() ? [path] : []))
  return {
    atRisk,
    cut() {
      const lost = atRisk()
      for (const path of lost) real.writeFileSync(path, Buffer.alloc(real.statSync(path).size))
      files.clear()
      return lost
    },
    stop() {
      for (const name of ['openSync', 'closeSync', 'fsyncSync', 'writeFileSync', 'renameSync', 'copyFileSync'] as const) Object.assign(fs, { [name]: real[name] })
      for (const name of ['writeFile', 'rename', 'copyFile', 'open'] as const) Object.assign(fs.promises, { [name]: own[name] })
      syncBuiltinESMExports()
    }
  }
}
