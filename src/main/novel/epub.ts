import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { imageSize } from '../../shared/image-size'
import { directionOf, NOVEL_LIMITS, type NovelBlock, type NovelText } from '../../shared/novel'
import { isPageName } from '../../shared/scan-rules'
import { openArchive, readEntry, readEntryHead, readZipDirectory, ZipError, type ZipEntry } from '../zip'
import { blocksOf, plainText, type BookText } from './blocks'
import { localName, tokensOf } from './xhtml'

/**
 * Reads EPUB books, version 2 and 3: a ZIP with web pages, a list that says in
 * which order they are read (the spine), and contents that give the chapters
 * their names. The spine is the text; the contents only name it, so a page
 * that they leave out belongs to the chapter before it and nothing is lost.
 */
export interface EpubChapter {
  /** Made from its place in the book, so it stays the same when the book is read again. */
  id: string
  title: string
  /** Pages of the spine, from the first to the last one, each from an id and up to another, when it does not take the whole page. */
  from: { page: number; anchor: string | null }
  to: { page: number; anchor: string | null } | null
}

export interface EpubBook {
  title: string
  author: string | null
  language: string | null
  /** The series the book says it belongs to, and which part of it. */
  series: { name: string; part: number | null } | null
  chapters: EpubChapter[]
  /** The pages in reading order. */
  spine: ZipEntry[]
  cover: ZipEntry | null
  /** Every page is one picture: a comic, not a novel. */
  comic: boolean
  files: Map<string, ZipEntry>
}

const PROTECTED = 'This book is protected by the shop it was bought from, so only the app of that shop can open it.'
const NOT_A_BOOK = 'This file is damaged or is not an EPUB book.'
/** Fonts that are only hidden from copying: they are not needed here. */
const FONT_LOCKS = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'])

interface Element {
  name: string
  attrs: Record<string, string>
  text: string
}

/** The elements of a small XML file with the text right inside them, in order. */
function elementsOf(xml: string): Element[] {
  const all: Element[] = []
  const open: Element[] = []
  for (const token of tokensOf(xml)) {
    if (token.type === 'text') { if (open.length) open[open.length - 1].text += token.text }
    else if (token.type === 'open') {
      const element = { name: localName(token.name), attrs: token.attrs, text: '' }
      all.push(element)
      if (!token.closed) open.push(element)
    } else {
      const at = open.findLastIndex((element) => element.name === localName(token.name))
      if (at >= 0) open.length = at
    }
  }
  return all
}

/** One book file, with its parts found by their names inside it, never as a path on the disk. */
class Container {
  constructor(readonly path: string, readonly files: Map<string, ZipEntry>) {}

  find(name: string): ZipEntry | null {
    return this.files.get(name) ?? this.files.get(name.toLowerCase()) ?? null
  }

  async text(entry: ZipEntry): Promise<string> {
    if (entry.size > NOVEL_LIMITS.partBytes) throw new ZipError('A chapter of this book is too large to open.')
    return decodePart(await readEntry(this.path, entry))
  }
}

/** Pages are UTF-8 unless they say otherwise. */
function decodePart(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const said = /<\?xml[^>]*encoding\s*=\s*["']([\w-]+)["']|<meta[^>]*charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 1024).toString('latin1'))
  const encoding = (said?.[1] ?? said?.[2] ?? 'utf-8').toLowerCase()
  if (encoding !== 'utf-8' && /^(?:windows-125\d|iso-8859-\d{1,2})$/.test(encoding)) {
    try {
      return new TextDecoder(encoding).decode(bytes)
    } catch { /* unknown to this system: UTF-8 is the better guess */ }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

/** An address in the book, seen from the file it stands in; null when it leads out of the book. */
function resolveIn(base: string, href: string): { name: string; anchor: string | null } | null {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) return null
  const [path, anchor] = href.split('#')
  const decode = (text: string): string => { try { return decodeURIComponent(text) } catch { return text } }
  const name = path ? posix.normalize(posix.join(posix.dirname(base), decode(path))).replace(/^\/+/, '') : base
  return name.startsWith('..') ? null : { name, anchor: anchor ? decode(anchor) : null }
}

interface Entry {
  title: string
  page: number
  anchor: string | null
  depth: number
  /** Index of the entry it stands under, or -1. */
  parent: number
}

export async function openEpub(path: string): Promise<EpubBook> {
  let entries: ZipEntry[]
  try {
    entries = await readZipDirectory(path)
  } catch (error) {
    throw error instanceof ZipError ? new ZipError(NOT_A_BOOK) : error
  }
  if (entries.length > 20_000) throw new ZipError(NOT_A_BOOK)
  const files = new Map<string, ZipEntry>()
  for (const entry of entries) { files.set(entry.name, entry); if (!files.has(entry.name.toLowerCase())) files.set(entry.name.toLowerCase(), entry) }
  const book = new Container(path, files)

  const container = book.find('META-INF/container.xml')
  const root = container && elementsOf(await book.text(container)).find((element) => element.name === 'rootfile')?.attrs['full-path']
  // A sloppy book without its first page still has the list itself.
  const packageFile = (root && book.find(root)) || entries.find((entry) => /\.opf$/i.test(entry.name))
  if (!packageFile) throw new ZipError(NOT_A_BOOK)
  const opf = elementsOf(await book.text(packageFile))
  const base = packageFile.name

  const manifest = new Map<string, { entry: ZipEntry; type: string; properties: string }>()
  for (const { name, attrs } of opf) {
    if (name !== 'item' || !attrs.id || !attrs.href) continue
    const target = resolveIn(base, attrs.href)
    const entry = target && book.find(target.name)
    if (entry) manifest.set(attrs.id, { entry, type: attrs['media-type'] ?? '', properties: attrs.properties ?? '' })
  }
  const contents = [...manifest.values()].find((item) => /\bnav\b/.test(item.properties))
  const spine = opf.flatMap(({ name, attrs }) => {
    const item = name === 'itemref' && attrs.linear !== 'no' ? manifest.get(attrs.idref) : undefined
    return item && /html|xml/.test(item.type || 'html') && item !== contents ? [item.entry] : []
  })
  if (!spine.length) throw new ZipError(NOT_A_BOOK)
  await refuseLocked(book, spine)

  const said = (name: string): string | null => opf.find((element) => element.name === name && element.text.trim())?.text.replace(/\s+/g, ' ').trim() ?? null
  const meta = (name: string): string | null => opf.find(({ name: tag, attrs }) => tag === 'meta' && attrs.name === name)?.attrs.content
    ?? opf.find(({ name: tag, attrs }) => tag === 'meta' && attrs.property === name)?.text.trim() ?? null
  const seriesName = meta('calibre:series') ?? meta('belongs-to-collection')
  const part = Number(meta('calibre:series_index') ?? meta('group-position') ?? Number.NaN)
  const pictures = entries.filter((entry) => isPageName(entry.name) && entry.size > 0)
  const small = spine.filter((entry) => entry.size < 6000).length
  const comic = meta('rendition:layout') === 'pre-paginated' || meta('fixed-layout') === 'true'
    // Without a word about it: page after page with nothing in it but one picture.
    || (spine.length >= 10 && pictures.length >= spine.length * 0.9 && small === spine.length)

  const ncx = manifest.get(opf.find((element) => element.name === 'spine')?.attrs.toc ?? '') ?? [...manifest.values()].find((item) => /ncx/.test(item.type))
  let named = contents ? await fromNav(book, contents.entry, spine) : []
  if (!named.length && ncx) named = await fromNcx(book, ncx.entry, spine)
  const firstCover = [...manifest.values()].find((item) => /\bcover-image\b/.test(item.properties)) ?? manifest.get(meta('cover') ?? '')
  return {
    title: said('title') ?? '',
    author: said('creator'),
    language: said('language')?.split(/[-_]/)[0].toLowerCase() || null,
    series: seriesName ? { name: seriesName, part: Number.isFinite(part) ? part : null } : null,
    chapters: await chaptersOf(book, spine, named),
    spine, files, comic,
    cover: firstCover && isPageName(firstCover.entry.name) ? firstCover.entry : await firstPicture(book, spine[0])
  }
}

/** Copy protection locks the pages themselves; hidden fonts do not matter. */
async function refuseLocked(book: Container, spine: ZipEntry[]): Promise<void> {
  const list = book.find('META-INF/encryption.xml')
  if (!list) return
  let algorithm = ''
  for (const { name, attrs } of elementsOf(await book.text(list))) {
    if (name === 'encrypteddata') algorithm = ''
    else if (name === 'encryptionmethod') algorithm ||= attrs.algorithm ?? ''
    else if (name === 'cipherreference' && !FONT_LOCKS.has(algorithm)) {
      const target = resolveIn('', attrs.uri ?? '')
      if (target && spine.includes(book.find(target.name)!)) throw new ZipError(PROTECTED)
    }
  }
}

/* ---------- contents ---------- */

const cleanTitle = (text: string): string => plainText(text).slice(0, 200)

/** EPUB 3: a page with nested lists of links. There can be several, for pictures or landmarks; one of them is the table of contents. */
async function fromNav(book: Container, page: ZipEntry, spine: ZipEntry[]): Promise<Entry[]> {
  const lists: { contents: boolean; entries: Entry[] }[] = []
  let parents: number[] = []
  let depth = 0
  let href: string | null = null
  let title = ''
  for (const token of tokensOf(await book.text(page))) {
    if (token.type === 'open' && token.name === 'nav') {
      lists.push({ contents: /\btoc\b/.test(token.attrs['epub:type'] ?? ''), entries: [] })
      parents = []; depth = 0; href = null
    }
    const entries = lists[lists.length - 1]?.entries
    if (!entries) continue
    if (token.type === 'text') { if (href !== null) title += token.text }
    else if (token.type === 'open') {
      if (token.name === 'ol') { depth++; parents[depth] = entries.length - 1 }
      else if (token.name === 'a') { href = token.attrs.href ?? ''; title = '' }
    } else if (token.name === 'ol') depth = Math.max(0, depth - 1)
    else if (token.name === 'a' && href !== null) {
      addEntry(entries, book, spine, page.name, href, title, Math.max(1, depth), parents[depth] ?? -1)
      href = null
    }
  }
  return (lists.find((list) => list.contents) ?? lists[0])?.entries ?? []
}

/** EPUB 2: the .ncx file. */
async function fromNcx(book: Container, file: ZipEntry, spine: ZipEntry[]): Promise<Entry[]> {
  const entries: Entry[] = []
  const parents: number[] = [-1]
  let title = ''
  let inLabel = false
  let inMap = false
  for (const token of tokensOf(await book.text(file))) {
    const name = token.type === 'text' ? '' : localName(token.name)
    if (token.type === 'text') { if (inLabel) title += token.text }
    else if (name === 'navmap') inMap = token.type === 'open'
    else if (!inMap) continue
    else if (name === 'navpoint') {
      if (token.type === 'open') { title = ''; parents.push(-1) } else parents.pop()
    } else if (name === 'navlabel') inLabel = token.type === 'open'
    else if (name === 'content' && token.type === 'open') {
      const before = entries.length
      addEntry(entries, book, spine, file.name, token.attrs.src ?? '', title, parents.length - 1, parents[parents.length - 2] ?? -1)
      if (entries.length > before) parents[parents.length - 1] = before
    }
  }
  return entries
}

function addEntry(entries: Entry[], book: Container, spine: ZipEntry[], base: string, href: string, title: string, depth: number, parent: number): void {
  if (entries.length >= NOVEL_LIMITS.chaptersPerBook) return
  const target = resolveIn(base, href)
  const page = target ? spine.indexOf(book.find(target.name)!) : -1
  if (page >= 0) entries.push({ title: cleanTitle(title), page, anchor: target!.anchor, depth, parent })
}

/* ---------- chapters ---------- */

const CONTENTS_PAGE = /^(?:table of contents|contents|toc|cover(?: page)?|الفهرس|فهرس(?: المحتويات)?|المحتويات|الغلاف|غلاف)$/i

/** Which entries of the contents begin a chapter. */
function chapterEntries(entries: Entry[]): Entry[] {
  // Several books keep all their chapters in one or two files; then every entry counts.
  const pages = new Set(entries.map((entry) => entry.page)).size
  const chosen = pages < 3 ? entries : entries.filter((entry) => {
    // "1", "2", "3" under a chapter, in the same file: sections of it, no chapters.
    const parent = entries[entry.parent]
    return !parent || parent.page !== entry.page
  })
  const places = new Set<string>()
  return chosen
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => a.entry.page - b.entry.page || a.index - b.index)
    .flatMap(({ entry }) => {
      const place = `${entry.page}#${entry.anchor ?? ''}`
      if (places.has(place)) return []
      places.add(place)
      return [entry]
    })
}

async function chaptersOf(book: Container, spine: ZipEntry[], named: Entry[]): Promise<EpubChapter[]> {
  let entries = chapterEntries(named)
  // Contents with one or two names for a whole book say nothing: then every page is a chapter.
  if (entries.length < 3 && spine.length > entries.length + 1) {
    entries = []
    for (const [page, entry] of spine.entries()) {
      if (entries.length >= NOVEL_LIMITS.chaptersPerBook) break
      entries.push({ title: headingOf(await book.text(entry)), page, anchor: null, depth: 1, parent: -1 })
    }
  }
  if (!entries.length) entries = [{ title: '', page: 0, anchor: null, depth: 1, parent: -1 }]
  // What stands before the first name belongs to the first chapter, unless it is only a cover and the like.
  const chapters = entries.map((entry, index): EpubChapter => {
    const next = entries[index + 1]
    return {
      id: createHash('sha1').update(`${spine[entry.page].name}#${entry.anchor ?? ''}`).digest('hex').slice(0, 10),
      title: entry.title,
      from: { page: entry.page, anchor: entry.anchor },
      to: next ? { page: next.page, anchor: next.anchor } : null
    }
  })
  const first = chapters[0]
  if (first.from.page > 0 && chapters.length > 1) {
    const before = { ...first, id: `${first.id}-0`, title: '', from: { page: 0, anchor: null }, to: { ...first.from } }
    // More than a cover or a title page: it is worth reading.
    if (spine.slice(0, first.from.page).reduce((sum, entry) => sum + entry.size, 0) > 8000) chapters.unshift(before)
  }
  // The cover is shown on the shelf, and the contents by the reader. Only when they are one short page: nothing else may go with them.
  return chapters.filter((chapter) => chapters.length === 1 || !CONTENTS_PAGE.test(chapter.title)
    || !chapter.to || chapter.to.page !== chapter.from.page + 1 || spine[chapter.from.page].size > 20_000)
}

/** The name a page gives itself: its first heading that says something, or its title. */
function headingOf(html: string): string {
  let inside: string | null = null
  let words = ''
  let title = ''
  for (const token of tokensOf(html)) {
    if (token.type === 'text') { if (inside) words += token.text }
    else if (token.type === 'open') { if (!token.closed && (token.name === 'title' || /^h[1-6]$/.test(token.name))) { inside = token.name; words = '' } }
    else if (token.name === inside) {
      const said = cleanTitle(words)
      if (said && inside !== 'title') return said
      title ||= said
      inside = null
    }
  }
  return title
}

/* ---------- one chapter ---------- */

/** `pictureUrl` gives the address a picture of the book is shown from. */
export async function readEpubChapter(path: string, book: EpubBook, chapter: EpubChapter, pictureUrl: (name: string) => string): Promise<NovelText> {
  const container = new Container(path, book.files)
  const blocks: NovelBlock[] = []
  const seen = new Set<string>()
  const last = chapter.to ? chapter.to.page : book.spine.length - 1
  for (let page = chapter.from.page; page <= last && page < book.spine.length; page++) {
    if (chapter.to && page === chapter.to.page && chapter.to.anchor === null) break
    const file = book.spine[page].name
    const text = pageBlocks(await container.text(book.spine[page]), file, container, pictureUrl)
    const start = page === chapter.from.page && chapter.from.anchor !== null ? text.anchors.get(chapter.from.anchor) ?? 0 : 0
    // The next chapter begins further down on this page. An id that is not there cannot end anything.
    const end = chapter.to && page === chapter.to.page && chapter.to.anchor !== null ? text.anchors.get(chapter.to.anchor) ?? start : text.blocks.length
    blocks.push(...text.blocks.slice(start, Math.max(start, end)))
    blocks.push(...await notesOf(text, file, container, seen))
    if (blocks.length >= NOVEL_LIMITS.blocksPerChapter) break
  }
  const said = blocks.slice(0, NOVEL_LIMITS.blocksPerChapter)
  const words = said.flatMap((block) => ('t' in block ? [block.t] : [])).join(' ')
  return { title: chapter.title, blocks: await withSizes(path, said, container, pictureUrl), lang: book.language, dir: directionOf(words) }
}

function pageBlocks(html: string, file: string, book: Container, pictureUrl: (name: string) => string): BookText {
  return blocksOf(html, {
    picture: (src, alt) => {
      const target = resolveIn(file, src)
      const entry = target && book.find(target.name)
      return entry && isPageName(entry.name) && entry.size > 0 ? { k: 'img', src: pictureUrl(entry.name), ...(alt ? { alt: alt.slice(0, 300) } : {}) } : null
    }
  })
}

/** Notes that stand on another page of the book ("notes.xhtml#n12") are put under the page that points to them. */
async function notesOf(text: BookText, file: string, book: Container, seen: Set<string>): Promise<NovelBlock[]> {
  const found: NovelBlock[] = []
  const pages = new Map<string, BookText>()
  for (const { target, mark } of text.notes.slice(0, 500)) {
    const place = resolveIn(file, target)
    const entry = place && place.name !== file ? book.find(place.name) : null
    if (!place?.anchor || !entry || seen.has(target)) continue
    seen.add(target)
    let page = pages.get(entry.name)
    if (!page) pages.set(entry.name, page = blocksOf(await book.text(entry), { picture: () => null }))
    const at = page.anchors.get(place.anchor)
    if (at === undefined) continue
    // A note ends where the next one begins; three paragraphs of it are enough.
    let next = Math.min(at + 3, page.blocks.length)
    for (const index of page.anchors.values()) if (index > at && index < next) next = index
    const words = page.blocks.slice(at, next).flatMap((block) => ('t' in block ? [block.t] : [])).join(' ').replace(/^[[(]?\d{1,4}[\])]?[.:]?\s*/, '')
    if (words) found.push({ k: 'quote', t: `[${mark}] ${words}`.slice(0, NOVEL_LIMITS.blockChars) })
  }
  return found.length ? [{ k: 'break' }, ...found] : []
}

/** Pictures with their real size, so the page keeps their place while they load. Tiny ones are ornaments and left out. */
async function withSizes(path: string, blocks: NovelBlock[], book: Container, pictureUrl: (name: string) => string): Promise<NovelBlock[]> {
  if (!blocks.some((block) => block.k === 'img')) return blocks
  const { handle, size } = await openArchive(path)
  try {
    const wanted = new Set(blocks.flatMap((block) => (block.k === 'img' ? [block.src] : [])))
    const sizes = new Map<string, { width: number; height: number } | null>()
    for (const entry of new Set(book.files.values())) {
      const src = pictureUrl(entry.name)
      if (wanted.has(src)) sizes.set(src, imageSize(await readEntryHead(handle, size, entry, 64 * 1024)))
    }
    return blocks.flatMap((block): NovelBlock[] => {
      if (block.k !== 'img') return [block]
      const known = sizes.get(block.src)
      if (!known) return [block]
      return known.width < 48 && known.height < 48 ? [] : [{ ...block, w: known.width, h: known.height }]
    })
  } finally {
    await handle.close().catch(() => {})
  }
}

/* ---------- pictures ---------- */

async function firstPicture(book: Container, page: ZipEntry): Promise<ZipEntry | null> {
  if (page.size > 20_000) return null
  for (const token of tokensOf(await book.text(page))) {
    if (token.type !== 'open' || !['img', 'image'].includes(localName(token.name))) continue
    const target = resolveIn(page.name, token.attrs.src ?? token.attrs['xlink:href'] ?? token.attrs.href ?? '')
    const entry = target && book.find(target.name)
    if (entry && isPageName(entry.name) && entry.size > 0) return entry
  }
  return null
}

/** The pages of a comic in a book: the pictures in the order the book shows them. */
export async function epubPictures(path: string): Promise<ZipEntry[]> {
  const book = await openEpub(path)
  const container = new Container(path, book.files)
  const pages: ZipEntry[] = []
  const add = (entry: ZipEntry | null) => { if (entry && !pages.includes(entry)) pages.push(entry) }
  add(book.cover)
  for (const page of book.spine) add(await firstPicture(container, page))
  return pages
}
