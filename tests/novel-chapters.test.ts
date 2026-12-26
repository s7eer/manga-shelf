/** Chapters of novels, on a site that has comics beside them and says in the data of its pages which is which. No network. */
import { describe, expect, it } from 'vitest'
import { readNovelText } from '../src/main/novel/site-texts'
import { AddedSiteConnector } from '../src/main/sources/added-site'
import { withoutCalls } from '../src/main/sources/novel-calls'
import { besidesNumber, novelName } from '../src/main/sources/novel-names'
import { SourceService } from '../src/main/sources/service'
import { groupDownloads } from '../src/renderer/src/components/source-download-groups'
import type { NovelBlock, NovelText } from '../src/shared/novel'
import type { SourceDownloadJobState } from '../src/shared/sources'
import { jpeg } from './picture-bytes'
import { SLOW, took } from './slow'

/* The site, and every name, title and sentence in here, is made up. */

const BASE = 'https://lotus.example', ID = 'custom:lotus.example'
const WORK = `${BASE}/series/silver-road`

/** A string the way the site writes it into its pages. */
const written = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/</g, '\\x3C')}"`

interface Said { number?: number | null; title?: string | null; novel?: boolean; locked?: boolean; open?: boolean; guarded?: boolean; text?: string | null }
/** A chapter's page: the reader the server drew, and the data it was drawn from. */
const chapterPage = ({ number = 7, title = '', novel = true, locked = false, open = !locked, guarded = false, text = '<p>قال الرجل شيئًا.</p>' }: Said = {}, drawn = text): string => `<html dir="rtl"><head><style id="theme">.hidden-now{display:none}</style></head><body>
  <header><a href="/">مانجا اللوتس</a></header><main><article><h1>Silver Road الفصل ${number}</h1><section class="hidden" itemProp="articleBody"><p>مقتطف للبحث.</p></section>
  ${drawn && novel ? `<section itemProp="articleBody"><div class="mb-3"><button type="button">إعدادات القراءة</button></div><div><div class="novel-reader-content prose select-none" dir="rtl" style="background-color:#1a1a1a;text-indent:0">${drawn}</div></div></section>` : ''}
  <section aria-label="end"><p>نهاية الفصل</p><p>كيف كان هذا الفصل؟</p></section></article></main>
  <script>$_TSR.router=($R=>$R[0]={matches:$R[1]=[$R[53]={i:"x",l:$R[54]={data:$R[55]={mangaslug:"silver-road",chapterslug:"chapter-${number}",status:200,chapter:$R[56]={id:149420,slug:"chapter-${number}",number:${number},title:${title === null ? 'null' : written(title)},createdAt:"2026-12-24T12:50:59.847Z",featuredImage:null,price:${locked ? 50 : 0},unlockAt:null,isNovel:!${novel ? 0 : 1},isLocked:!${locked ? 0 : 1},isAccessible:!${open ? 0 : 1},isPurchased:!1,isLockedByCoins:!${locked ? 0 : 1},seriesSlug:"silver-road",team:$R[57]={id:50,name:"Team",bio:""},nextChapter:null,previousChapter:$R[58]={slug:"chapter-6",number:6,title:"سابق"},publicContentHtml:${text === null || !novel ? 'null' : written(text)},publicImages:$R[59]=[],previewText:"…",requiresProtectedFetch:!${guarded || locked ? 0 : 1}},readerImages:$R[60]=[],lockedChapter:null}}}]})($R["tsr"])</script></body></html>`

const workPage = (novel: boolean, chapters: { number: number; title: string | null }[]): string => `<html><body><script>$_TSR.router=($R=>$R[0]={l:$R[53]={data:$R[54]={slug:"silver-road",post:$R[55]={id:2228,slug:"silver-road",postTitle:"Silver Road",postContent:"\\x3Cp>قصة عن طريق.\\x3C/p>",isNovel:!${novel ? 0 : 1},featuredImage:"https://storage.lotus.example/a.webp",seriesType:"NOVEL",seriesStatus:"COMPLETED",genres:$R[56]=[$R[57]={id:16,name:"خيال",color:""}],author:""},initialChapters:$R[77]=[${chapters.map(({ number, title }, index) => `$R[${78 + index}]={id:${9000 + number},slug:"chapter-${number}",number:${number},title:${title === null ? 'null' : written(title)},chapterStatus:"PUBLIC",featuredImage:null,createdAt:"2026-01-0${number}T00:00:00.000Z",isLocked:!1,price:0}`).join(',')}]}}})</script></body></html>`

const site = (answer: (url: URL) => string | null) => new AddedSiteConnector({
  id: ID, name: 'Lotus — مانجا اللوتس', baseUrl: BASE, language: 'ar', recipe: { render: [], works: 'series/*', list: '/series?page={n}', search: null, alsoNovels: true }
}, { fetch: async (url) => { const body = answer(new URL(url)); return new Response(body ?? '', { status: body === null ? 404 : 200 }) }, minIntervalMs: 0, backoffMs: 0, maxRetries: 0 })
const read = (said: Said, drawn?: string): Promise<NovelText> => site(() => chapterPage(said, drawn)).novelChapter(`${WORK}/chapter-${said.number ?? 7}`)
const lines = (blocks: NovelBlock[]): string[] => blocks.map((block) => ('t' in block ? `${block.k === 'p' ? '' : `${block.k}: `}${block.t}` : block.k))

describe('the name of a chapter', () => {
  it.each([
    [100, '', 'الفصل 100'], [100, null, 'الفصل 100'], [100, 'Chapter 100', 'الفصل 100'], [99, 'Chapter_099', 'الفصل 99'], [10, 'Ch-010', 'الفصل 10'], [16, 'Ch16', 'الفصل 16'],
    [11, '11الفصل', 'الفصل 11'], [100, 'الفصل 100 (Ch-100)', 'الفصل 100'], [123, '123 - 123', 'الفصل 123'], [3, '3 - 5', 'الفصل 3: 5'], [20, 'الفصل 20.', 'الفصل 20'], [12, 'الفصل ١٢', 'الفصل 12'],
    [100, '100 - الجسر (3)', 'الفصل 100: الجسر (3)'], [60, '60. الغريب.', 'الفصل 60: الغريب.'], [4, 'الفصل 4: بيت الريح', 'الفصل 4: بيت الريح'], [141, 'chapter141 - الفصل الخاص 7', 'الفصل 141: الفصل الخاص 7'],
    [4, 'الفصل الرابـــع', 'الفصل 4'], [11, 'الفصل الحــــادي عـــــشر  ', 'الفصل 11'], [235, '235 - الفصل مئتان وخمسة وثلاثون.', 'الفصل 235'], [5, 'الفصل الخامس: خطوة أولى', 'الفصل 5: خطوة أولى'],
    [90, 'الفصل الجانبي الثالث', 'الفصل 90: الفصل الجانبي الثالث'], [10, '10 أيام', 'الفصل 10: 10 أيام'], [7, 'بيتُ الريحِ', 'الفصل 7: بيتُ الريحِ'],
    [0, 'مقدمة', 'مقدمة'], [0, '', 'الفصل 0'], [null, 'قصة جانبية', 'قصة جانبية'], [null, null, 'فصل خاص']
  ])('%s, "%s"', (number, title, name) => expect(novelName(number, title)).toBe(name))
  it('says what a line has besides the number, or that it is not about it', () => {
    expect(besidesNumber('¹⁴¹', 141)).toBe('')
    expect(besidesNumber('.20', 20)).toBe('')
    expect(besidesNumber('🌸الفصل الخامس و التسعون 🌸', 95)).toBe('')
    expect(besidesNumber('الفصل الحادي والستون (61)', 61)).toBe('')
    expect(besidesNumber('الفصل 123 أمنية', 123)).toBe('أمنية')
    expect(besidesNumber('الفصل 12', 1)).toBeNull()
    expect(besidesNumber('12.5 - الجسر', 12)).toBeNull()
    expect(besidesNumber('مشى الرجل.', 1)).toBeNull()
  })
  it('a long list is named in no time', async () => {
    const name = () => { for (let number = 1; number <= 3000; number++) novelName(number, number % 2 ? `${number} - الجسر` : 'الفصل الخامس والعشرون: الجسر') }
    expect(await took(name)).toBeLessThan(1000 * SLOW)
  })
})

describe('a work', () => {
  it('says on its page that it is a novel, with its chapters named like those of one', async () => {
    const chapters = [{ number: 3, title: '3 - الجسر' }, { number: 2, title: 'Chapter 2' }, { number: 1, title: null }]
    const novel = await site(() => workPage(true, chapters)).details(WORK)
    expect(novel).toMatchObject({ kind: 'novel', title: 'Silver Road', status: 'completed', latestChapter: 'الفصل 3: الجسر' })
    expect(novel.chapters.map((chapter) => [chapter.title, chapter.number, chapter.url])).toEqual([['الفصل 3: الجسر', 3, `${WORK}/chapter-3`], ['الفصل 2', 2, `${WORK}/chapter-2`], ['الفصل 1', 1, `${WORK}/chapter-1`]])
    // The word of the uploader says NOVEL here too; the site's own mark does not.
    expect((await site(() => workPage(false, chapters)).details(WORK)).kind).toBeUndefined()
    expect((await site(() => workPage(false, chapters).replace('seriesType:"NOVEL"', 'seriesType:"MANHWA"')).details(WORK)).kind).toBe('manhwa')
  })
})

describe('the text of a chapter', () => {
  it('has its name once, its pauses, and nothing of the page around it', async () => {
    const text = await read({
      number: 100, title: '100 - الجسر (3)',
      text: '<h1>100 - الجسر (3)</h1><p dir="rtl">عاد الرجل إلى <b>الجسر</b>.<br />“من هناك؟”</p>\n<p>&nbsp;</p>\n<div>\n<p dir="ltr">***</p>\n</div>\n<p dir="rtl">لم يجبه أحد.</p><p>─────────────</p><p>ثم مشى.</p>'
    })
    expect(text).toEqual({
      title: 'الفصل 100: الجسر (3)', lang: 'ar', dir: 'rtl',
      blocks: [{ k: 'p', t: 'عاد الرجل إلى الجسر.', m: [[14, 19, 'b']] }, { k: 'p', t: '“من هناك؟”' }, { k: 'break' }, { k: 'p', t: 'لم يجبه أحد.' }, { k: 'break' }, { k: 'p', t: 'ثم مشى.' }]
    })
  })
  it('without the numbers and ornaments on top, in digits, small ones or words', async () => {
    const opening = async (number: number, ...top: string[]) => lines((await read({ number, text: `${top.map((line) => `<p>${line}</p>`).join('')}<p>كان البحر هادئًا.</p>` })).blocks)
    expect(await opening(95, '─────────', '🌸الفصل الخامس و التسعون 🌸', '─────────')).toEqual(['كان البحر هادئًا.'])
    expect(await opening(141, '&nbsp;', '¹⁴¹')).toEqual(['كان البحر هادئًا.'])
    expect(await opening(11, '11', 'الفصل 11')).toEqual(['كان البحر هادئًا.'])
    // The original counts a little differently.
    expect(await opening(109, '106', '¹⁰⁶')).toEqual(['كان البحر هادئًا.'])
    // Nobody says it is a name: a year, a short word.
    expect(await opening(7, '1950.')).toEqual(['1950.', 'كان البحر هادئًا.'])
    expect(await opening(7, '“……”')).toEqual(['“……”', 'كان البحر هادئًا.'])
  })
  it('with a name only the text knows as its heading', async () => {
    const text = await read({ number: 4, text: '<p>الفصل 4: بيت الريح</p><p>بيت الريح</p><p>***</p><p>كان الباب مفتوحًا.</p>' })
    expect(text.title).toBe('الفصل 4')
    expect(lines(text.blocks)).toEqual(['h: الفصل 4: بيت الريح', 'كان الباب مفتوحًا.'])
    expect(lines((await read({ number: 0, text: '<p>⟡ المقدمة ⟡</p><p>كان الباب مفتوحًا.</p>' })).blocks)).toEqual(['h: ⟡ المقدمة ⟡', 'كان الباب مفتوحًا.'])
    // A whole paragraph that is set as a heading for its looks is a paragraph.
    const long = 'في تلك الليلة عاد الرجل إلى المدينة التي تركها قبل سنين طويلة، ولم يعرفه فيها أحد من الناس الذين مرّوا به.'
    expect(lines((await read({ text: `<h4>${long}</h4><p>كان الباب مفتوحًا.</p>` })).blocks)).toEqual([long, 'كان الباب مفتوحًا.'])
  })
  it('without the invitations of its translators, but with their names', async () => {
    const story = Array.from({ length: 12 }, (_, index) => `<p>مشى الرجل في اليوم ${index + 1} ولم يلتفت.</p>`).join('')
    const text = await read({ text: `${story}<p>-----------------</p><p>ترجمة: ســـارة 🌸</p><p>لقراءة الفصول المتقدمة تجدونها في قناتي على التلي:</p><p><a href="https://t.me/+abc">https://t.me/+abc</a></p><p>─────</p><p>⤷ قناةُ الإعلان حيث تجدُون جميع رواياتي:</p><p>https://t.me/+def</p><p>لا تنسوا التّفاعل على الفصل 💗 وترك تعليق لطيف</p><p>حســاب الواتبــــاد:</p><p>أساسي: Name_g</p><p>احتياطي: Name_v</p><p>انستــا: Name_v</p><p>─────</p>` })
    expect(lines(text.blocks).slice(12)).toEqual(['break', 'ترجمة: ســـارة 🌸'])
  })
  it('without an account and what is said of it, or a word about stars', async () => {
    const text = await read({ text: '<p>مشى الرجل.</p><p>***</p><p>ترجمة: سارة</p><p>حسابي على الانستكرام: name_7</p><p>تنزل هناك فصول اول باول</p><p>تعليق ونجمة يشجعوني✨؟</p>' })
    expect(lines(text.blocks)).toEqual(['مشى الرجل.', 'break', 'ترجمة: سارة'])
  })
  it('with every line of the story that only sounds like one', () => {
    const story = ['أرسلت لها رسالة على التلغرام.', 'كانت قناة الأخبار تعرض صور المدينة.', 'أرجو أن تتجاهل تعليقي.', 'وكتبت على تويتر:', 'كانت مارا تنتظر عند الجسر.', 'ثم قال:', 'العمر: 65', 'تنزل من هناك فصول الشتاء واحدًا بعد آخر.', 'شجّعته كلمتها، ولم يكن في صوتها تعليق.', 'ارتدى القناع الأحمر، فهذا الرابط بينهما لا ينقطع.']
    const blocks = story.map((t): NovelBlock => ({ k: 'p', t }))
    expect(withoutCalls(blocks)).toEqual(blocks)
  })
  it('with the pictures that stand in the page itself', async () => {
    const picture = `data:image/jpeg;base64,${Buffer.from(jpeg(640, 360)).toString('base64')}`
    const smiley = `data:image/jpeg;base64,${Buffer.from(jpeg(24, 24)).toString('base64')}`
    const text = await read({ text: `<p>الشخصيات</p><p><img style="width: 601px; transform: rotate(0.00rad) translateZ(0px);" title="" src="${picture}"></p><p>كلارا</p><p><img src="${smiley}"><img src="data:image/svg+xml;base64,PHN2Zy8+"><img src="data:image/png;base64,bm90IGEgcGljdHVyZQ=="></p><p><img src="https://storage.lotus.example/public/upload/map.webp" width="800" height="600"></p>` })
    expect(text.blocks).toEqual([{ k: 'p', t: 'الشخصيات' }, { k: 'img', src: picture, w: 640, h: 360 }, { k: 'p', t: 'كلارا' }, { k: 'img', src: `manga://web/${encodeURIComponent('https://storage.lotus.example/public/upload/map.webp')}`, w: 800, h: 600 }])
    // It is kept on this PC with its text, and nothing else that calls itself one.
    expect(readNovelText(JSON.parse(JSON.stringify(text)))).toEqual(text)
    expect(readNovelText({ title: 'T', blocks: [{ k: 'img', src: 'data:image/svg+xml;base64,PHN2Zy8+' }] })).toBeNull()
    expect(readNovelText({ title: 'T', blocks: [{ k: 'img', src: 'data:text/html;base64,PHN2Zy8+' }] })).toBeNull()
  })
  it('from the drawn page when the data of the site cannot be read to its end', async () => {
    const story = Array.from({ length: 40 }, (_, index) => `كان البحر هادئًا في اليوم ${index + 1}، ولم يعد أحد.`)
    const page = chapterPage({ number: 7, text: story.map((line) => `<p>${line}</p>`).join('') })
    const cut = page.slice(0, page.indexOf('publicContentHtml:') + 30)
    expect(lines((await site(() => cut).novelChapter(`${WORK}/chapter-7`)).blocks)).toEqual(story)
    const plain = page.slice(0, page.indexOf('<script>'))
    expect(await site(() => plain).novelChapter(`${WORK}/chapter-7`)).toMatchObject({ title: 'Silver Road الفصل 7', dir: 'rtl' })
  })
  it('is not there for a locked chapter, whatever else its page holds', async () => {
    const text = '<p>هذا لمن اشترى الفصل.</p>'
    await expect(read({ locked: true, text }, text)).rejects.toMatchObject({ code: 'locked' })
    await expect(read({ open: false, text }, text)).rejects.toMatchObject({ code: 'locked' })
    await expect(read({ guarded: true, text: null }, null as never)).rejects.toMatchObject({ code: 'locked' })
  })
})

describe('a comic and the novel of its name', () => {
  it('are two works in the list of downloads', () => {
    const job = (id: string, extra: Partial<SourceDownloadJobState>): SourceDownloadJobState => ({ id, sourceId: ID, chapterUrl: `${WORK}/${id}`, seriesTitle: 'Silver Road', chapterTitle: id, status: 'done', pagesTotal: null, pagesDone: 0, folder: null, error: null, createdAt: 1, updatedAt: 1, ...extra })
    // The second chapter of the novel was downloaded by a version that did not know it is one.
    const groups = groupDownloads([job('a', { novel: true, workUrl: WORK }), job('b', { workUrl: `${WORK}-comic` }), job('c', { workUrl: WORK })])
    expect(groups.map((group) => group.jobs.map((entry) => entry.id).sort().join()).sort()).toEqual(['a,c', 'b'])
  })
})

describe('a chapter opened as pages', () => {
  const service = (said: Said) => new SourceService({ connectors: [site(() => chapterPage(said))] })
  it('says that it is text', async () => {
    expect(await service({}).chapterPages(ID, `${WORK}/chapter-7`)).toEqual({ ok: true, value: { chapterUrl: `${WORK}/chapter-7`, images: [], text: true } })
  })
  it('of a comic stays what it was, and a locked one is called locked', async () => {
    const page = '<img src="https://storage.lotus.example/data/c7/1.webp" width="800" height="1200">'
    const comic = (said: Said, more = '') => new SourceService({ connectors: [site(() => more + chapterPage({ novel: false, ...said }))] }).chapterPages(ID, `${WORK}/chapter-7`)
    expect(await comic({}, page)).toEqual({ ok: true, value: { chapterUrl: `${WORK}/chapter-7`, images: ['https://storage.lotus.example/data/c7/1.webp'], sizes: [{ width: 800, height: 1200 }] } })
    expect(await comic({})).toEqual({ ok: true, value: { chapterUrl: `${WORK}/chapter-7`, images: [] } })
    expect(await comic({ locked: true }, page)).toMatchObject({ ok: false, error: 'locked' })
  })
  it('is read as text through the service, and a locked one is called locked', async () => {
    expect(await service({}).novelChapter(ID, `${WORK}/chapter-7`)).toMatchObject({ ok: true, value: { title: 'الفصل 7' } })
    expect(await service({ locked: true }).novelChapter(ID, `${WORK}/chapter-7`)).toMatchObject({ ok: false, error: 'locked', message: expect.stringContaining('locked on its site') })
    expect(service({}).isNovelSite(ID)).toBe(false)
  })
  it('only a site that has both is asked for novels alone', async () => {
    const asked: unknown[] = []
    const one = (id: string, alsoNovels?: true) => ({ info: { id, name: id, baseUrl: `https://${id}.test`, language: 'ar', hasSearch: true, ...(alsoNovels ? { alsoNovels } : {}) }, imageHostSuffixes: [], browse: async (_page: number, only?: string) => { asked.push([id, only]); return { items: [], hasMore: false, page: 1 } } })
    const both = new SourceService({ connectors: [one(ID, true), one('hazelwood')] as never })
    await both.browse(ID, 1, 'novel')
    await both.browse(ID, 1)
    await both.browse('hazelwood', 1, 'novel')
    expect(asked).toEqual([[ID, 'novel'], [ID, undefined], ['hazelwood', undefined]])
  })
})
