import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ARCHIVE_FILE, BOOK_FILE } from '../src/shared/scan-rules'
import { TRANSLATION_ENDING } from '../src/shared/translation-ending'

/**
 * Plays build/installer.nsh on a registry that is only a map. A test must never write into the real one. It knows the
 * commands that file uses, and does what NSIS 3.04 does with them.
 */
type Registry = Map<string, Map<string, string>>

const script = readFileSync(join(import.meta.dirname, '../build/installer.nsh'), 'utf8')
const lines = script.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith(';'))
const words = (line: string): string[] => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(([, double, single, bare]) => double ?? single ?? bare)

const defines = new Map(lines.flatMap((line) => { const [first, name, value] = words(line); return first === '!define' ? [[name, value]] : [] }))
const macros = new Map<string, { params: string[]; body: string[] }>()
for (let at = 0; at < lines.length; at++) {
  const [first, name, ...params] = words(lines[at])
  if (first !== '!macro') continue
  const end = lines.indexOf('!macroend', at)
  macros.set(name, { params, body: lines.slice(at + 1, end) })
}

/** The commands of a macro, with everything put in. */
function expand(name: string, given: string[] = []): string[] {
  const { params, body } = macros.get(name)!
  const values = new Map([...defines, ...params.map((param, index) => [param, given[index]] as const)])
  return body.flatMap((line) => {
    const whole = line.replace(/\$\{(\w+)\}/g, (all, word: string) => values.get(word) ?? all)
    const [first, macro, ...rest] = words(whole)
    return first === '!insertmacro' ? expand(macro, rest) : [whole]
  })
}

function play(name: string, registry: Registry, appExe = 'C:\\Program Files\\Manga Shelf\\Manga Shelf.exe'): Registry {
  const now: Registry = new Map([...registry].map(([key, values]) => [key, new Map(values)]))
  const under = (key: string): string[] => [...now.keys()].filter((other) => other.startsWith(`${key}\\`))
  const touch = (key: string): Map<string, string> => {
    // Windows makes the keys on the way as well.
    const parts = key.split('\\')
    for (let count = 3; count <= parts.length; count++) { const part = parts.slice(0, count).join('\\'); if (!now.has(part)) now.set(part, new Map()) }
    return now.get(key)!
  }
  let error = false
  let skipping = false
  for (const line of expand(name)) {
    const [command, ...rest] = words(line)
    if (command === '${EndIf}') { skipping = false; continue }
    if (skipping) continue
    if (command === '${If}') { expect(rest).toEqual(['${Errors}']); skipping = !error; error = false; continue }
    if (['Push', 'Pop', 'System::Call'].includes(command)) continue
    if (command === 'ClearErrors') { error = false; continue }
    const flag = rest[0] === '/ifempty' ? rest.shift() : undefined
    const root = rest.find((word) => word === 'SHELL_CONTEXT')
    expect(root, `the user or the machine, as it is installed: ${line}`).toBeDefined()
    const [key, value, data] = rest.slice(rest.indexOf('SHELL_CONTEXT') + 1)
    switch (command) {
      case 'WriteRegStr': touch(key).set(value, data.replaceAll('$appExe', appExe)); break
      case 'DeleteRegValue': if (!now.get(key)?.delete(value)) error = true; break
      case 'EnumRegValue': if (!now.get(key)?.size) error = true; break
      case 'DeleteRegKey':
        if (!now.has(key) || (flag && under(key).length)) { error = true; break }
        for (const gone of [key, ...under(key)]) now.delete(gone)
        break
      default: throw new Error(`The test does not know ${command}`)
    }
  }
  return now
}

const at = (name: string): string => `Software\\Classes\\${name}`
const registry = (entries: Record<string, Record<string, string>>): Registry => new Map(Object.entries(entries).map(([name, values]) => [at(name), new Map(Object.entries(values))]))
const plain = (all: Registry) => Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, values]) => [key, Object.fromEntries(values)]))
const kinds = [...macros.get('forEachKind')!.body].map((line) => words(line)[2])

/** A PC on which other programs open these files. `.txt` has nothing but its value: that is where a careless clean-up does harm. */
const used = registry({
  '.zip': { '': 'CompressedFolder' }, '.zip\\OpenWithProgids': { 'WinRAR.ZIP': '' }, '.zip\\PersistentHandler': { '': '{098f2470}' },
  '.pdf': { '': 'Reader.Document' }, '.pdf\\OpenWithProgids': { 'Reader.Document': '', MSEdgePDF: '' },
  '.txt': { '': 'txtfile', 'Content Type': 'text/plain' }, '.cbz': { '': 'OtherReader.cbz' }, '.epub': {}, '.rar\\OpenWithProgids': {}
})

describe('the installer', () => {
  it('knows the kinds of files the app reads', () => {
    const names = (pattern: RegExp): string[] => [...pattern.source.matchAll(/[a-z0-9]{2,4}/g)].map(([name]) => `.${name}`)
    expect([...kinds].sort()).toEqual([...names(ARCHIVE_FILE), '.pdf', ...names(BOOK_FILE)].sort())
  })

  it('offers the app for each of them, and leaves the program that opens them now', () => {
    for (const before of [new Map() as Registry, used]) {
      const after = play('customInstall', before)
      for (const kind of kinds) {
        expect(after.get(at(`${kind}\\OpenWithProgids`))?.get('MangaShelf.File')).toBe('')
        expect(after.get(at(kind))?.get('')).toBe(before.get(at(kind))?.get(''))
      }
      expect(after.get(at('MangaShelf.File\\shell\\open\\command'))?.get('')).toBe('"C:\\Program Files\\Manga Shelf\\Manga Shelf.exe" "%1"')
      // Nothing of others is touched.
      for (const [key, values] of before) for (const [name, value] of values) expect(after.get(key)?.get(name)).toBe(value)
    }
  })

  it('takes all of it back, and nothing else', () => {
    expect(plain(play('customUnInstall', play('customInstall', new Map())))).toEqual({})
    const { [at('.epub')]: _empty, [at('.rar\\OpenWithProgids')]: _bare, ...rest } = plain(used)
    expect(plain(play('customUnInstall', play('customInstall', used)))).toMatchObject(rest)
    expect(Object.keys(plain(play('customUnInstall', play('customInstall', used)))).filter((key) => /MangaShelf/.test(key))).toEqual([])
    // Chosen by somebody else since then.
    const later = play('customInstall', new Map())
    later.set(at('.cbz'), new Map([['', 'OtherReader.cbz']]))
    expect(play('customUnInstall', later).get(at('.cbz'))?.get('')).toBe('OtherReader.cbz')
  })

  it('an update leaves one entry each, with the place of the new version', () => {
    const first = play('customInstall', used)
    const second = play('customInstall', play('customUnInstall', first), 'D:\\Programs\\Manga Shelf\\Manga Shelf.exe')
    expect([...second.keys()].filter((key) => key.includes('MangaShelf.File'))).toHaveLength(4)
    expect(second.get(at('MangaShelf.File\\shell\\open\\command'))?.get('')).toBe('"D:\\Programs\\Manga Shelf\\Manga Shelf.exe" "%1"')
    expect(play('customInstall', first)).toEqual(first)
  })

  it('opens a finished translation with a double click: no other program knows that kind', () => {
    const after = play('customInstall', used)
    const kind = after.get(at(TRANSLATION_ENDING))?.get('')
    expect(kind).toBe('MangaShelf.Translation')
    expect(after.get(at(kind!))?.get('')).toBe('Translation of Manga Shelf')
    expect(after.get(at(`${kind}\\shell\\open\\command`))?.get('')).toBe('"C:\\Program Files\\Manga Shelf\\Manga Shelf.exe" "%1"')
    expect([...play('customUnInstall', after).keys()].filter((key) => key.includes('translation') || key.includes('MangaShelf'))).toEqual([])
  })

  it('writes no value that says which program opens a file', () => {
    for (const line of [...expand('customInstall'), ...expand('customUnInstall')]) {
      const [command, ...rest] = words(line)
      if (command !== 'WriteRegStr' && command !== 'DeleteRegValue') continue
      const [key, value] = rest.slice(1)
      if (key === at(TRANSLATION_ENDING)) continue
      expect(/^Software\\Classes\\\.\w+$/.test(key) || (value === '' && !key.includes('MangaShelf.')), line).toBe(false)
    }
  })
})
