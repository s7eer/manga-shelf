/** Books as real programs write them: tables, signs drawn as pictures, footnotes nobody marked, a whole novel on one page, pages that are missing. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { blocksOf } from '../src/main/novel/blocks'
import { readBookChapter, scanBooks, type BookScan } from '../src/main/novel/files'
import { withoutFalseHeadings } from '../src/main/novel/headings'
import { splitNovelFile, type NovelBlock } from '../src/shared/novel'
import { makePng, makeZip } from './fixtures'
import { epubFiles, story, type BookOptions, type PackedFile } from './fixtures/books'

let dir: string
let count = 0
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-epub-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const say = (blocks: readonly NovelBlock[]): string[] => blocks.map((block) => ('t' in block ? `${block.k === 'p' ? '' : `${block.k}:`}${block.t}` : block.k))
const page = (html: string, range: { from?: string; to?: string } = {}): string[] => say(blocksOf(html, { picture: (src) => ({ k: 'img', src }), ...range }).blocks)

/** One book in a folder of its own: how it is scanned, and what each of its chapters says. */
async function open(book: BookOptions, change: (files: PackedFile[]) => PackedFile[] = (files) => files): Promise<BookScan & { read(index: number): Promise<string[]>; blocks(index: number): Promise<NovelBlock[]> }> {
  const root = join(dir, `book-${++count}`)
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'Book.epub'), makeZip(change(epubFiles(book))))
  const scan = await scanBooks(root, ['Book.epub'], 'Book', true)
  const blocks = async (index: number): Promise<NovelBlock[]> => (await readBookChapter(join(root, 'Book.epub'), splitNovelFile(scan.chapters[index].file)!.id))!.blocks
  return { ...scan, blocks, read: async (index) => say(await blocks(index)) }
}
const labels = ({ chapters }: BookScan): string[] => chapters.map(({ label }) => label)
const three = (html: (n: number) => string, more: Partial<BookOptions> = {}): BookOptions => ({
  title: 'Book', pages: [1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html: `<h2>Chapter ${n}</h2>${html(n)}${story(n)}` })), contents: [1, 2, 3].map((n) => [`Chapter ${n}`, `c${n}.xhtml`]), ...more
})
const picture = (file: string, width: number, height: number): { file: string; data: Buffer } => ({ file, data: makePng(width, height) })

describe('a table', () => {
  it('has a line for each row, also when its cells hold paragraphs as Word and Calibre write them', () => {
    const table = (cell: (text: string) => string): string => `<table>${[['Name', 'Iskel <b>Thorn</b>'], ['Level', '12'], ['Title', '—'], ['', 'Alone']].map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('\n')}</table>`
    const rows = ['Name | Iskel Thorn', 'Level | 12', 'Title | —', 'Alone']
    for (const cell of [(t: string) => `<td>${t}</td>`, (t: string) => `<td><p class="MsoNormal">${t}</p></td>`, (t: string) => `\n<th>\n<div><p>${t}</p></div>\n</th>\n`]) expect(page(`<p>Before</p>${table(cell)}<p>After</p>`)).toEqual(['Before', ...rows, 'After'])
    expect(page('<table><tr><td>A<td>1<tr><td>B<td>2</table><p>After')).toEqual(['A | 1', 'B | 2', 'After'])
    // What is bold stays bold at its place.
    expect(blocksOf('<table><tr><td><p><b>Name</b></p></td><td><p>Iskel <i>Thorn</i></p></td></tr></table>', { picture: () => null }).blocks).toEqual([{ k: 'p', t: 'Name | Iskel Thorn', m: [[0, 4, 'b'], [13, 18, 'i']] }])
  })

  it('that only sets the page keeps its paragraphs', () => {
    const long = 'He looked at the water for a long time, and nobody came to ask him what he saw there, not even the old man. '.repeat(2).trim()
    expect(page(`<table><tr><td><p>${long}</p><p>* * *</p><p>${long}</p></td></tr></table>`)).toEqual([long, 'break', long])
    // The same in two languages, side by side.
    expect(page(`<table><tr><td>${long}</td><td>${long}</td></tr></table>`)).toEqual([long, long])
    expect(page(`<table><tr><td><img src="a.png"/></td><td><p>One</p><p>Two</p></td></tr></table>`)).toEqual(['img', 'One', 'Two'])
    // Ids in a row lead to it.
    const { anchors, blocks } = blocksOf('<p>One</p><table><tr><td id="a"><p>x</p></td><td id="b"><p>y</p></td></tr></table><p id="c">Two</p>', { picture: () => null })
    expect([say(blocks), anchors.get('a'), anchors.get('b'), anchors.get('c')]).toEqual([['One', 'x | y', 'Two'], 1, 1, 2])
  })
})

describe('a picture in the middle of a line', () => {
  const read = async (html: string, pictures: BookOptions['pictures'], language = 'en'): Promise<NovelBlock[]> => (await (await open(three(() => html, { pictures, language }))).blocks(0)).slice(1)
  const first = async (...args: Parameters<typeof read>): Promise<string[]> => { const all = say(await read(...args)); return all.slice(0, all.findIndex((line) => line.startsWith('Paragraph 1 '))) }

  it('is the letter it stands for', async () => {
    expect(await first('<p><img src="t.png" alt="T" class="dropcap"/>he lamp had <i>gone</i> out.</p>', [picture('t.png', 120, 140)])).toEqual(['The lamp had gone out.'])
    expect((await read('<p><img src="t.png" alt="T"/>he lamp had <i>gone</i> out.</p>', [picture('t.png', 120, 140)]))[0]).toEqual({ k: 'p', t: 'The lamp had gone out.', m: [[13, 17, 'i']] })
    expect(await first('<p>He pressed <img src="a.png" alt="A"/> and ran.</p>', [picture('a.png', 32, 32)])).toEqual(['He pressed A and ran.'])
    expect(await first('<p>See you! <img src="s.png" alt="😀"/><img src="s.png" alt="😀"/></p><p>Bye.</p>', [picture('s.png', 72, 72)])).toEqual(['See you! 😀😀', 'Bye.'])
  })

  it('cuts no sentence when nobody says which sign it is', async () => {
    expect(await first('<p>「まだ帰らないのか<img src="g.png" alt=""/>」と老人は言った。</p>', [picture('g.png', 128, 128)], 'ja')).toEqual(['「まだ帰らないのか〓」と老人は言った。'])
    expect(await first('<p>灯台の明かりが消えた夜、<img src="g.png" alt="gaiji"/>という名の少年が立っていた。</p>', [picture('g.png', 20, 20)], 'ja')).toEqual(['灯台の明かりが消えた夜、〓という名の少年が立っていた。'])
    expect(await first('<p>The end <img src="dot.png" alt=""/> of it.</p>', [picture('dot.png', 12, 12)])).toEqual(['The end of it.'])
  })

  it('stays a picture when it is one', async () => {
    expect(await first('<p>He opened the map. <img src="map.png" alt="Map"/> It was old.</p>', [picture('map.png', 900, 600)])).toEqual(['He opened the map.', 'img', 'It was old.'])
    expect(await first('<p><img src="one.png" alt="1"/>The harbour at night</p>', [picture('one.png', 300, 380)])).toEqual(['img', 'The harbour at night'])
    expect(await first('<p><img src="t.png" alt="T"/></p><p>The lamp.</p>', [picture('t.png', 120, 140)])).toEqual(['img', 'The lamp.'])
    expect(await first('<p><img src="i.png" alt="I"/><br/>Below it.</p>', [picture('i.png', 700, 900)])).toEqual(['img', 'Below it.'])
  })
})

describe('a footnote', () => {
  const notes = { file: 'notes.xhtml', html: `<h2>Notes</h2>${[1, 2, 3].map((n) => `<p id="n${n}"><a href="c${n}.xhtml#r${n}">${n}</a>. An old word, ${n}.</p><p id="m${n}"><a href="c${n}.xhtml#s${n}">${n + 10}</a> About the price.</p>`).join('')}` }
  const book = (html: (n: number) => string): BookOptions => {
    const all = three(html)
    return { ...all, pages: [...all.pages, notes], contents: [...all.contents!, ['Notes', 'notes.xhtml']] }
  }

  it('is known by its small number, whatever the program calls it', async () => {
    for (const [one, other] of [
      ['<a href="notes.xhtml#nN" id="rN"><sup>N</sup></a>', '<sup><a href="notes.xhtml#mN">1N</a></sup>'], ['<a class="calibre5" href="notes.xhtml#nN"><span class="super">N</span></a>', ' <a href="notes.xhtml#mN">[1N]</a>'],
      ['<sup> <a href="notes.xhtml#nN">(N)</a> </sup>', '<a class="footnote-ref" href="notes.xhtml#mN">1N</a>'], ['<a href="notes.xhtml#nN">[N]</a>', '<a epub:type="noteref" href="notes.xhtml#mN">1N</a>']
    ]) {
      const scan = await open(book((n) => `<p>He was the Keeper${one.replaceAll('N', String(n))} here, and paid 12 crowns${other.replaceAll('N', String(n))} a year.</p>`))
      const text = await scan.read(1)
      expect(text[1].replace(/\s+/g, ' ')).toMatch(/^He was the Keeper ?\[2\] here, and paid 12 crowns ?\[12\] a year\.$/)
      expect(text.slice(-3)).toEqual(['break', 'quote:[2] An old word, 2.', 'quote:[12] About the price.'])
      // The page of the notes stays as it is: its numbers lead back.
      expect((await scan.read(3)).slice(0, 3)).toEqual(['h:Notes', '1. An old word, 1.', '11 About the price.'])
    }
  })

  it('is no other link with a number', async () => {
    const scan = await open(book(() => '<p>See chapter <a href="c3.xhtml#x">3</a>, or pages <a href="c1.xhtml#p1">12</a>, <a href="c1.xhtml#p2">45</a>.</p><p><a href="c1.xhtml#x">1</a> <a href="c2.xhtml#x">2</a> <a href="c3.xhtml#x">3</a></p><p>第<a href="c3.xhtml#x">3</a>章を見よ。</p>'))
    expect((await scan.read(0)).slice(1, 4)).toEqual(['See chapter 3, or pages 12, 45.', '1 2 3', '第3章を見よ。'])
    expect((await scan.read(0)).some((line) => line.startsWith('quote'))).toBe(false)
  })

  it('on the same page has its number too', async () => {
    const same = await open(three(() => `<p>He was the Keeper<a epub:type="noteref" href="#f1">1</a>, paid 12 crowns<a href="c1.xhtml#f2"><sup>2</sup></a><a epub:type="noteref" href="#f3">*</a>.</p><aside epub:type="footnote" id="f1"><p>An old <i>word</i>.</p></aside><ol start="2"><li id="f2">The price.</li></ol><aside id="f3" epub:type="footnote"><p>* A star.</p></aside>`))
    expect((await same.read(0)).slice(1, 5)).toEqual(['He was the Keeper[1], paid 12 crowns[2][*].', 'quote:[1] An old word.', '[2] The price.', 'quote:[*] A star.'])
    expect((await same.blocks(0))[2]).toEqual({ k: 'quote', t: '[1] An old word.', m: [[11, 15, 'i']] })
  })
})

describe('chapters that share a page', () => {
  const all = (many: number, notes = ''): BookOptions => ({
    title: 'Book', version: 2, contents: Array.from({ length: many }, (_, n) => [`Chapter ${n + 1}`, `all.xhtml#c${n + 1}`]),
    pages: [{ file: 'all.xhtml', html: `<p>Somebody made this book.</p>${Array.from({ length: many }, (_, n) => `<h2 id="c${n + 1}">Chapter ${n + 1}</h2><p>Night ${n + 1}<a epub:type="noteref" href="#n${n + 1}">${n + 1}</a> began.</p>${'<p>The boy looked at the water.</p>'.repeat(40)}`).join('')}${notes}` }]
  })
  it('are read to the last one, each with its own notes', async () => {
    const many = 600
    const scan = await open(all(many, `<h2>Notes</h2>${Array.from({ length: many }, (_, n) => `<p id="n${n + 1}">${n + 1}. Note of night ${n + 1}.</p>`).join('')}`))
    expect(scan.chapters).toHaveLength(many)
    expect((await scan.read(1)).slice(0, 3)).toEqual(['h:Chapter 2', 'Night 2[2] began.', 'The boy looked at the water.'])
    expect((await scan.read(1)).slice(-2)).toEqual(['break', 'quote:[2] Note of night 2.'])
    expect(await scan.read(498)).toHaveLength(44)
    // What stands in front belongs to the first one; the last one goes on to the end of the page.
    expect((await scan.read(many - 1)).slice(0, 2)).toEqual(['h:Chapter 600', 'Night 600[600] began.'])
    expect((await scan.read(many - 1)).at(-1)).toBe('[600] Note of night 600.')
  })
  it('end where the next one begins, also when an id is missing', () => {
    const html = '<p>Front</p><h2 id="a">A</h2><p>one</p><p>two <a id="b"></a>still in b</p><p>three</p>'
    expect(page(html, { from: 'a', to: 'b' })).toEqual(['h:A', 'one'])
    expect(page(html, { from: 'b' })).toEqual(['two still in b', 'three'])
    expect(page(html, { from: 'nothing', to: 'b' })).toEqual(['Front', 'h:A', 'one'])
    expect(page(html, { from: 'a', to: 'nothing' })).toEqual(['h:A', 'one', 'two still in b', 'three'])
    expect(page(html, { to: 'a' })).toEqual(['Front'])
  })
})

describe('the names in the contents', () => {
  const pages = Array.from({ length: 6 }, (_, n) => ({ file: `c${n + 1}.xhtml`, html: `<h2>Chapter ${n + 1}: Night ${n + 1}</h2>${story(n + 1)}` }))
  const chapter = (n: number): [string, string] => [`Chapter ${n}: Night ${n}`, `c${n}.xhtml`]
  it('call a chapter by its own name, not by the volume that begins with it', async () => {
    for (const version of [2, 3] as const) {
      const scan = await open({ title: 'Book', version, pages, contents: [['Volume 1', 'c1.xhtml', [chapter(1), chapter(2), chapter(3)]], ['Volume 2', 'c4.xhtml', [['Part One: The Coast', 'c4.xhtml', [chapter(4), chapter(5), chapter(6)]]]]] })
      expect(scan.chapters.map(({ number, label }) => `${number} ${label}`)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `${n} Chapter ${n}: Night ${n}`))
    }
  })
  it('and leave a chapter its name when only its sections are in the same file', async () => {
    const scan = await open({ title: 'Book', pages, contents: [[...chapter(1), [['1', 'c1.xhtml#s1'], ['2', 'c1.xhtml#s2'], ['3', 'c2.xhtml']]], chapter(3), chapter(4), [...chapter(5), [['The Window', 'c5.xhtml'], ['The Stairs', 'c5.xhtml#s']]], chapter(6)] })
    expect(labels(scan)).toEqual(['Chapter 1: Night 1', 'Chapter 3', 'Chapter 3: Night 3', 'Chapter 4: Night 4', 'Chapter 5: Night 5', 'Chapter 6: Night 6'])
  })
})

describe('a book with pictures', () => {
  const pictures = Array.from({ length: 12 }, (_, n) => picture(`p${n}.png`, 60, 90))
  const of = (html: (n: number) => string, more: Partial<BookOptions> = {}): BookOptions => ({ title: 'Mina and the Lamp', pictures, pages: pictures.map(({ file }, n) => ({ file: `c${n}.xhtml`, html: `<div><img src="${file}" alt="Page ${n + 1}"/></div>${html(n)}` })), contents: pictures.map((_, n) => [`Page ${n + 1}`, `c${n}.xhtml`]), ...more })
  it('and a few lines under each is a book, not a comic', async () => {
    for (const more of [{}, { metadata: '<meta property="rendition:layout">pre-paginated</meta>' }]) {
      const scan = await open(of((n) => `<p>Mina lit lamp number ${n + 1}, and the harbour was a little less dark.</p>`, more))
      expect([scan.comics, scan.chapters.length]).toEqual([[], 12])
      expect(await scan.read(2)).toEqual(['img', 'Mina lit lamp number 3, and the harbour was a little less dark.'])
    }
  })
  it('and nothing else is a comic', async () => {
    expect((await open(of(() => ''))).comics).toEqual(['Book.epub'])
    expect((await open(of((n) => `<p>${n + 1}</p>`, { metadata: '<meta name="fixed-layout" content="true"/>' }))).comics).toEqual(['Book.epub'])
    // A title page and a last page with words do not make a novel of it.
    expect((await open(of((n) => (n === 0 || n === 11 ? '<p>All rights reserved. Nothing here may be copied without the permission of its publisher.</p>' : '')))).comics).toEqual(['Book.epub'])
  })
})

describe('a page that is not there', () => {
  it('is named where it is missing', async () => {
    const pages = Array.from({ length: 6 }, (_, n) => ({ file: `c${n + 1}.xhtml`, html: `<h2>Chapter ${n + 1}</h2>${story(n + 1)}` }))
    const scan = await open({ title: 'Book', pages, contents: pages.map(({ file }, n) => [`Chapter ${n + 1}`, file]) }, (files) => files.filter(({ name }) => !/c[34]\.xhtml$/.test(name)))
    expect(labels(scan)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Chapter ${n}`))
    expect(await scan.read(2)).toEqual(['h:Chapter 3', 'This chapter is missing in the file of the book.'])
    expect((await scan.read(4))[0]).toBe('h:Chapter 5')
  })
  it('but a cover or a list that is only named is nobody’s loss', async () => {
    const pages = [{ file: 'cover.xhtml', html: '<p>x</p>' }, ...Array.from({ length: 4 }, (_, n) => ({ file: `c${n + 1}.xhtml`, html: `<h2>Chapter ${n + 1}</h2>${story(n + 1)}` })), { file: 'toc.xhtml', html: '<p>x</p>' }]
    const scan = await open({ title: 'Book', pages, contents: pages.slice(1, 5).map(({ file }, n) => [`Chapter ${n + 1}`, file]) }, (files) => files.filter(({ name }) => !/(?:cover|toc)\.xhtml$/.test(name)))
    expect(labels(scan)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3', 'Chapter 4'])
    for (const index of [0, 3]) expect((await scan.read(index)).some((line) => line.includes('missing'))).toBe(false)
  })
})

describe('a page with nothing to read', () => {
  it('has the name it has in the contents', async () => {
    const scan = await open({ title: 'Book', pages: [1, 2, 3, 4].map((n) => ({ file: `c${n}.xhtml`, html: n === 3 ? '<div><img src="part-two.svg" alt="Part Two"/></div>' : `<h2>Chapter ${n}</h2>${story(n)}` })), contents: [['Chapter 1', 'c1.xhtml'], ['Chapter 2', 'c2.xhtml'], ['Part Two', 'c3.xhtml'], ['Chapter 3', 'c4.xhtml']] })
    expect(await scan.read(2)).toEqual(['h:Part Two'])
  })
})

describe('headings that are none', () => {
  const h = (t: string): NovelBlock => ({ k: 'h', t })
  const p = (t: string): NovelBlock => ({ k: 'p', t })
  const long = 'He looked at the water for a long time, and nobody came to ask him what he saw there. '.repeat(4)
  it('are paragraphs: one that is longer than any name, and a chapter in which every line is one', () => {
    expect(withoutFalseHeadings([h('Chapter 1'), h(long), p('One.')])).toEqual([h('Chapter 1'), p(long), p('One.')])
    const lines = Array.from({ length: 12 }, (_, n) => `Line ${n + 1}.`)
    expect(withoutFalseHeadings([h('Chapter 1'), ...lines.map(h)])).toEqual([h('Chapter 1'), ...lines.map(p)])
    // Real ones stay, however many a chapter has.
    const scenes = Array.from({ length: 9 }, (_, n) => [h(`Scene ${n + 1}`), p('One.'), p('Two.')]).flat()
    expect(withoutFalseHeadings(scenes)).toEqual(scenes)
    const front = [h('The Lamp'), h('Volume 2'), h('Chapter 9: In Which the Boy Who Lit the Lamp Meets Somebody Who Has Never Seen a Harbour and Is Not Pleased About It'), p('One.')]
    expect(withoutFalseHeadings(front)).toEqual(front)
  })
  it('in a book too', async () => {
    const scan = await open(three((n) => `<h3>${long}</h3><h3><p>Short ${n}</p></h3>`))
    expect((await scan.read(0)).slice(0, 3)).toEqual(['h:Chapter 1', long.trim(), 'h:Short 1'])
  })
})
