// Novels for the end-to-end suites: chapters written as the reader shows them (NovelText), put into real EPUB books, and a
// library that has them on its shelf.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { epubFiles } from '../fixtures/books.ts'
import { ARABIC, ENGLISH } from '../fixtures/novel-story.mjs'
import { makePng, makeZip } from './fixtures.mjs'

const picture = (width, height, color) => `data:image/png;base64,${makePng(width, height, color).toString('base64')}`

/** A chapter of `count` paragraphs out of the story, with a heading, a picture and pauses. Every tenth paragraph names itself, so a test can find it. */
export function storyChapter({ number, count = 60, arabic = false, title, pictures = false }) {
  const lines = arabic ? ARABIC : ENGLISH
  const name = title ?? (arabic ? `الفصل ${number}: ليلة بلا ريح` : `Chapter ${number}: A Night Without Wind`)
  const blocks = [{ k: 'h', t: name }]
  for (let n = 2; n <= count; n++) {
    const line = lines[(n - 2) % lines.length]
    if (n % 10 === 0) blocks.push({ k: 'p', t: arabic ? `هذه هي الفقرة رقم ${n} من الفصل ${number}. ${line}` : `This is paragraph ${n} of chapter ${number}. ${line}` })
    else blocks.push({ k: 'p', t: line, ...(n === 8 ? { m: [[0, 12, 'i']] } : n === 15 ? { m: [[0, 8, 'b']] } : {}) })
    if (n % 14 === 1 && n < count) blocks.push({ k: 'break' })
    if (pictures && n === 6) blocks.push({ k: 'img', src: picture(900, 1300, [70, 90, 130]), alt: 'The lighthouse', w: 900, h: 1300 })
    if (pictures && n === 20) blocks.push({ k: 'img', src: picture(1200, 700, [140, 90, 60]) })
  }
  return { title: name, blocks, lang: arabic ? 'ar' : 'en', dir: arabic ? 'rtl' : 'ltr' }
}

const plain = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** The page of a book that is read as these blocks. Its pictures are files beside it. */
export function pageOf({ blocks }, pictures = new Map()) {
  const marked = ({ t, m = [] }) => {
    let html = ''
    let at = 0
    for (const [from, to, style] of m) { html += `${plain(t.slice(at, from))}<${style}>${plain(t.slice(from, to))}</${style}>`; at = to }
    return html + plain(t.slice(at))
  }
  const drawn = ({ src, alt = '' }) => {
    if (!pictures.has(src)) pictures.set(src, { file: `picture-${pictures.size + 1}.png`, data: Buffer.from(src.split(',')[1], 'base64') })
    return `<p><img src="${pictures.get(src).file}" alt="${plain(alt)}"/></p>`
  }
  return blocks.map((block) => (block.k === 'h' ? `<h2>${plain(block.t)}</h2>` : block.k === 'break' ? '<hr/>' : block.k === 'img' ? drawn(block) : `<p>${marked(block)}</p>`)).join('\n')
}

/** What was written into each folder. A book is written whole, also when one of its chapters changes. */
const shelves = new Map()
const BOOKS = { ar: 'Arabic.epub', en: 'English.epub' }

/** Write chapters into the books of a folder, one book for each language. The same id again changes that chapter. */
export function writeChapters(folder, chapters) {
  const shelf = { ...shelves.get(folder), ...chapters }
  shelves.set(folder, shelf)
  mkdirSync(folder, { recursive: true })
  for (const [language, name] of Object.entries(BOOKS)) {
    const own = Object.entries(shelf).filter(([, text]) => text.lang === language)
    if (!own.length) continue
    const pictures = new Map()
    const pages = own.map(([id, text]) => ({ file: `${id}.xhtml`, html: pageOf(text, pictures) }))
    writeFileSync(join(folder, name), makeZip(epubFiles({ title: name, language, pages, contents: own.map(([id, text]) => [plain(text.title), `${id}.xhtml`]), pictures: [...pictures.values()] })))
  }
}

/** Where a chapter is found in the library: a book names its chapters by their place in it (main/novel/epub.ts), and that never changes. */
const placeOf = (folder, id) => {
  const text = shelves.get(folder)?.[id]
  return text ? { book: BOOKS[text.lang], id: createHash('sha1').update(`OEBPS/${id}.xhtml#`).digest('hex').slice(0, 10) } : null
}

/** A series of the library whose chapters are read from those books. An id that was never written is a chapter that is gone. */
export function novelSeries({ id, title, folder, chapters, ...rest }) {
  const home = placeOf(folder, chapters[0]?.id)?.book
  return {
    id, title, rootPath: folder, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: 1_700_000_000_000,
    workKind: { kind: 'novel', from: 'file' },
    chapters: chapters.map(({ id: chapterId, label }, index) => {
      const place = placeOf(folder, chapterId) ?? { book: home, id: chapterId }
      return { key: String(index + 1), number: index + 1, label, file: `${place.book}#${place.id}`, kind: 'text', variants: [] }
    }),
    ...rest
  }
}

export function writeLibrary(userData, series, more = {}) {
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'library.json'), JSON.stringify({
    version: 1, series, progress: {}, read: {}, bookmarks: {}, readerPrefs: { mode: 'spread', fit: 'height', zoom: 1 }, followed: [], ...more
  }))
}
