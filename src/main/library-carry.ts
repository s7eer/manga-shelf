/**
 * What a library file holds and this version does not understand: fields that a
 * newer Manga Shelf added. They are put aside when the file is read and put back
 * whenever it is written, so a visit to an older version costs nothing. They stay
 * in the main process; the window never sees them.
 */
import type { Library } from '../shared/types'

type Fields = Record<string, unknown>

/** Largest single field, and all of them together: enough for lists and settings, too little to choke on. */
const MAX_FIELD = 1024 * 1024
const MAX_ALL = 8 * 1024 * 1024
const MAX_DEPTH = 32
/** Written by the store itself with every save. */
const OF_THE_FILE = new Set(['generation', 'savedAt', 'seriesCount', 'intentionalEmpty'])
/** Names that would reach into the object instead of lying in it. */
const NEVER = new Set(['__proto__', 'constructor', 'prototype'])

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.filter(isRecord) : [])

/** Roughly how long a value is as JSON; Infinity for what is no plain JSON or lies too deep. */
function lengthOf(value: unknown, depth = 0): number {
  if (value === null || typeof value === 'boolean') return 5
  if (typeof value === 'string') return value.length + 2
  if (typeof value === 'number') return Number.isFinite(value) ? 20 : Infinity
  if (typeof value !== 'object' || depth > MAX_DEPTH) return Infinity
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) return Infinity
  let length = 2
  for (const [name, item] of Object.entries(value)) {
    length += name.length + 4 + lengthOf(item, depth + 1)
    if (length > MAX_FIELD) return Infinity
  }
  return length
}

/**
 * Every record of a library that can hold fields, with a name that stays the same
 * when lists are sorted. Reading places are left out: they change all the time,
 * and a field of an old place would be wrong for the next one.
 */
function* recordsOf(library: Fields): Generator<[names: string[], record: Fields]> {
  yield [['library'], library]
  if (isRecord(library.readerPrefs)) yield [['readerPrefs'], library.readerPrefs]
  for (const series of listOf(library.series)) {
    const id = String(series.id)
    yield [[`series ${id}`], series]
    if (isRecord(series.web)) yield [[`web ${id}`], series.web]
    if (isRecord(series.anilist)) yield [[`anilist ${id} ${String(series.anilist.id)}`], series.anilist]
    for (const chapter of listOf(series.chapters)) {
      // By its file, and by its number when the file was given another name.
      yield [[`file ${id} ${String(chapter.file)}`, `chapter ${id} ${String(chapter.key)}`], chapter]
      for (const edition of listOf(chapter.variants)) yield [[`edition ${id} ${String(chapter.key)} ${String(edition.absolutePath ?? edition.file)}`], edition]
    }
  }
  for (const [id, list] of Object.entries(isRecord(library.bookmarks) ? library.bookmarks : {})) {
    for (const bookmark of listOf(list)) yield [[`bookmark ${id} ${String(bookmark.id)}`], bookmark]
  }
  for (const work of listOf(library.followed)) yield [[`followed ${String(work.url)}`], work]
}

export class CarriedFields {
  private readonly fields = new Map<string, Fields>()

  /** `raw` is the file as it was parsed, `read` what this version made of it. */
  constructor(raw?: unknown, read?: Library) {
    if (!isRecord(raw) || !read) return
    const known = new Map<string, Fields>()
    for (const [names, record] of recordsOf(read as unknown as Fields)) known.set(names[0], record)
    let room = MAX_ALL
    for (const [names, record] of recordsOf(raw)) {
      const own = known.get(names[0])
      if (!own) continue
      const rest: Fields = {}
      for (const [name, value] of Object.entries(record)) {
        if (own[name] !== undefined || NEVER.has(name) || (own === known.get('library') && OF_THE_FILE.has(name))) continue
        const length = lengthOf(value)
        if (length > MAX_FIELD || length > room) {
          console.warn(`"${name}" of the ${names[0].split(' ')[0]} is too large or too odd to be kept for a newer version.`)
          continue
        }
        room -= length
        rest[name] = value
      }
      if (!Object.keys(rest).length) continue
      this.fields.set(names[0], rest)
      // Under another file name a chapter keeps everything but its kind, which belongs to the file.
      const { kind: _kind, ...others } = rest
      if (names[1] && Object.keys(others).length) this.fields.set(names[1], others)
    }
  }

  get size(): number {
    return this.fields.size
  }

  /** Adds the fields to a library that is about to be written. What this version set itself always stands. */
  putBack(library: Library): void {
    if (!this.fields.size) return
    for (const [names, record] of recordsOf(library as unknown as Fields)) {
      const rest = this.fields.get(names[0]) ?? (names[1] ? this.fields.get(names[1]) : undefined)
      for (const [name, value] of Object.entries(rest ?? {})) if (record[name] === undefined) record[name] = value
    }
  }
}
