import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { chapterText, findText, hiddenNames, picturesIn } from '../src/main/sources/novel-text'
import { byTag, findAll, parseHtml } from '../src/main/sources/html-tree'
import { readNovelText, SiteTexts } from '../src/main/novel/site-texts'
import type { NovelText } from '../src/shared/novel'
import { SLOW, took } from './slow'

/* Every sentence here is made up for the test. */
const read = (body: string, head = '', title = 'Chapter 1'): NovelText | null => {
  const html = `<html><head>${head}</head><body><div id="text">${body}</div></body></html>`
  return chapterText(html, findAll(parseHtml(html), (element) => element.attrs.id === 'text')[0], title, { url: 'https://site.test/', isNotice: (line) => /site\.test/.test(line) })
}
const lines = (text: NovelText | null) => text?.blocks.map((block) => ('t' in block ? `${block.k}: ${block.t}` : block.k))

describe('the text of a chapter', () => {
  it('becomes plain paragraphs, with bold and italic kept', () => {
    const text = read('<p>The <b>red</b> kite <i>rose <b>high</b></i>.</p><p>&quot;Look&quot;,&nbsp;he said.<br>She did.</p>')
    expect(text?.blocks).toEqual([
      { k: 'p', t: 'The red kite rose high.', m: [[4, 7, 'b'], [13, 22, 'i'], [18, 22, 'b']] },
      { k: 'p', t: '"Look", he said.' }, { k: 'p', t: 'She did.' }
    ])
  })
  it('has one space where two pieces meet, and one mark over pieces that follow each other', () => {
    const text = read('<p> <i> A </i> <i> red </i>kite <b> <i>rose </i> </b> <i>high</i> .</p><p> <b>It</b><b> fell</b> .</p>')
    expect(text?.blocks).toEqual([
      { k: 'p', t: 'A red kite rose high .', m: [[0, 6, 'i'], [11, 16, 'b'], [11, 20, 'i']] },
      { k: 'p', t: 'It fell .', m: [[0, 7, 'b']] }
    ])
  })
  it('keeps headings, quotes, pauses and illustrations', () => {
    const text = read('<h2>Part one</h2><p>A door.</p><p>***</p><hr><blockquote><p>A letter.</p></blockquote><p><img src="/pictures/door.jpg" width="600" height="800" alt="A door"></p><img class="emoji" src="/e.png"><p>• • •</p>')
    expect(lines(text)).toEqual(['h: Part one', 'p: A door.', 'break', 'quote: A letter.', 'img'])
    expect(picturesIn(text!)).toEqual(['https://site.test/pictures/door.jpg'])
  })
  it('knows a pause that is drawn with lines and flowers, and no other line of signs', () => {
    for (const drawn of ['─────────', 'ــــــــــ', '✧ ✦ ✧ ✦', '♡ ─┄── ♡ ─┄──', '❝ ── ✧ ── ❞', '˚₊· ➳❥ ⋆ ˚｡⋆', '୨୧ ───── ୨୧', '. . . * * * . . .', '❈', '◆', '━━O━O━━', '᯽᯽᯽᯽', '── ✧･ ｡ﾟ✶ ･ﾟ✧ ──', '**', '.']) expect(lines(read(`<p>One.</p><p>${drawn}</p><p>Two.</p>`)), drawn).toEqual(['p: One.', 'break', 'p: Two.'])
    // Silence, a tune, a word that was blacked out: those are told.
    for (const said of ['“……”', '"...!"', '♪♪♪', '【■■】', '؟؟؟', '*', '— أ —']) expect(lines(read(`<p>One.</p><p>${said}</p><p>Two.</p>`)), said).toEqual(['p: One.', `p: ${said}`, 'p: Two.'])
  })
  it('is no title, whatever its uploader has set as one', () => {
    const sentence = 'The kite rose over the roofs, and nobody in the street looked up. '
    // Larkspur: 16,855 letters in one <h2>, without a line break.
    const whole = read(`<h2>${sentence.repeat(250)}</h2>`)!
    expect(new Set(whole.blocks.map(({ k }) => k))).toEqual(new Set(['p']))
    expect(whole.blocks.length).toBeGreaterThan(30)
    expect(whole.blocks.every((block) => 't' in block && block.t.length < 700 && block.t.endsWith('up.'))).toBe(true)
    expect(whole.blocks.map((block) => ('t' in block ? block.t : '')).join(' ')).toBe(sentence.repeat(250).trim())
    // With line breaks in it, and with every line as one.
    expect(lines(read(`<h2>${sentence}<br>${sentence.repeat(3)}<br>She did.<br>The end.</h2>`))).toEqual([sentence, sentence.repeat(3), 'She did.', 'The end.'].map((line) => `p: ${line.trim()}`))
    expect(lines(read(`<h3>Part one</h3>${Array.from({ length: 12 }, (_, n) => `<h3>Line ${n}.</h3>`).join('')}`))).toEqual(['h: Part one', ...Array.from({ length: 12 }, (_, n) => `p: Line ${n}.`)])
    expect(lines(read('<h2>Part one<br>The kite</h2><p>One.</p>'))).toEqual(['h: Part one', 'h: The kite', 'p: One.'])
  })
  it('that is one endless line is cut at the ends of its sentences, but no long paragraph among others', () => {
    const arabic = 'نظر الفتى إلى البحر المظلم ولم يقل شيئا. «ألن تعود إلى البيت؟ لقد تأخر الوقت.» سأله العجوز وهو يبتسم! '
    const blocks = read(`<p>${arabic.repeat(90)}</p>`)!.blocks
    expect(blocks.length).toBeGreaterThan(12)
    for (const block of blocks) expect('t' in block && (block.t.match(/«/g)?.length === block.t.match(/»/g)?.length)).toBe(true)
    const long = 'He thought of the sea and of the boats. '.repeat(120)
    expect(read(`<p>${long}</p>${`<p>${'She did not. '.repeat(20)}</p>`.repeat(20)}`)!.blocks).toHaveLength(21)
    // Bold stays where it was.
    const bold = read(`<p>${'One two three. '.repeat(400)}<b>Four</b> five. ${'Six seven. '.repeat(50)}</p>`)!.blocks.flatMap((block) => ('m' in block ? block.m!.map(([from, to]) => block.t.slice(from, to)) : []))
    expect(bold).toEqual(['Four'])
  })
  it('does not begin with the line under its name', () => {
    expect(lines(read('<p>Chapter 1</p><p>*****</p><p>The kite rose.</p>'))).toEqual(['p: The kite rose.'])
  })
  it('has no scripts, adverts, buttons, comments or lines of the site about itself', () => {
    const text = read('<script>steal()</script><p>One.</p><div class="ads-box"><p>Buy a boat</p></div><ins class="adsbygoogle">Ad</ins><p>Read this on site.test for free!</p><div id="comments"><p>First!</p></div><form><button>Send</button></form><p onclick="x()">Two.</p><iframe src="https://evil.test"></iframe>')
    expect(lines(text)).toEqual(['p: One.', 'p: Two.'])
    expect(JSON.stringify(text)).not.toMatch(/<|steal|evil/)
  })
  it('reads right to left when its letters do', () => {
    expect(read('<p>كان البحر هادئًا في ذلك الصباح.</p>')).toMatchObject({ dir: 'rtl', lang: 'ar' })
    expect(read('<p>The sea was calm.</p>')).toMatchObject({ dir: 'ltr' })
  })
  it('does not say the title twice, and is null without any text', () => {
    expect(lines(read('<p>The Kite</p><p>It rose.</p>', '', 'Chapter 1: The Kite'))).toEqual(['p: It rose.'])
    expect(read('<p> </p><script>1</script>')).toBeNull()
  })
  it('leaves out a picture written in the text that is far too large', () => {
    const header = new Uint8Array(24)
    header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    new DataView(header.buffer).setUint32(16, 60_000)
    new DataView(header.buffer).setUint32(20, 60_000)
    const src = `data:image/png;base64,${Buffer.from(header).toString('base64')}`
    expect(read(`<p>One.</p><p><img src="${src}"></p>`)?.blocks.some((block) => block.k === 'img')).toBe(false)
  })
})

describe('sentences that only a program sees', () => {
  const decoys = '<p>One.</p><p class="xq7">Stolen from us.</p><p>Two <span class="zz">copied</span>words.</p><p style="position:absolute;left:-9999px">Hidden.</p><p hidden>Also.</p><p>Three.</p>'
  it('are left out, however the page hides them', () => {
    const style = '<style>.xq7,.other{height:0.1px;overflow:hidden;position:fixed;opacity:0;text-indent:-99999px;bottom:-99999px}\n p .zz { font-size : 0 } </style>'
    expect(lines(read(decoys, style))).toEqual(['p: One.', 'p: Two words.', 'p: Three.'])
  })
  it('are found by their rules, not by rules about printing, small windows or the mouse', () => {
    const names = hiddenNames('<style>/* .a{display:none} */ .b{display:none!important} #c .d{visibility:hidden} .e:hover{opacity:0} @media print{.f{display:none}} .g{opacity:0.5} .h{height:0;overflow:hidden} .i{height:0} .j{clip-path:inset(50%)}</style><style media="print">.k{display:none}</style>')
    expect([...names.classes].sort()).toEqual(['b', 'd', 'h', 'j'])
  })
  it('a page of styles that never end is read in no time', async () => {
    const read = () => { hiddenNames('<style media="screen">'.repeat(12_000)); hiddenNames(`<style>${'/* .a{'.repeat(40_000)}</style>`) }
    expect(await took(read)).toBeLessThan(500 * SLOW)
  })
  it('a rule that would hide nearly everything is about something else', () => {
    const style = '<style>.fade{opacity:0}</style>'
    expect(lines(read('<div class="fade"><p>One long sentence.</p><p>Two.</p></div><p>Hi.</p>', style))).toHaveLength(3)
  })
  it('a long notice that is put between the lines again and again is left out, a refrain stays', () => {
    const notice = (code: string) => `<blockquote>This work belongs to its translators. If you read it anywhere else, it was taken without their leave (${code}).</blockquote>`
    const long = (name: string) => `<p>${name} ${'went on along the shore until the lights of the town were small behind her. '.repeat(3)}</p>`
    const text = lines(read(`${long('Ana')}${notice('a81')}<p>Row, row.</p>${long('Bea')}${notice('x02')}<p>Row, row.</p>${long('Cleo')}${notice('77q')}<p>Row, row.</p>`))
    expect(text?.map((line) => line.slice(0, 9))).toEqual(['p: Ana we', 'p: Row, r', 'p: Bea we', 'p: Row, r', 'p: Cleo w', 'p: Row, r'])
    // Nearly all of a chapter is never a notice.
    expect(lines(read(`<p>One.</p>${notice('a')}${notice('b')}${notice('c')}`))).toHaveLength(4)
  })
  it('zero-width letters inside words are taken out', () => {
    expect(lines(read('<p>K\u200bi\u2060te \u202eflew\u202c.</p>'))).toEqual(['p: Kite flew.'])
  })
})

describe('finding the text of an unknown page', () => {
  const story = Array.from({ length: 12 }, (_, index) => `<p>Sentence number ${index} tells of a kite that rose above the harbour and did not come down again.</p>`).join('')
  it('takes the box with the most running text, not a menu or the comments', () => {
    const html = `<nav>${'<a href="/x">Menu entry with words</a>'.repeat(60)}</nav><div class="wrap"><div class="body">${story}</div><div class="comments">${'<p>I liked it very much, thank you for the chapter, see you next week.</p>'.repeat(40)}</div></div>`
    expect(byTag(findText(html)!, 'p')).toHaveLength(12)
  })
  it('also in an element the site made up', () => expect(byTag(findText(`<div class="reading"><story-fold class="x1">${story}</story-fold><script>${'x'.repeat(9000)}</script></div>`)!, 'p')).toHaveLength(12))
  it('finds nothing on a page of pictures', () => {
    expect(findText(`<div>${'<p><img src="/1.jpg"></p>'.repeat(20)}</div><p>Next chapter</p>`)).toBeNull()
  })
})

describe('texts kept on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'manga-shelf-texts-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const text = (words: string): NovelText => ({ title: 'T', blocks: [{ k: 'p', t: words, m: [[0, 1, 'b']] }, { k: 'break' }], lang: null, dir: 'ltr' })

  it('open again without the site, and nothing of the address is in a file name', async () => {
    const texts = new SiteTexts(dir)
    await texts.keep('https://site.test/a?x=../../b', text('Hello.'))
    expect(await new SiteTexts(dir).get('https://site.test/a?x=../../b')).toEqual(text('Hello.'))
    expect(await texts.get('https://site.test/other')).toBeNull()
    expect(readdirSync(join(dir, 'read')).every((name) => /^[0-9a-f]{40}\.json$/.test(name))).toBe(true)
  })
  it('forgets the ones read longest ago, never the downloaded ones', async () => {
    const texts = new SiteTexts(join(dir, 'small'), { readBytes: 3000 })
    await texts.pin('https://site.test/saved', text('Saved.'))
    for (let index = 0; index < 12; index++) { await texts.keep(`https://site.test/${index}`, text('x'.repeat(500))); await new Promise((done) => setTimeout(done, 5)) }
    expect(await texts.get('https://site.test/0')).toBeNull()
    expect(await texts.get('https://site.test/11')).not.toBeNull()
    expect(await texts.isSaved('https://site.test/saved')).toBe(true)
    expect(await texts.isSaved('https://site.test/11')).toBe(false)
    expect(await texts.get('https://site.test/saved')).toEqual(text('Saved.'))
  })
  it('are no giant titles any more when an earlier version kept them as one', () => {
    const kept = readNovelText({ title: 'Chapter 1', lang: null, dir: 'ltr', blocks: [{ k: 'h', t: 'The kite rose over the roofs. '.repeat(300).trim() }] })!
    expect(kept.blocks.length).toBeGreaterThan(10)
    expect(kept.blocks.every(({ k }) => k === 'p')).toBe(true)
  })
  it('takes nothing on trust from a changed file', async () => {
    expect(readNovelText({ title: 'T', blocks: [{ k: 'p', t: 'a' }, { k: 'script', t: 'b' }] })).toBeNull()
    expect(readNovelText({ title: 'T', blocks: [{ k: 'img', src: 'https://evil.test/x.png' }] })).toBeNull()
    expect(readNovelText({ title: 'T', blocks: [{ k: 'p', t: 'abc', m: [[0, 9, 'b'], [0, 2, 'x'], [1, 2, 'i']] }] })?.blocks).toEqual([{ k: 'p', t: 'abc', m: [[1, 2, 'i']] }])
    const texts = new SiteTexts(dir)
    await texts.keep('https://site.test/broken', text('x'))
    for (const name of readdirSync(join(dir, 'read'))) writeFileSync(join(dir, 'read', name), '{"half')
    expect(await texts.get('https://site.test/broken')).toBeNull()
  })
})
