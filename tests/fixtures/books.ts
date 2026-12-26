/** Small books for tests, written by hand the way real programs write them. Used by the unit tests and tests/e2e/more-files.mjs. */
export interface BookPage {
  file: string
  /** What stands in <body>; or a whole page when it begins with "<html" or "<?xml". */
  html: string
}
export interface BookOptions {
  title: string
  language?: string
  version?: 2 | 3
  pages: BookPage[]
  /** Contents: [title, address] or nested. */
  contents?: ContentsEntry[]
  pictures?: { file: string; data: Buffer }[]
  /** File name of the cover picture. */
  cover?: string
  /** More lines for <metadata>. */
  metadata?: string
  /** Folder of the book's files inside the archive. */
  folder?: string
  extra?: { name: string; data: Buffer }[]
}
export type ContentsEntry = [title: string, href: string, inside?: ContentsEntry[]]
export interface PackedFile { name: string; data: Buffer; deflate?: boolean }

const type = (file: string): string => (/\.png$/i.test(file) ? 'image/png' : /\.jpe?g$/i.test(file) ? 'image/jpeg' : 'application/xhtml+xml')

/** The files of an EPUB, for any ZIP writer. */
export function epubFiles(book: BookOptions): PackedFile[] {
  const { version = 3, folder = 'OEBPS', pages, contents = [], pictures = [] } = book
  const at = (file: string): string => (folder ? `${folder}/${file}` : file)
  const text = (value: string): Buffer => Buffer.from(value, 'utf8')
  const page = (html: string): string => (/^\s*<(?:html|\?xml|!doctype)/i.test(html) ? html
    : `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title/></head><body>${html}</body></html>`)
  const list = (entries: ContentsEntry[]): string => `<ol>${entries.map(([title, href, inside]) => `<li><a href="${href}">${title}</a>${inside?.length ? list(inside) : ''}</li>`).join('')}</ol>`
  let count = 0
  const points = (entries: ContentsEntry[]): string => entries.map(([title, href, inside]) =>
    `<navPoint id="n${++count}" playOrder="${count}"><navLabel><text>${title}</text></navLabel><content src="${href}"/>${inside ? points(inside) : ''}</navPoint>`).join('')
  const items = [
    ...pages.map((entry, index) => `<item id="p${index}" href="${encodeURI(entry.file)}" media-type="application/xhtml+xml"/>`),
    ...pictures.map((entry, index) => `<item id="i${index}" href="${encodeURI(entry.file)}" media-type="${type(entry.file)}"${version === 3 && entry.file === book.cover ? ' properties="cover-image"' : ''}/>`),
    ...(contents.length && version === 3 ? ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'] : []),
    ...(contents.length && version === 2 ? ['<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'] : [])
  ]
  const coverId = pictures.findIndex((entry) => entry.file === book.cover)
  const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="${version}.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title>${book.title}</dc:title><dc:language>${book.language ?? 'en'}</dc:language><dc:creator>Somebody</dc:creator>${version === 2 && coverId >= 0 ? `<meta name="cover" content="i${coverId}"/>` : ''}${book.metadata ?? ''}</metadata>
<manifest>${items.join('')}</manifest><spine${version === 2 ? ' toc="ncx"' : ''}>${pages.map((_, index) => `<itemref idref="p${index}"/>`).join('')}</spine></package>`
  return [
    { name: 'mimetype', data: text('application/epub+zip') },
    { name: 'META-INF/container.xml', data: text(`<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${at('content.opf')}" media-type="application/oebps-package+xml"/></rootfiles></container>`) },
    { name: at('content.opf'), data: text(opf), deflate: true },
    ...(contents.length && version === 3 ? [{ name: at('nav.xhtml'), data: text(`<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="landmarks"><ol><li><a href="${pages[0].file}">Start</a></li></ol></nav><nav epub:type="toc"><h1>Contents</h1>${list(contents)}</nav></body></html>`), deflate: true }] : []),
    ...(contents.length && version === 2 ? [{ name: at('toc.ncx'), data: text(`<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><docTitle><text>${book.title}</text></docTitle><navMap>${points(contents)}</navMap></ncx>`), deflate: true }] : []),
    ...pages.map((entry) => ({ name: at(entry.file), data: text(page(entry.html)), deflate: true })),
    ...pictures.map((entry) => ({ name: at(entry.file), data: entry.data })),
    ...(book.extra ?? [])
  ]
}

/** Paragraphs of our own, long enough for a chapter. */
export const story = (chapter: number, count = 8): string => Array.from({ length: count }, (_, index) =>
  `<p>Paragraph ${index + 1} of chapter ${chapter}. The sea was calm that night, calmer than it had any right to be.</p>`).join('\n')
export const storyArabic = (chapter: number, count = 8): string => Array.from({ length: count }, (_, index) =>
  `<p>الفقرة ${index + 1} من الفصل ${chapter}. كان البحر هادئًا تلك الليلة، هادئًا أكثر مما ينبغي.</p>`).join('\n')

/** Bytes of a text in one of the alphabets from before UTF-8, by asking the decoder what each pair of bytes would be. */
export function encodedAs(encoding: string, text: string): Buffer {
  const decoder = new TextDecoder(encoding)
  const table = new Map<string, number[]>()
  const note = (...bytes: number[]): void => { const letter = decoder.decode(new Uint8Array(bytes)); if ([...letter].length === 1 && letter !== '\ufffd' && !table.has(letter)) table.set(letter, bytes) }
  for (let one = 0; one < 256; one++) note(one)
  if (/^(?:shift|euc|gb|big5)/.test(encoding)) for (let one = 0x81; one < 0xff; one++) for (let two = 0x40; two < 0xff; two++) note(one, two)
  return Buffer.from([...text].flatMap((letter) => table.get(letter) ?? [63]))
}
/** The alphabet of old Arabic Windows. */
export const windows1256 = (text: string): Buffer => encodedAs('windows-1256', text)
