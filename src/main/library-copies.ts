/**
 * Copies of the library that lie further back than the last few saves:
 *   library.day-2026-12-24.json      as it was before the first change of that day, for two weeks
 *   library.before-1.10.0.json       as it was before that version first opened it, the last three
 *   library.replaced-20261224-….json as it was when the person went back to an older copy, the last three
 * An older Manga Shelf does not know these names and leaves them alone. Making a
 * copy is never a reason for a save to fail.
 */
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeTextDurablySync } from './fs-safe'

export type CopyKind = 'recent' | 'day' | 'version' | 'replaced'
export interface CopyFile { name: string; path: string; kind: CopyKind; writtenAt: number; bytes: number }

const DAYS = 14
const VERSIONS = 3
const REPLACED = 3
/** The copies of a very large library may take this much together; the newest few days are always kept. */
const DAYS_BYTES = 100 * 1024 * 1024
const DAYS_ALWAYS = 3

const PATTERNS: [CopyKind, RegExp][] = [
  ['recent', /^library\.json\.bak[23]?$/],
  ['day', /^library\.day-\d{4}-\d{2}-\d{2}\.json$/],
  ['version', /^library\.before-[\w.-]{1,40}\.json$/],
  ['replaced', /^library\.replaced-\d{8}-\d{6}(?:-\d+)?\.json$/]
]
const kindOf = (name: string): CopyKind | null => PATTERNS.find(([, pattern]) => pattern.test(name))?.[0] ?? null

const two = (value: number): string => String(value).padStart(2, '0')

export class LibraryCopies {
  /** The day whose copy is known to be there, so a page turn does not look for it again. */
  private day = ''

  constructor(private readonly directory: string, private readonly isValid: (text: string) => boolean, private readonly now: () => number = Date.now) {}

  /** Every copy on disk, the one written last first. */
  files(): CopyFile[] {
    let names: string[]
    try {
      names = readdirSync(this.directory)
    } catch {
      return []
    }
    return names.flatMap((name): CopyFile[] => {
      const kind = kindOf(name)
      if (!kind) return []
      const path = join(this.directory, name)
      try {
        const { mtimeMs, size } = statSync(path)
        return [{ name, path, kind, writtenAt: mtimeMs, bytes: size }]
      } catch {
        return []
      }
    }).sort((a, b) => b.writtenAt - a.writtenAt || b.name.localeCompare(a.name))
  }

  /** The library as it lies on disk, right before the first change of a day. */
  keepDay(text: string): void {
    const at = new Date(this.now())
    const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
    if (this.day === day) return
    this.quietly(() => {
      const path = join(this.directory, `library.day-${day}.json`)
      const days = this.files().filter((file) => file.kind === 'day').sort((a, b) => b.name.localeCompare(a.name))
      // Two days without a change in between need only one copy.
      if (!existsSync(path) && !(days[0] && readFileSync(days[0].path, 'utf8') === text)) {
        this.write(path, text)
        days.unshift({ name: `library.day-${day}.json`, path, kind: 'day', writtenAt: this.now(), bytes: Buffer.byteLength(text) })
      }
      let bytes = 0
      this.remove(days.filter((file, index) => {
        bytes += file.bytes
        return index >= DAYS || (index >= DAYS_ALWAYS && bytes > DAYS_BYTES)
      }))
      this.day = day
    })
  }

  /** The library as the version before this one left it. */
  keepBeforeVersion(text: string, version: string): void {
    const name = `library.before-${version.replace(/[^\w.-]/g, '').slice(0, 40)}.json`
    if (existsSync(join(this.directory, name))) return
    this.quietly(() => {
      this.write(join(this.directory, name), text)
      this.remove(this.files().filter((file) => file.kind === 'version' && file.name !== name).slice(VERSIONS - 1))
    })
  }

  /** What is there now, before an older copy takes its place. This one has to succeed. */
  keepReplaced(text: string): void {
    const at = new Date(this.now())
    const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`
    let name = `library.replaced-${stamp}.json`
    for (let number = 2; existsSync(join(this.directory, name)); number++) name = `library.replaced-${stamp}-${number}.json`
    // Kept as it is, also when only a newer version can read it.
    writeTextDurablySync(join(this.directory, name), text, { backup: false })
    this.quietly(() => this.remove(this.files().filter((file) => file.kind === 'replaced' && file.name !== name).slice(REPLACED - 1)))
  }

  /** The copy of that name, or null for anything that is not one of these files. */
  read(name: string): string | null {
    if (!kindOf(name)) return null
    try {
      return readFileSync(join(this.directory, name), 'utf8')
    } catch {
      return null
    }
  }

  private write(path: string, text: string): void {
    writeTextDurablySync(path, text, { backup: false, validate: this.isValid })
  }

  private remove(files: CopyFile[]): void {
    for (const file of files) this.quietly(() => unlinkSync(file.path))
  }

  private quietly(work: () => void): void {
    try {
      work()
    } catch (error) {
      console.error('A copy of the library could not be kept or cleared', error)
    }
  }
}

/** True for the main file, its rolling copies and everything above: a library was here before. */
export const isLibraryFile = (name: string, file: string): boolean => name === file || name.startsWith(`${file}.`) || kindOf(name) !== null
