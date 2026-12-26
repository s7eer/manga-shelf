/**
 * What a library file holds and this version does not understand: fields that a
 * newer Manga Shelf added, new words and shapes in fields this version knows, and
 * works, chapters or bookmarks without something this version needs. All of it is
 * put aside when the file is read and put back whenever it is written, so a visit
 * to an older version costs nothing. It stays in the main process; the window
 * never sees it. What this version sets itself always stands.
 */
type Fields = Record<string, unknown>

/** Largest single field, and everything together: enough for lists and settings, too little to choke on. */
const MAX_FIELD = 1024 * 1024
const MAX_ALL = 8 * 1024 * 1024
const MAX_DEPTH = 32
/** Names that would reach into the object instead of lying in it. */
const NEVER = new Set(['__proto__', 'constructor', 'prototype'])

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Roughly how long a value is as JSON; Infinity for what is no plain JSON, lies too deep or is longer than `most`. */
function lengthOf(value: unknown, most: number, depth = 0): number {
  if (value === null || typeof value === 'boolean') return 5
  if (typeof value === 'string') return value.length + 2
  if (typeof value === 'number') return Number.isFinite(value) ? 20 : Infinity
  if (typeof value !== 'object' || depth > MAX_DEPTH) return Infinity
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)) return Infinity
  let length = 2
  for (const [name, item] of Object.entries(value)) {
    length += name.length + 4 + lengthOf(item, most, depth + 1)
    if (length > most) return Infinity
  }
  return length
}

/** How one kind of record is built, and what tells it from the others of its kind. */
export interface Shape {
  /**
   * What it goes by, the first name that fits. Names stay the same when a list is
   * sorted; `above` is the record it lies in.
   */
  names: (record: Fields, above: string) => string[]
  /** Fields that hold a record of their own, and fields that hold a list of them. */
  record?: Record<string, Shape>
  list?: Record<string, Shape>
  /** Every field is a list of such records: the bookmarks, by work. */
  everyList?: Shape
  /** Belongs to the first name only: under another file name a chapter is another kind of file. */
  firstOnly?: string
  skip?: string[]
}

const plain = (name: string): Shape => ({ names: (_record, above) => [`${above} ${name}`] })
const EDITION: Shape = { names: (edition, above) => [`${above} edition ${String(edition.absolutePath ?? edition.file)}`] }
/** By its file, and by its number when the file was given another name. */
const CHAPTER: Shape = {
  names: (chapter, above) => [`${above} file ${String(chapter.absolutePath ?? chapter.file)}`, `${above} chapter ${String(chapter.key)}`],
  list: { variants: EDITION }, firstOnly: 'kind'
}
const SERIES: Shape = {
  names: (series) => [`series ${String(series.id)}`],
  record: { web: plain('web'), anilist: { names: (entry, above) => [`${above} anilist ${String(entry.id)}`] } },
  list: { chapters: CHAPTER, away: CHAPTER }
}
/** By its page, and by the path of it when the site has another address by now (shared/site-moves.ts). */
const FOLLOWED: Shape = { names: ({ sourceId, url }) => [`followed ${String(url)}`, `followed ${String(sourceId)} ${String(url).replace(/^[^/]*\/\/[^/]*/, '')}`] }
const LIBRARY: Shape = {
  names: () => ['library'],
  // A place or a list of read chapters is one value: it is put back as long as nobody has read on.
  record: {
    readerPrefs: plain('readerPrefs'), progress: plain('progress'), read: plain('read'),
    bookmarks: { names: () => ['bookmarks'], everyList: { names: (bookmark, above) => [`${above} ${String(bookmark.id)}`] } }
  },
  list: { series: SERIES, followed: FOLLOWED },
  // Written by the store itself with every save; news are gone after two weeks anyway.
  skip: ['generation', 'savedAt', 'seriesCount', 'intentionalEmpty', 'news']
}

/** A value as it stands in the file, and as JSON what this version read there, when it read something else. */
interface Kept { value: unknown; read?: string }
/** An entry this version could not read, and the one it stands behind. */
interface LeftOut { entry: Fields; after: string | null }

export class CarriedFields {
  private readonly fields = new Map<string, Record<string, Kept>>()
  private readonly leftOut = new Map<string, LeftOut[]>()
  /** Records with something of theirs, or of what lies in them, in here. All others are passed over when saving. */
  private readonly holders = new Set<string>()
  private room = MAX_ALL
  private became: ReadonlyMap<object, object> = new Map()

  /**
   * `raw` is the file as it was parsed, `read` what this version made of it, and
   * `became` which entry of a list in the file is which entry of the library: one
   * that is not in there could not be read. Another file than the library has
   * another shape (site-store.ts).
   */
  constructor(raw?: unknown, read?: object, became?: ReadonlyMap<object, object>, private readonly shape: Shape = LIBRARY) {
    if (!isRecord(raw) || !read) return
    if (became) this.became = became
    this.compare(shape, raw, read as Fields, '')
    // It holds the whole file once more: not needed after this.
    this.became = new Map()
  }

  get size(): number {
    return this.fields.size + this.leftOut.size
  }

  private fits(value: unknown, most: number, what: string): boolean {
    const length = lengthOf(value, most)
    if (length > most || length > this.room) {
      console.warn(`${what} is too large or too odd to be kept for a newer version.`)
      return false
    }
    this.room -= length
    return true
  }

  /** True when something of this record, or of what lies in it, was put aside. */
  private compare(shape: Shape, raw: Fields, own: Fields, above: string): boolean {
    const names = shape.names(own, above)
    const kept: Record<string, Kept> = {}
    let holds = false
    for (const [name, value] of Object.entries(raw)) {
      if (NEVER.has(name) || shape.skip?.includes(name)) continue
      const read = own[name]
      if (value === read) continue
      const inner = shape.record?.[name]
      if (inner && isRecord(value) && isRecord(read)) {
        holds = this.compare(inner, value, read, names.at(-1)!) || holds
        continue
      }
      const entries = shape.list?.[name] ?? shape.everyList
      if (entries && Array.isArray(value) && Array.isArray(read)) {
        holds = this.compareList(entries, value, shape.everyList ? `${names[0]} ${name}` : names.at(-1)!, name) || holds
        continue
      }
      const asRead = JSON.stringify(read)
      if (read !== undefined && JSON.stringify(value) === asRead) continue
      if (this.fits(value, MAX_FIELD, `"${name}" of the ${names[0].split(' ')[0]}`)) kept[name] = { value, read: asRead }
    }
    if (Object.keys(kept).length) {
      holds = true
      this.fields.set(names[0], kept)
      const others = Object.fromEntries(Object.entries(kept).filter(([name]) => name !== shape.firstOnly))
      if (names[1] && Object.keys(others).length) this.fields.set(names[1], others)
    }
    if (holds) for (const name of names) this.holders.add(name)
    return holds
  }

  private compareList(shape: Shape, raw: unknown[], above: string, list: string): boolean {
    const left: LeftOut[] = []
    let holds = false
    let before: Fields | undefined
    for (const entry of raw) {
      if (!isRecord(entry)) continue
      const own = this.became.get(entry) as Fields | undefined
      if (own) {
        holds = this.compare(shape, entry, own, above) || holds
        before = own
      } else if (this.fits(entry, MAX_ALL, `An entry of "${list}"`)) left.push({ entry, after: before ? shape.names(before, above)[0] : null })
    }
    if (left.length) this.leftOut.set(`${above} | ${list}`, left)
    return holds || left.length > 0
  }

  /** Adds everything to a library that is about to be written. */
  putBack(library: object): void {
    if (this.size) this.complete(this.shape, library as Fields, '')
  }

  private complete(shape: Shape, record: Fields, above: string): void {
    const names = shape.names(record, above)
    if (!names.some((name) => this.holders.has(name))) return
    for (const [name, value] of Object.entries(record)) {
      const inner = shape.record?.[name]
      if (inner && isRecord(value)) this.complete(inner, value, names.at(-1)!)
      const entries = shape.list?.[name] ?? shape.everyList
      if (entries && Array.isArray(value)) record[name] = this.completeList(entries, value, shape.everyList ? `${names[0]} ${name}` : names.at(-1)!, name)
    }
    const kept = this.fields.get(names[0]) ?? (names[1] ? this.fields.get(names[1]) : undefined)
    for (const [name, { value, read }] of Object.entries(kept ?? {})) if (JSON.stringify(record[name]) === read) record[name] = value
  }

  private completeList(shape: Shape, list: unknown[], above: string, name: string): unknown[] {
    for (const entry of list) if (isRecord(entry)) this.complete(shape, entry, above)
    const left = this.leftOut.get(`${above} | ${name}`)
    if (!left) return list
    const whole = [...list]
    // From the last one on, so that several behind the same entry stay in their order.
    for (const { entry, after } of [...left].reverse()) {
      const at = after === null ? 0 : whole.findIndex((other) => isRecord(other) && shape.names(other, above)[0] === after) + 1
      whole.splice(at || (after === null ? 0 : whole.length), 0, entry)
    }
    return whole
  }
}
