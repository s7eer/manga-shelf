import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { holdsOthers } from '../src/main/folder-round'
import { blocksOf } from '../src/main/novel/blocks'
import { bookCover, bookPicture, readBookChapter, scanBooks } from '../src/main/novel/files'
import { openTxt, readTxtChapter, txtChapter } from '../src/main/novel/txt'
import { decodeEntities, tokensOf } from '../src/main/novel/xhtml'
import { listPages } from '../src/main/pages'
import { scanFolder } from '../src/main/scanner'
import { keepChapterKeys } from '../src/shared/chapter-list'
import { NOVEL_LIMITS, splitNovelFile, type NovelBlock, type NovelText } from '../src/shared/novel'
import type { ScannedChapter } from '../src/shared/types'
import { makePng, makeZip } from './fixtures'
import { encodedAs, epubFiles, story, storyArabic, windows1256, type BookOptions } from './fixtures/books'

let dir: string
let count = 0
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'manga-books-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A folder of its own for the books of a test. */
const folder = (name = `books-${++count}`): string => { const at = join(dir, name); mkdirSync(at, { recursive: true }); return at }
const put = (at: string, name: string, book: BookOptions): void => writeFileSync(join(at, name), makeZip(epubFiles(book)))
const texts = (blocks: NovelBlock[]): string[] => blocks.map((block) => ('t' in block ? `${block.k === 'p' ? '' : `${block.k}:`}${block.t}` : block.k))
async function readAll(at: string, chapters: ScannedChapter[]): Promise<NovelText[]> {
  return Promise.all(chapters.map(async ({ file }) => {
    const { name, id } = splitNovelFile(file)!
    return (await readBookChapter(join(at, name), id))!
  }))
}
const blocks = (html: string): NovelBlock[] => blocksOf(html, { picture: (src, alt) => ({ k: 'img', src, ...(alt ? { alt } : {}) }) }).blocks

describe('the text of a page', () => {
  it('becomes paragraphs, headings, quotes, pauses and pictures, and nothing else', () => {
    expect(blocks(`<html><head><title/><style>p { color: red }</style><script>alert(1)</script></head><body onload="x()">
      <h2>Chapter 1</h2><p>First <b>bold</b> and <i>it<b>al</b>ic</i>.</p><p/>
      <blockquote><p>A letter.</p></blockquote><p>* * *</p><hr/><p>Last&nbsp;words&mdash;here&#8230; &amp; there</p>
      <img src="a.png" alt="A ship"/><form><input value="x"/>secret</form><iframe src="https://evil.example"></iframe>
      <p style="display:none">hidden</p><p>End</p></body></html>`)).toEqual([
      { k: 'h', t: 'Chapter 1' }, { k: 'p', t: 'First bold and italic.', m: [[6, 10, 'b'], [15, 21, 'i'], [17, 19, 'b']] }, { k: 'quote', t: 'A letter.' }, { k: 'break' },
      { k: 'p', t: 'Last words—here… & there' }, { k: 'img', src: 'a.png', alt: 'A ship' }, { k: 'p', t: 'End' }
    ])
  })

  it('survives sloppy pages', () => {
    expect(texts(blocks('<html><head><title/></head><body><p>One<p>Two</div></p><P CLASS=x>Three<br/>Four<br>Five</P> loose text <div>a < b and c > d</div><p title="it\'s > fine">Six'))).toEqual(['One', 'Two', 'Three', 'Four', 'Five', 'loose text', 'a < b and c > d', 'Six'])
    // Without a body, with a script that never ends, and with CDATA.
    expect(texts(blocks('<p>Only text</p><script>never closed <p>Still there</p>'))).toEqual(['Only text', 'never closed', 'Still there'])
    expect(texts(blocks('<body><p><![CDATA[1 < 2]]></p><!-- <p>no</p> --><ul><li>One</li><li><p>Two</p></li></ul><ol start="3"><li>Three</li></ol></body>'))).toEqual(['1 < 2', '• One', '• Two', '3. Three'])
    expect(texts(blocks('<table><tr><td>Name</td><td>Salem</td></tr><tr><th>Level</th><td>7</td></tr></table>'))).toEqual(['Name | Salem', 'Level | 7'])
    expect(texts(blocks('<p>漢字<ruby>本<rp>(</rp><rt>ほん</rt><rp>)</rp></ruby></p>'))).toEqual(['漢字本'])
  })

  it('cuts endless paragraphs and stays quick on hostile input', () => {
    const long = `<p>${'A sentence of some length. '.repeat(4000)}</p>`
    const cut = blocks(long)
    expect(cut.length).toBeGreaterThan(4)
    expect(cut.every((block) => 't' in block && block.t.length <= 20_000)).toBe(true)
    const started = performance.now()
    for (const hostile of ['<a href="'.repeat(30_000), '<'.repeat(200_000), '<p '.repeat(60_000), '<script>'.repeat(30_000), '<!--'.repeat(60_000), `<b>${'<i>'.repeat(50_000)}x`, '<blockquote>x'.repeat(60_000), '<p>x</q>'.repeat(60_000)]) blocks(hostile)
    expect(performance.now() - started).toBeLessThan(3000)
  })

  it('knows the names of signs', () => {
    expect(decodeEntities('&laquo;&eacute;&raquo; &copy; &ldquo;x&rdquo; &#x41;&#66; &unknown; &amp;lt;')).toBe('«é» © “x” AB &unknown; &lt;')
    expect([...tokensOf('<a href=\'x"y\' b=c d>t</a>')]).toEqual([{ type: 'open', name: 'a', attrs: { href: 'x"y', b: 'c', d: '' }, closed: false }, { type: 'text', text: 't' }, { type: 'close', name: 'a' }])
  })
})

describe('EPUB', () => {
  for (const version of [2, 3] as const) {
    it(`version ${version}: chapters from the contents, in the order of the book, with cover and pictures`, async () => {
      const at = folder('Silver Road')
      put(at, 'Silver Road.epub', {
        title: 'Silver Road', version, cover: 'images/cover.png',
        pictures: [{ file: 'images/cover.png', data: makePng(300, 450) }, { file: 'images/خريطة 1.png', data: makePng(200, 100) }, { file: 'images/dot.png', data: makePng(8, 8) }],
        pages: [
          { file: 'cover.xhtml', html: '<svg><image xlink:href="images/cover.png"/></svg>' },
          { file: 'text/ch 1.xhtml', html: `<h1>The Lamp</h1>${story(1)}<img src="../images/%D8%AE%D8%B1%D9%8A%D8%B7%D8%A9%201.png" alt="Map"/><img src="../images/dot.png"/><img src="../../../../secret.png"/><img src="https://evil.example/x.png"/>` },
          { file: 'text/ch1b.xhtml', html: story(11, 2) },
          { file: 'text/ch2.xhtml', html: `<h1>The Ship</h1>${story(2)}` },
          { file: 'text/ch3.xhtml', html: `<h1>The Bay</h1>${story(3)}` }
        ],
        contents: [['Cover', 'cover.xhtml'], ['Chapter 1: The Lamp', 'text/ch%201.xhtml'], ['Chapter 2: The Ship', 'text/ch2.xhtml'], ['Chapter 3: The Bay', 'text/ch3.xhtml']]
      })
      const scan = await scanFolder(at)
      expect([scan.folderName, scan.suggestedKind, scan.suggestedVolumeMap]).toEqual(['Silver Road', 'novel', null])
      expect(scan.chapters.map((chapter) => [chapter.number, chapter.label, chapter.kind])).toEqual([[1, 'Chapter 1: The Lamp', 'text'], [2, 'Chapter 2: The Ship', 'text'], [3, 'Chapter 3: The Bay', 'text']])
      const [first, second] = await readAll(at, scan.chapters)
      expect([first.title, first.lang, first.dir]).toEqual(['Chapter 1: The Lamp', 'en', 'ltr'])
      // The page the contents forgot belongs to the chapter before it.
      expect(texts(first.blocks).filter((text) => /chapter 11\b/.test(text))).toHaveLength(2)
      expect(texts(second.blocks)[0]).toBe('h:The Ship')
      // One picture: the tiny one is an ornament, and the others are not in the book.
      const pictures = first.blocks.filter((block) => block.k === 'img')
      expect(pictures).toEqual([{ k: 'img', src: `manga://novel/${encodeURIComponent(join(at, 'Silver Road.epub'))}/${encodeURIComponent('OEBPS/images/خريطة 1.png')}`, alt: 'Map', w: 200, h: 100 }])
      const picture = await bookPicture(join(at, 'Silver Road.epub'), 'OEBPS/images/خريطة 1.png')
      expect(picture?.size).toBe(makePng(200, 100).length)
      picture?.stream.destroy()
      expect(await bookPicture(join(at, 'Silver Road.epub'), 'OEBPS/content.opf')).toBeNull()
      expect(await bookPicture(join(at, 'Silver Road.epub'), '../../secret.png')).toBeNull()
      expect((await bookCover(join(at, 'Silver Road.epub')))?.equals(makePng(300, 450))).toBe(true)
      // Read again, the ids are the same.
      expect((await scanFolder(at)).chapters.map((chapter) => chapter.key)).toEqual(scan.chapters.map((chapter) => chapter.key))
    })
  }

  it('splits one long file where the contents point into it, and leaves sections inside a chapter alone', async () => {
    const at = folder()
    put(at, 'one file.epub', {
      title: 'One file', pages: [{ file: 'all.xhtml', html: `<h1 id="a">One</h1>${story(1)}<a id="b"></a><h1>Two</h1>${story(2)}<h1 id="c">Three</h1>${story(3)}` }],
      contents: [['One', 'all.xhtml#a'], ['Two', 'all.xhtml#b'], ['Three', 'all.xhtml#c']]
    })
    put(at, 'sections.epub', {
      title: 'Sections', pages: [1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html: `<h1>C${n}</h1>${story(n)}<h2 id="s2">2</h2>${story(n, 3)}` })),
      contents: [1, 2, 3].map((n) => [`Chapter ${n}`, `c${n}.xhtml`, [['1', `c${n}.xhtml#s1`], ['2', `c${n}.xhtml#s2`]]])
    })
    const one = await scanBooks(at, ['one file.epub'])
    const read = await readAll(at, one.chapters)
    expect(read.map((chapter) => [texts(chapter.blocks)[0], chapter.blocks.length])).toEqual([['h:One', 9], ['h:Two', 9], ['h:Three', 9]])
    expect((await scanBooks(at, ['sections.epub'])).chapters.map((chapter) => chapter.label)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3'])
  })

  it('names chapters by their headings when the book has no contents', async () => {
    const at = folder()
    put(at, 'plain.epub', { title: 'Plain', folder: '', pages: [{ file: '1.xhtml', html: `<h2>The <i>First</i> Night</h2>${story(1)}` }, { file: '2.xhtml', html: `<h2>الفصل الثاني</h2>${storyArabic(2)}` }, { file: '3.xhtml', html: story(3) }] })
    const scan = await scanBooks(at, ['plain.epub'])
    expect(scan.chapters.map((chapter) => chapter.label)).toEqual(['The First Night', 'الفصل الثاني', 'Part 3'])
    expect((await readAll(at, scan.chapters)).map((chapter) => chapter.dir)).toEqual(['ltr', 'rtl', 'ltr'])
  })

  it('is quick on a book that was made to be slow', async () => {
    const at = folder()
    const pages = (html: string) => [1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html }))
    put(at, 'headings.epub', { title: 'x', pages: pages('<h1>'.repeat(40_000)) })
    put(at, 'titles.epub', { title: 'x', pages: pages('<title '.repeat(40_000)) })
    const nav = epubFiles({ title: 'x', pages: pages(story(1)), contents: [['One', 'c1.xhtml']] })
    writeFileSync(join(at, 'contents.epub'), makeZip(nav.map((file) => (/nav\.xhtml$/.test(file.name) ? { ...file, data: Buffer.from(`<html><body>${'<nav>'.repeat(40_000)}`) } : file))))
    const started = performance.now()
    const scan = await scanBooks(at, ['headings.epub', 'titles.epub', 'contents.epub'])
    expect(scan.problems).toEqual([])
    expect(performance.now() - started).toBeLessThan(3000)
  })

  it('takes the contents from the list that is the table of contents, not from the landmarks', async () => {
    const at = folder()
    const files = epubFiles({ title: 'Lists', pages: [1, 2, 3].map((n) => ({ file: `c${n}.xhtml`, html: story(n) })), contents: [1, 2, 3].map((n) => [`Night ${n}`, `c${n}.xhtml`]) })
    writeFileSync(join(at, 'lists.epub'), makeZip(files.map((file) => (/nav\.xhtml$/.test(file.name)
      ? { ...file, data: Buffer.from(file.data.toString().replace('<nav', '<nav epub:type="landmarks"><ol><li><a href="c2.xhtml">Start of Content</a></li></ol></nav><nav')) } : file))))
    expect((await scanBooks(at, ['lists.epub'])).chapters.map((chapter) => chapter.label)).toEqual(['Night 1', 'Night 2', 'Night 3'])
  })

  it('puts notes under the text that points to them', async () => {
    const at = folder()
    put(at, 'notes.epub', {
      title: 'Notes',
      pages: [{ file: 'a.xhtml', html: `<p>He lit the lamp<sup><a epub:type="noteref" href="notes.xhtml#n1">1</a></sup>.</p>${story(1)}` }, { file: 'b.xhtml', html: story(2) }, { file: 'c.xhtml', html: story(3) }, { file: 'notes.xhtml', html: '<p id="n1">1. An oil lamp.</p><p id="n2">2. Another.</p>' }],
      contents: [['A', 'a.xhtml'], ['B', 'b.xhtml'], ['C', 'c.xhtml'], ['Notes', 'notes.xhtml']]
    })
    const scan = await scanBooks(at, ['notes.epub'])
    const [first] = await readAll(at, scan.chapters)
    expect(texts(first.blocks)[0]).toBe('He lit the lamp[1].')
    expect(texts(first.blocks).slice(-2)).toEqual(['break', 'quote:[1] An oil lamp.'])
  })

  it('refuses a protected book in words, but not one whose fonts are hidden', async () => {
    const at = folder()
    const lock = (algorithm: string, uri: string) => [{ name: 'META-INF/encryption.xml', data: Buffer.from(`<encryption xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${algorithm}"/><enc:CipherData><enc:CipherReference URI="${uri}"/></enc:CipherData></enc:EncryptedData></encryption>`) }]
    const pages = [{ file: 'a.xhtml', html: story(1) }]
    put(at, 'locked.epub', { title: 'Locked', pages, extra: lock('http://www.w3.org/2001/04/xmlenc#aes128-cbc', 'OEBPS/a.xhtml') })
    put(at, 'fonts.epub', { title: 'Fonts', pages, extra: lock('http://www.idpf.org/2008/embedding', 'OEBPS/font.ttf') })
    writeFileSync(join(at, 'broken.epub'), 'this is no book')
    const scan = await scanBooks(at, ['locked.epub', 'fonts.epub', 'broken.epub'])
    expect(scan.chapters).toHaveLength(1)
    expect(scan.problems).toEqual([{ file: 'locked.epub', message: expect.stringMatching(/protected by the shop/) }, { file: 'broken.epub', message: expect.stringMatching(/damaged or is not an EPUB/) }])
    expect(scan.skipped).toEqual(['locked.epub', 'broken.epub'])
  })

  it('opens a manga that is sold as a book page by page, in the order of the book', async () => {
    const at = folder('Comic Book')
    const names = ['z.png', 'b.png', 'a.png', ...Array.from({ length: 9 }, (_, index) => `x${index}.png`)]
    put(at, 'Comic Book v01.epub', { title: 'Comic', metadata: '<meta property="rendition:layout">pre-paginated</meta>', pictures: names.map((file, index) => ({ file, data: makePng(20 + index, 60) })), pages: names.map((file, index) => ({ file: `p${index}.xhtml`, html: `<div><img src="${file}"/></div>` })) })
    const scan = await scanFolder(at)
    expect(scan.chapters.map((chapter) => [chapter.label, chapter.kind])).toEqual([['Volume 1', 'zip']])
    expect(scan.suggestedKind).toBeUndefined()
    const { pages } = await listPages('zip', join(at, 'Comic Book v01.epub'))
    expect(pages.slice(0, 4).map((page) => page.width)).toEqual([20, 21, 22, 23])
  })
})

describe('TXT', () => {
  const chapterText = (n: number, arabic = false): string => (arabic ? storyArabic(n) : story(n)).replace(/<[^>]+>/g, '')
  const book = (headings: string[], arabic = false): string => headings.map((heading, index) => `${heading}\n\n${chapterText(index + 1, arabic)}\n\n`).join('')

  it('reads every way old Arabic files are written in', () => {
    const text = book(['الفصل الأول', 'الفصل الثاني'], true)
    const utf16 = Buffer.from(text, 'utf16le')
    for (const [name, bytes] of [
      ['utf-8', Buffer.from(text)], ['utf-8 with a mark', Buffer.from(`\ufeff${text}`)], ['utf-8, cut in a letter', Buffer.from(text).subarray(0, -4)],
      ['utf-16', Buffer.concat([Buffer.from([0xff, 0xfe]), utf16])], ['utf-16 without a mark', utf16], ['utf-16 the other way', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(utf16).swap16()])],
      ['windows-1256', windows1256(text)], ['windows-1256 from Notepad', windows1256(text.replace(/\n/g, '\r\n'))]
    ] as const) {
      const opened = openTxt(bytes)
      expect([name, opened.chapters.map((chapter) => chapter.title)]).toEqual([name, ['الفصل الأول', 'الفصل الثاني']])
      const chapter = readTxtChapter(opened, opened.chapters[0])
      expect([name, chapter.dir, texts(chapter.blocks).slice(0, 2)]).toEqual([name, 'rtl', ['h:الفصل الأول', 'الفقرة 1 من الفصل 1. كان البحر هادئًا تلك الليلة، هادئًا أكثر مما ينبغي.']])
    }
    expect(openTxt(Buffer.from('Caf\xe9 au lait, na\xefve and \x93quoted\x94. '.repeat(20), 'latin1')).text.slice(0, 41)).toBe('Café au lait, naïve and “quoted”. Café au')
  })

  it('reads the old alphabets of other languages', () => {
    const books: [encodings: string[], heading: (n: number) => string, lines: string][] = [
      [['shift_jis', 'euc-jp'], (n) => `第${n}章　灯台の夜`, '灯台の明かりが消えた夜、港には誰もいなかった。\n「まだ帰らないのか」と老人は言った。\n少年は答えずに、ただ暗い海を見ていた。波の音だけが、いつまでも続いていた。'],
      [['gbk', 'gb18030'], (n) => `第${n}章 灯塔之夜`, '灯塔熄灭的那天夜里，港口空无一人。\n“你还不回去吗？”老人问道。\n少年没有回答，只是望着漆黑的大海。他知道今晚不会有船来了。'],
      [['big5'], (n) => `第${n}章 燈塔之夜`, '燈塔熄滅的那天夜裡，港口空無一人。\n「你還不回去嗎？」老人問道。\n少年沒有回答，只是望著漆黑的大海。他知道今晚不會有船來了。'],
      [['euc-kr'], (n) => `제${n}화 등대의 밤`, '등대의 불이 꺼진 밤, 항구에는 아무도 없었다.\n"아직 안 돌아가나?" 노인이 말했다.\n소년은 대답하지 않고 그저 어두운 바다를 바라보았다.'],
      [['windows-1251', 'koi8-r', 'iso-8859-5', 'ibm866'], (n) => `Глава ${n}. Ночь маяка`, 'Маяк погас, и в гавани никого не осталось.\n- Ты ещё не идёшь домой? - спросил старик.\nМальчик не ответил, он смотрел на тёмное море.'],
      [['windows-1256', 'iso-8859-6'], (n) => `الفصل ${n}: ليلة المنارة`, 'انطفأت المنارة قبل منتصف الليل، ولم يصعد أحد ليشعلها.\nسأله العجوز: ألن تعود إلى البيت؟\nلم يجب الفتى، كان ينظر إلى البحر المظلم.'],
      [['windows-1252'], (n) => `Chapter ${n}: The Café`, `The lamp had gone out before midnight, and nobody had climbed the stairs to light it again.\n${'There was no one else in the harbour that night, and no ship came in. '.repeat(20)}\n“Don’t go,” said the old man.`],
      [['windows-1252'], (n) => `Chapter ${n}: La nuit du phare`, 'Le phare s’était éteint avant minuit, et personne n’était monté le rallumer.\n« Tu ne rentres pas ? » demanda le vieil homme.\nLe garçon ne répondit pas ; il regardait la mer déjà très noire.']
    ]
    for (const [encodings, heading, lines] of books) {
      const text = [1, 2, 3, 4].map((n) => `${heading(n)}\n\n${`${lines}\n`.repeat(6)}\n`).join('')
      for (const encoding of encodings) {
        const opened = openTxt(encodedAs(encoding, text))
        expect([encoding, opened.text.slice(0, 120)]).toEqual([encoding, text.slice(0, 120)])
        expect([encoding, opened.chapters.map((chapter) => chapter.title)]).toEqual([encoding, [1, 2, 3, 4].map((n) => heading(n).replace(/\s+/g, ' '))])
      }
    }
    // Damaged in a few places: all its other letters are right.
    const damaged = Buffer.from('الفصل الأول\n\nكان البحر هادئا تلك الليلة. '.repeat(40))
    for (let at = 50; at < damaged.length; at += 180) damaged[at] = 0x20
    expect(openTxt(damaged).text).toMatch(/هادئا تلك الليلة/)
  })

  it('finds chapters by their headings, in several languages', () => {
    for (const headings of [
      ['Chapter 1', 'Chapter 2: The Ship', 'CHAPTER 3 - The Bay'], ['Prologue', 'Chapter One', 'Chapter Twenty-One', 'Epilogue'], ['=== Part I ===', '=== Part II ==='],
      ['المقدمة', 'الفصل 12: العودة', 'الفصل ١٣', 'الفصل الرابع عشر', 'الخاتمة'], ['الجزء الأول', 'الباب الثاني'], ['第一章 始まり', '第12章 終わり'], ['1', '2', '3'],
      ['chapter 1', 'chapter 2: the ship', 'chapter 3 - the bay'], ['CHAPTER I.', 'CHAPTER II.', 'CHAPTER IV. The Bay'], ['Part I', 'Part II The Road', 'Part III: home'], ['Chapter One The Beginning', 'Chapter Two. The End'],
      ['Chapter 12: Who is the king of this land?', 'Chapter 13 The road to the harbour of the west'], ['Book the First', 'Book the Second'], ['Ch 1 - The Name', 'Ch. 2', 'Ch 3'],
      ['1. The Ship', '2. The Bay', '3. Home of the 12'], ['(١)', '(٢)', '(٣)'], ['الجزء الأول من الرواية', 'الجزء الثاني: العودة'], ['الفصل الأول البداية التي لم يتوقعها أحد من أهل القرية', 'الفصل الثاني']
    ]) {
      expect(openTxt(Buffer.from(book(headings))).chapters.map((chapter) => chapter.title)).toEqual(headings.map((heading) => heading.replace(/=/g, '').trim()))
    }
  })

  it('knows a heading however somebody has written it', () => {
    const words = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس']
    const styles: [name: string, of: (n: number) => string, shown: (n: number) => string][] = [
      ['a word of the Gulf', (n) => `البارت ${words[n - 1]}`, (n) => `البارت ${words[n - 1]}`], ['with digits', (n) => `بارت ${n}`, (n) => `بارت ${n}`], ['in brackets', (n) => `البارت (${n})`, (n) => `البارت (${n})`], ['stretched', (n) => `بـــارت #${n}`, (n) => `بارت #${n}`],
      ['round brackets', (n) => `(الفصل ${words[n - 1]})`, (n) => `الفصل ${words[n - 1]}`], ['quotes', (n) => `«الفصل ${words[n - 1]}»`, (n) => `الفصل ${words[n - 1]}`], ['flowers', (n) => `🌸 الفصل ${n} 🌸`, (n) => `الفصل ${n}`], ['stars', (n) => `✦✧ الفصل ${words[n - 1]}: ليلة ✧✦`, (n) => `الفصل ${words[n - 1]}: ليلة`],
      ['a long letter', (n) => `الفصـــل ${words[n - 1]}`, (n) => `الفصل ${words[n - 1]}`], ['vowel signs', (n) => `الفَصْلُ ${words[n - 1]}`, (n) => `الفَصْلُ ${words[n - 1]}`], ['lines', (n) => `──── الفصل ${n} ────`, (n) => `الفصل ${n}`], ['شابتر', (n) => `شابتر ${n} - النهاية`, (n) => `شابتر ${n} - النهاية`],
      ['English with stars', (n) => `★ Chapter ${n}: Home ★`, (n) => `Chapter ${n}: Home`], ['Korean', (n) => `${n}화`, (n) => `${n}화`], ['Russian', (n) => `ГЛАВА ${n}`, (n) => `ГЛАВА ${n}`], ['Spanish', (n) => `Capítulo ${n}: La lámpara`, (n) => `Capítulo ${n}: La lámpara`], ['Indonesian', (n) => `Bab ${n}`, (n) => `Bab ${n}`], ['Japanese', (n) => `《第${n}章 夜》`, (n) => `第${n}章 夜`],
      ['wide digits', (n) => `第${String.fromCharCode(0xff10 + n)}話　夜`, (n) => `第${String.fromCharCode(0xff10 + n)}話 夜`], ['a number and its word', (n) => `${n}話「夜」`, (n) => `${n}話「夜」`], ['volume and chapter in Chinese', (n) => `第一卷 风起 第${n}章 夜`, (n) => `第一卷 风起 第${n}章 夜`],
      ['and in Arabic', (n) => `المجلد 1 الفصل ${n}: ليلة طويلة بلا قمر ولا ريح`, (n) => `المجلد 1 الفصل ${n}: ليلة طويلة بلا قمر ولا ريح`], ['short words', (n) => `Vol 1 Chapter ${n}: Night`, (n) => `Vol 1 Chapter ${n}: Night`], ['shorter ones', (n) => `EP ${n} - Home`, (n) => `EP ${n} - Home`]
    ]
    for (const [name, of, shown] of styles) {
      const { chapters } = openTxt(Buffer.from(book([1, 2, 3, 4, 5, 6].map(of), true)))
      expect([name, chapters.map((chapter) => chapter.title)]).toEqual([name, [1, 2, 3, 4, 5, 6].map(shown)])
    }
    const last = openTxt(Buffer.from(book(['البارت الأول', 'البارت الثاني', 'البارت الأخير', 'فصل إضافي'], true)))
    expect(last.chapters).toHaveLength(4)
  })

  it('and never a line of the story that only sounds like one', () => {
    const lines = ['«الفصل الأول انتهى أخيرًا»', 'بارتياح شديد نظر إلى الباب', '“Chapter 3 was good,”', '«البارت الثاني من القصة كان أجمل»', '- Part of me wanted to go.', 'الجزء الأكبر من الناس نام', 'فصلت بينهما خطوة واحدة', '“Part one is done.”', '(الجزء الأصعب لم يأت بعد)', 'Глава семьи молчал', '«الباب الأول على اليمين»', 'انتهى البارت الأول', '10화면', '第１０回目の夜だった', '3話も読んだ', 'Vol 3 was the one he liked most.', 'Ep 2 of it was better than that.']
    const text = book(['الفصل 1', 'الفصل 2'], true).replaceAll('.\n', `.\n${lines.join('\n')}\n`)
    expect(openTxt(Buffer.from(text)).chapters.map((chapter) => chapter.title)).toEqual(['الفصل 1', 'الفصل 2'])
  })

  it('a heading that stands twice is one, and a volume stands with its first chapter', () => {
    const say = (of: (n: number) => string): { titles: string[]; first: string[]; last: string[] } => {
      const opened = openTxt(Buffer.from([1, 2, 3, 4].map((n) => `${of(n)}\n\n${chapterText(n)}\n\n`).join('')))
      const read = texts(readTxtChapter(opened, opened.chapters[2]).blocks)
      return { titles: opened.chapters.map((chapter) => chapter.title), first: read.slice(0, 2), last: read.slice(-1) }
    }
    const first = 'Paragraph 1 of chapter 3. The sea was calm that night, calmer than it had any right to be.'
    const last = 'Paragraph 8 of chapter 3. The sea was calm that night, calmer than it had any right to be.'
    const names = (of: (n: number) => string): string[] => [1, 2, 3, 4].map(of)
    for (const twice of [(n: number) => `Chapter ${n}\n\nChapter ${n}: Night ${n}`, (n: number) => `Chapter ${n}: Night ${n}\nChapter ${n}: Night ${n}`, (n: number) => `Chapter ${n}: Night ${n}\n\nChapter ${n}`]) {
      expect(say(twice)).toEqual({ titles: names((n) => `Chapter ${n}: Night ${n}`), first: ['h:Chapter 3: Night 3', first], last: [last] })
    }
    expect(say((n) => `Chapter ${n}\nTranslated by somebody\nChapter ${n}: Night ${n}`)).toEqual({ titles: names((n) => `Chapter ${n}: Night ${n}`), first: ['Translated by somebody', 'h:Chapter 3: Night 3'], last: [last] })
    expect(say((n) => (n % 2 ? `Volume ${(n + 1) / 2}: The Coast\n\n` : '') + `Chapter ${n}: Night ${n}`)).toEqual({ titles: names((n) => `Chapter ${n}: Night ${n}`), first: ['h:Chapter 3: Night 3', 'h:Volume 2: The Coast'], last: [last] })
    // A word of the author at the end of a chapter stays there.
    const note = openTxt(Buffer.from([1, 2, 3].map((n) => `البارت ${n}\n\n${chapterText(n, true)}\n\nالبارت ${n + 1} بكرة إن شاء الله\n\n`).join('')))
    expect(note.chapters.map((chapter) => chapter.title)).toEqual(['البارت 1', 'البارت 2', 'البارت 3'])
    expect(texts(readTxtChapter(note, note.chapters[0]).blocks).at(-1)).toBe('البارت 2 بكرة إن شاء الله')
  })

  it('a list of the chapters in front is not one of them, with or without a word about the book under it', () => {
    const names = Array.from({ length: 12 }, (_, n) => `Chapter ${n + 1}: Night ${n + 1}`)
    const about = 'The boy lights the lamp because nobody else does. '.repeat(12)
    for (const [front, begins] of [[`The Lamp\n\n${names.join('\n')}\n\nSynopsis\n\n${about}\n\n`, true], [`${names.join('\n\n')}\n\n`, false], [`Volume 1\n${names.slice(0, 6).join('\n')}\nVolume 2\n${names.slice(6).join('\n')}\n\n${about}\n\n`, true]] as const) {
      const { chapters } = openTxt(Buffer.from(front + book(names)))
      expect(chapters.map((chapter) => chapter.title)).toEqual([...(begins ? [''] : []), ...names])
    }
    // Every one of them says its volume first: that number is not the one that counts.
    for (const of of [(n: number) => `Volume 1 Chapter ${n}: ${'Night after night '.repeat(n % 3)}`.trim(), (n: number) => `المجلد الأول - الفصل ${n}`, (n: number) => `Part 1: Chapter ${n}`]) {
      const long = Array.from({ length: 12 }, (_, n) => of(n + 1))
      expect(openTxt(Buffer.from(`${long.join('\n')}\n\n${book(long)}`)).chapters.map((chapter) => chapter.title)).toEqual(long)
    }
  })

  it('opens what an earlier version knew by another id, and says where that was', () => {
    // "البارت" was no heading up to 1.9.5: the novel was cut into parts of 18,000 letters.
    const long = Array.from({ length: 12 }, (_, n) => `البارت ${n + 1}\n\n${storyArabic(n + 1, 90).replace(/<[^>]+>/g, '')}\n\n`).join('')
    const opened = openTxt(Buffer.from(long))
    expect(opened.chapters).toHaveLength(12)
    const [first, second] = ['part-1', 'part-2'].map((id) => readTxtChapter(opened, txtChapter(opened, id)!))
    expect(texts(first.blocks)[0]).toBe('البارت 1')
    expect(texts(second.blocks).length).toBeGreaterThan(100)
    expect(txtChapter(opened, 'nothing')).toBeUndefined()
    const was = opened.chapters.map((chapter) => chapter.was)
    expect([was[0], new Set(was).size]).toEqual(['part-1', new Set(was.filter(Boolean)).size])
    // A file that was cut the same way says nothing.
    expect(openTxt(Buffer.from(book(['Chapter 1', 'Chapter 2']))).chapters.some((chapter) => 'was' in chapter)).toBe(false)
  })

  it('and an id of then is that very chapter, also where every volume begins with chapter 1', () => {
    const night = (volume: number): string => `Night ${volume} was quiet, and nobody came. `.repeat(20)
    // The first "Chapter 1" stood over nothing but another heading. Up to 1.9.5 it held the text under that one.
    const text = `Chapter 1\n\n✦ الفصل 9 ✦\n${night(0)}\n\n${[1, 2, 3].map((volume) => `Chapter 1\n\n${night(volume)}\n\nChapter 2\n\n${night(volume + 10)}\n\n`).join('')}`
    const opened = openTxt(Buffer.from(text))
    const first = opened.chapters.filter((chapter) => chapter.title === 'Chapter 1')
    const id = first[0].id.split('-')[0]
    expect(first.map((chapter) => chapter.id)).toEqual([`${id}-2`, `${id}-3`, `${id}-4`])
    expect([id, `${id}-2`, `${id}-4`].map((one) => /Night \d/.exec(texts(readTxtChapter(opened, txtChapter(opened, one)!).blocks).join(' '))?.[0])).toEqual(['Night 0', 'Night 1', 'Night 3'])
  })

  it('keeps the end of a book that has more chapters than any other', () => {
    const count = NOVEL_LIMITS.chaptersPerBook + 5
    const opened = openTxt(Buffer.from(Array.from({ length: count }, (_, n) => `Chapter ${n + 1}\n\n${`Night ${n + 1} was quiet, and nobody came. `.repeat(8)}\n\n`).join('')))
    expect(opened.chapters).toHaveLength(NOVEL_LIMITS.chaptersPerBook)
    expect(texts(readTxtChapter(opened, opened.chapters.at(-1)!).blocks).at(-1)).toContain(`Night ${count} was quiet`)
  })

  it('never cuts a sentence, wherever a line of it ends', () => {
    const prose = [
      'I was not proud of the part I played in that business, and told him so when he asked, but he only laughed and said that every man has something in his cupboard.',
      'She had the book I had lent her on the table, open at the same page as in the spring, and we both pretended not to see it while the tea was poured.',
      'It was the second act I remembered best, when the old king comes down among his people, as you will find it told in Chapter 12 of the first volume, and in part two of the other.',
      'For the greater part I believed him, and the prologue to the whole affair, which he told us at the door, was true to the last word. Part one of it I had seen myself.'
    ]
    const wrap = (text: string, width: number): string => text.split(' ').reduce<string[]>((lines, word) => { const line = `${lines[lines.length - 1]} ${word}`.trim(); if (line.length > width) lines.push(word); else lines[lines.length - 1] = line; return lines }, ['']).join('\n')
    const names = ['CHAPTER 1', 'CHAPTER 2', 'CHAPTER 3']
    for (let width = 50; width <= 90; width++) {
      const text = names.map((name, index) => `${name}\n\n${[0, 1, 2, 3].map((k) => wrap([...prose.slice((k + index) % 4), ...prose.slice(0, (k + index) % 4)].join(' '), width)).join('\n\n')}`).join('\n\n\n')
      expect([width, openTxt(Buffer.from(text)).chapters.map((chapter) => chapter.title)]).toEqual([width, names])
    }
    // A door is called like a chapter in Arabic.
    const door = book(['الفصل 1', 'الفصل 2'], true).replaceAll('.\n', '.\nالباب الثاني على اليمين كان مغلقا منذ سنوات طويلة\n')
    expect(openTxt(Buffer.from(door)).chapters.map((chapter) => chapter.title)).toEqual(['الفصل 1', 'الفصل 2'])
  })

  it('is quick on a file that was made to be slow', () => {
    const started = performance.now()
    openTxt(Buffer.from(`Chapter 1\n${' '.repeat(400_000)}x\n${'-'.repeat(400_000)}x\n${'\t '.repeat(200_000)}`))
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('does not take the contents page or a sentence for chapters', () => {
    const contents = 'Contents\n\nChapter 1\nChapter 2\nChapter 3\n\n'
    const text = contents + book(['Chapter 1', 'Chapter 2', 'Chapter 3']).replace('Paragraph 3 of chapter 2.', 'Part one of the plan was easy.\nالجزء الأكبر من الناس نام.\n12\nParagraph 3 of chapter 2.')
    const { chapters } = openTxt(Buffer.from(text))
    expect(chapters.map((chapter) => chapter.title)).toEqual(['Chapter 1', 'Chapter 2', 'Chapter 3'])
  })

  it('keeps the words before the first heading, and the place of chapters when the file grows', () => {
    const preface = `${'Some words before it all begins. '.repeat(30)}\n\n`
    const before = openTxt(Buffer.from(preface + book(['Chapter 1', 'Chapter 2'])))
    expect(before.chapters.map((chapter) => chapter.title)).toEqual(['', 'Chapter 1', 'Chapter 2'])
    const after = openTxt(Buffer.from(preface + book(['Chapter 1', 'Chapter 2', 'Chapter 3'])))
    expect(after.chapters.slice(0, 3).map((chapter) => chapter.id)).toEqual(before.chapters.map((chapter) => chapter.id))
  })

  it('cuts a long text without headings into even parts, at the end of a paragraph', () => {
    const opened = openTxt(Buffer.from(Array.from({ length: 900 }, (_, index) => `Line ${index}. The sea was calm that night, calmer than it had any right to be.`).join('\n')))
    expect(opened.chapters.length).toBeGreaterThan(2)
    const lengths = opened.chapters.map((chapter) => chapter.end - chapter.start)
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThan(1.8)
    expect(opened.chapters.map((chapter) => chapter.id)).toEqual(opened.chapters.map((_, index) => `part-${index + 1}`))
    const all = opened.chapters.flatMap((chapter) => texts(readTxtChapter(opened, chapter).blocks))
    expect(all).toHaveLength(900)
  })

  it('knows a paragraph on one line from one that is broken after every seventy letters', () => {
    const read = (text: string): string[] => { const opened = openTxt(Buffer.from(text)); return texts(readTxtChapter(opened, opened.chapters[0]).blocks) }
    expect(read('First line.\nSecond line.\n\n***\n\nThird line.')).toEqual(['First line.', 'Second line.', 'break', 'Third line.'])
    const wrapped = 'The sea was calm that night, calmer than it had any right to be, and\nnobody on the shore said a word about the ship that had come in from the\nwest without a light, because all of them had seen it and knew the name\nthat was painted on its side in white letters, half gone from the wea-\nther of forty years.\n\nSalem put out the lamp and went down the stairs, one step after the other, and\ncounted them as he always did.'
    expect(read(wrapped)).toHaveLength(2)
    expect(read(wrapped)[0]).toMatch(/be, and nobody on the shore .* from the weather of forty years\.$/)
    // The same without a blank line between them, only with the first line of each set in.
    for (const blanks of ['    ', '\t', '\u3000']) {
      const setIn = read(Array.from({ length: 4 }, () => wrapped.split('\n\n')).flat().map((paragraph) => blanks + paragraph).join('\n'))
      expect(setIn).toHaveLength(8)
      expect(setIn[1]).toMatch(/^Salem put out .* always did\.$/)
    }
    // Japanese and Chinese have no blanks between their words: none may stand where a line was broken.
    const lamp = '灯塔的灯在午夜之前就熄灭了，没有人爬上楼梯去重新点亮它，因为老守塔人那天夜里不在。少年摇了摇头，望着漆黑的海水，海浪声久久不停。'
    expect(read(Array.from({ length: 4 }, () => `　　${lamp.replace(/.{38}/gu, '$&\n')}`).join('\n'))).toEqual(Array(4).fill(lamp))
    // Many who write Arabic set no full stop: that is no line that was broken.
    const unstopped = ['نظر إلى البحر المظلم ولم يقل شيئًا', 'كانت المنارة قد انطفأت قبل ساعة ولم يصعد أحد ليشعلها', 'سأله العجوز وهو يجلس على حافة الرصيف الخشبي القديم في الميناء', 'هز الفتى رأسه ثم أدار وجهه نحو الريح', 'ومضت سفينة بعيدة لا يعرف أحد من أين جاءت ولا إلى أين تمضي في هذا الليل']
    expect(read(Array.from({ length: 6 }, () => unstopped).flat().join('\n'))).toHaveLength(30)
  })
})

describe('a series of books', () => {
  it('has a volume for each book, in order, with keys that stay when a book is added', async () => {
    const at = folder('Overlord')
    const volume = (n: number): BookOptions => ({ title: `Overlord ${n}`, pages: [1, 2].map((c) => ({ file: `c${c}.xhtml`, html: `<h1>C</h1>${story(c)}` })), contents: [['Chapter 1', 'c1.xhtml'], ['Chapter 2', 'c2.xhtml']] })
    for (const n of [10, 2]) put(at, `Overlord v${String(n).padStart(2, '0')}.epub`, volume(n))
    writeFileSync(join(at, 'readme.txt'), 'visit us '.repeat(500))
    writeFileSync(join(at, 'short.txt'), 'x')
    const before = await scanFolder(at)
    expect(before.chapters.map((chapter) => [chapter.number, chapter.label, splitNovelFile(chapter.file)!.name])).toEqual([[1, 'Chapter 1', 'Overlord v02.epub'], [2, 'Chapter 2', 'Overlord v02.epub'], [3, 'Chapter 1', 'Overlord v10.epub'], [4, 'Chapter 2', 'Overlord v10.epub']])
    expect(before.suggestedVolumeMap).toEqual([2, 2])
    expect(new Set(before.chapters.map((chapter) => chapter.key)).size).toBe(4)
    put(at, 'Overlord v03.epub', volume(3))
    const after = await scanFolder(at)
    expect(after.chapters).toHaveLength(6)
    const keyOf = (chapters: ScannedChapter[]) => Object.fromEntries(chapters.map((chapter) => [chapter.file, chapter.key]))
    expect(keyOf(after.chapters)).toMatchObject(keyOf(before.chapters))
  })

  it('keeps the numbers of a novel that counts through all its books', async () => {
    const at = folder('Long One')
    writeFileSync(join(at, 'الجزء الأول.txt'), [1, 2, 3].map((n) => `الفصل ${n}\n\n${storyArabic(n).replace(/<[^>]+>/g, '')}\n\n`).join(''))
    writeFileSync(join(at, 'الجزء الثاني.txt'), [5, 6].map((n) => `الفصل ${n}: عودة\n\n${storyArabic(n).replace(/<[^>]+>/g, '')}\n\n`).join(''))
    const scan = await scanFolder(at)
    expect(scan.chapters.map((chapter) => [chapter.number, chapter.label])).toEqual([[1, 'الفصل 1'], [2, 'الفصل 2'], [3, 'الفصل 3'], [5, 'الفصل 5: عودة'], [6, 'الفصل 6: عودة']])
    expect(scan.suggestedVolumeMap).toEqual([3, 2])
  })

  it('a novel that is in the library stays one, whatever is put beside its books', async () => {
    const at = folder('Overland')
    const book = (volume: number) => put(at, `Overland v0${volume}.epub`, { title: `Overland ${volume}`, pages: [{ file: 'a.xhtml', html: `<h1>Chapter 1</h1>${story(volume)}` }], contents: [['Chapter 1', 'a.xhtml']] })
    book(1); book(2)
    const before = await scanFolder(at)
    writeFileSync(join(at, 'Chapter 1.cbz'), makeZip([{ name: '1.png', data: makePng(3, 4) }]))
    book(3)
    const after = await scanFolder(at, [], true)
    expect(after.suggestedKind).toBe('novel')
    expect(after.chapters.map(({ key }) => key).slice(0, 2)).toEqual(before.chapters.map(({ key }) => key))
    expect(after.chapters).toHaveLength(3)
    // Its books are gone, and only the comic is left: that is not the novel.
    for (const volume of [1, 2, 3]) rmSync(join(at, `Overland v0${volume}.epub`))
    expect((await scanFolder(at, [], true)).chapters).toEqual([])
    expect((await scanFolder(at)).chapters).toHaveLength(1)
  })
  /** Sentences of its own for each book, always the same ones. */
  const prose = (book: string, chapter: number): string[] => {
    const words = 'the lamp harbour boy keeper night water rope salt bread window letter stairs ship nobody somebody quiet slow old white went came stood asked said knew wrote closed opened under over beside before after'.split(' ')
    let seed = [...book].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 65521, chapter * 97 + 7)
    const next = (): string => { seed = (seed * 75 + 74) % 65537; return words[seed % words.length] }
    return Array.from({ length: 14 }, () => { const line = Array.from({ length: 12 }, next).join(' '); return `${line[0].toUpperCase()}${line.slice(1)}.` })
  }
  const asText = (book: string, count: number): string => Array.from({ length: count }, (_, n) => `Chapter ${n + 1}\n\n${prose(book, n + 1).join('\n\n')}\n\n`).join('')

  it('a book that lies there twice is read once', async () => {
    const epub = (at: string, name: string, book: string, count = 4): void => put(at, name, {
      title: 'T', pages: Array.from({ length: count }, (_, n) => ({ file: `c${n + 1}.xhtml`, html: `<h1>Chapter ${n + 1}</h1>${prose(book, n + 1).map((line) => `<p>${line}</p>`).join('')}` })), contents: Array.from({ length: count }, (_, n) => [`Chapter ${n + 1}`, `c${n + 1}.xhtml`])
    })
    const says = async (at: string) => { const { chapters, skipped, suggestedVolumeMap } = await scanFolder(at); return { files: [...new Set(chapters.map(({ file }) => splitNovelFile(file)!.name))], count: chapters.length, skipped, volumes: suggestedVolumeMap } }

    // A second download of it, and a longer edition of another day.
    const twice = folder()
    writeFileSync(join(twice, 'Storm Bell.txt'), asText('bell', 6))
    writeFileSync(join(twice, 'Storm Bell (1).txt'), asText('bell', 6))
    expect(await says(twice)).toEqual({ files: ['Storm Bell.txt'], count: 6, skipped: ['Storm Bell (1).txt'], volumes: null })
    writeFileSync(join(twice, 'Storm Bell c9.txt'), asText('bell', 9))
    expect(await says(twice)).toEqual({ files: ['Storm Bell c9.txt'], count: 9, skipped: ['Storm Bell (1).txt', 'Storm Bell.txt'], volumes: null })

    // As a library gives it, in several formats: the EPUB has its pictures and its italics.
    const formats = folder()
    for (const n of [1, 2]) { epub(formats, `Lamp v0${n}.epub`, `lamp ${n}`); writeFileSync(join(formats, `Lamp v0${n}.txt`), asText(`lamp ${n}`, 4)) }
    expect(await says(formats)).toEqual({ files: ['Lamp v01.epub', 'Lamp v02.epub'], count: 8, skipped: ['Lamp v01.txt', 'Lamp v02.txt'], volumes: [4, 4] })
    // The same under other names, and one that cannot be opened is no reason to leave out the other.
    renameSync(join(formats, 'Lamp v01.txt'), join(formats, 'lamp volume 1 (text).txt'))
    writeFileSync(join(formats, 'Lamp v02.epub'), 'damaged')
    expect(await says(formats)).toEqual({ files: ['Lamp v01.epub', 'Lamp v02.txt'], count: 8, skipped: ['Lamp v02.epub', 'lamp volume 1 (text).txt'], volumes: [4, 4] })
    // A sample with two chapters is not the book.
    const sample = folder()
    epub(sample, 'Sea.epub', 'sea', 2)
    writeFileSync(join(sample, 'Sea.txt'), asText('sea', 40))
    expect(await says(sample)).toMatchObject({ files: ['Sea.txt'], count: 40, skipped: ['Sea.epub'] })
    // The edition of today goes further than the EPUB of last month, under its name or another one.
    for (const today of ['Bell.txt', 'Bell (updated).txt']) {
      const further = folder()
      epub(further, 'Bell.epub', 'bell', 12)
      writeFileSync(join(further, today), asText('bell', 14))
      expect(await says(further)).toMatchObject({ files: [today], count: 14, skipped: ['Bell.epub'] })
    }
    const named = folder()
    writeFileSync(join(named, 'Storm Bell - Somebody.txt'), asText('bell', 7))
    writeFileSync(join(named, 'Storm Bell (updated).txt'), asText('bell', 9))
    expect(await says(named)).toMatchObject({ files: ['Storm Bell (updated).txt'], count: 9, skipped: ['Storm Bell - Somebody.txt'] })
  })
  it('and the place goes along to the longer edition, which their texts told is the same book', async () => {
    const at = folder()
    writeFileSync(join(at, 'Storm Bell - Somebody.txt'), asText('bell', 12))
    const before = (await scanFolder(at)).chapters
    writeFileSync(join(at, 'Storm Bell.txt'), asText('bell', 15))
    const { chapters } = await scanFolder(at)
    const now = keepChapterKeys(before, chapters, at)
    expect(now.map(({ key }) => key).slice(0, 12)).toEqual(before.map(({ key }) => key))
    expect([now.length, now.some((chapter) => 'alsoIn' in chapter)]).toEqual([15, false])
  })
  it('but books that only count their chapters alike are not one', async () => {
    const at = folder()
    for (const name of ['Lamp Keeper', 'Lamp Keeper - The Harbour', 'Lamp Keeper (another translator)']) writeFileSync(join(at, `${name}.txt`), asText(name, 4))
    const { chapters, skipped } = await scanFolder(at)
    expect([chapters.length, skipped]).toEqual([12, undefined])
  })
  it('and one that was left out is no reason to look at the folder again', async () => {
    const at = folder()
    writeFileSync(join(at, 'Sea.txt'), asText('sea', 6))
    writeFileSync(join(at, 'Sea (1).txt'), asText('sea', 6))
    const { chapters } = await scanFolder(at)
    const work = { rootPath: at, chapters: chapters.map((chapter) => ({ ...chapter, variants: [] })) }
    expect(await holdsOthers(work)).toBe(false)
    // Another file under that name is one.
    writeFileSync(join(at, 'Sea (1).txt'), asText('another sea', 7))
    expect(await holdsOthers(work)).toBe(true)
  })
  it('beside comics a novel is named, not mixed in', async () => {
    const at = folder('Both')
    writeFileSync(join(at, 'Chapter 1.cbz'), makeZip([{ name: '1.png', data: makePng(20, 30) }]))
    put(at, 'The Novel.epub', { title: 'N', pages: [{ file: 'a.xhtml', html: story(1) }] })
    const scan = await scanFolder(at)
    expect(scan.chapters.map((chapter) => chapter.kind)).toEqual(['zip'])
    expect(scan.skipped).toEqual(['The Novel.epub'])
  })
})

describe('a text file for each chapter', () => {
  const words = 'كلام القصة هنا. '
  const lay = (name: string, files: Record<string, number>): string => {
    const at = join(dir, name)
    mkdirSync(at)
    for (const [file, times] of Object.entries(files)) writeFileSync(join(at, file), words.repeat(times))
    return at
  }
  const says = async (folder: string) => { const scan = await scanFolder(folder); return { chapters: scan.chapters.map((chapter) => `${chapter.number} ${chapter.label}`), volumes: scan.suggestedVolumeMap, left: scan.skipped } }

  it('is a novel without volumes, however short the chapters are', async () => {
    expect(await says(lay('Short ones', { 'Chapter 1.txt': 20, 'Chapter 2.txt': 30, 'Chapter 10.txt': 40, 'readme.txt': 5 }))).toEqual({ chapters: ['1 Chapter 1', '2 Chapter 2', '10 Chapter 10'], volumes: null, left: undefined })
    expect(await says(lay('My Novel', { 'My Novel - Chapter 1 - Storm.txt': 200, 'My Novel - Chapter 2.txt': 200, '03.txt': 200 }))).toEqual({ chapters: ['1 Chapter 1 - Storm', '2 Chapter 2', '3 Chapter 3'], volumes: null, left: undefined })
  })

  it('in Arabic too, with the prologue in front', async () => {
    expect(await says(lay('طريق', { 'الفصل ٢.txt': 200, 'الفصل ١.txt': 20, 'المقدمة.txt': 20, 'الفصل الثالث.txt': 200 }))).toEqual({ chapters: ['0.01 المقدمة', '1 الفصل 1', '2 الفصل 2', '3 الفصل الثالث'], volumes: null, left: undefined })
  })

  it('and with the word for it that is usual in the Gulf', async () => {
    const words = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر']
    expect((await says(lay('ظل القصر', Object.fromEntries(words.map((word) => [`البارت ${word}.txt`, 200]))))).chapters).toEqual(words.map((word, index) => `${index + 1} البارت ${word}`))
  })

  it('leaves nothing out without a word', async () => {
    expect((await says(lay('With a scrap', { 'Overlord v01.txt': 300, 'Overlord v02.txt': 300, 'something.txt': 5 }))).left).toEqual(['something.txt'])
    // Short texts are all there is: then they are the book.
    expect((await says(lay('Poems', { 'Sea.txt': 5, 'Sky.txt': 5 }))).chapters).toEqual(['1 Sea', '2 Sky'])
  })
})
