/** What a work is about, on sites that write it in very different places. The stories are made up. */
import { describe, expect, it } from 'vitest'
import { findDetails } from '../src/main/sources/structure'

const START = 'After ten years the old lighthouse is lit again, and nobody on the coast knows who climbs its stairs at night.'
const REST = 'Mara, the last keeper’s daughter, comes home to find out, and what she finds in the lamp room has been waiting for her.'
const STORY = `${START} ${REST}`
const data = (entry: object): string => `<script type="application/ld+json">${JSON.stringify(entry)}</script>`
const story = (html: string): string | null => findDetails(html, 'https://a.com/manga/solo-two').description

describe('the story of a work', () => {
  it('is none where the page has nothing but facts, a mark of its readers and a line about the site', () => {
    const name = 'The Lighthouse at the End of the Long Road', row = (label: string, words: string, more = ''): string => `<div class="post-content_item"><div class="summary-heading"><h5>${label}</h5></div><div class="summary-content${more}">${words}</div></div>`
    const facts = `<div class="tab-summary"><div class="summary_image"></div><div class="summary_content">${row('التقييم', `${name} متوسط 5 / 4.4 من مجموع 102 صوت`, ' vote-details')}${row('المؤلف', 'Mara of the Northern Harbour and her friends')}</div></div>`
    const advert = (words: string): string => `<meta property="og:description" content="${words}">`
    expect(story(`<h1>${name}</h1>${facts}`)).toBeNull()
    expect(story(`${advert(`اقرأ مانجا ${name} مترجمة للعربية على البندق، وتابع الفصول والتحديثات.`)}<h1>${name}</h1>${facts}`)).toBeNull()
    // What stands behind such a line is the story.
    expect(story(`${advert(`اقرأ مانجا ${name} مترجمة على البندق. ${START}`)}<h1>${name}</h1>${facts}`)).toBe(START)
  })
  it('Copperline: the text for search engines breaks off, the whole one stands in a box called something else', () => {
    const short = `مانجا Solo Two مترجمةSolo Two ${START.slice(0, 90)}...`
    expect(story(`<meta name="description" content="${short}"><meta property="og:description" content="${short}"><h1>Solo Two</h1><div class="review-author-info"><a href="/series?genre=x">سحر</a></div><div class="review-content"><p style="color:#999">${START}</p><p>${REST}</p></div><div class="card"><p>Another work.</p></div>`)).toBe(STORY)
  })
  it('Thistle: it breaks off as well, and the whole one is in the data of the page', () =>
    expect(story(`<meta name="description" content="${START.slice(0, 90)}...">${data({ '@type': 'ComicSeries', name: 'Solo Two', description: `${STORY}\r\n\r\nTags: دراما, رومانسى` })}<h1>Solo Two</h1>`)).toBe(STORY))
  it('Breeze: with one letter for the three points', () =>
    expect(story(`${data({ '@type': 'CreativeWorkSeries', name: 'Solo Two', description: STORY })}<meta property="og:description" content="${START.slice(0, 90)}…"><h1>Solo Two</h1>`)).toBe(STORY))
  it('Warren: the head of the page is no story, though it is called "summary"', () =>
    expect(story(`${data([{ '@type': 'BreadcrumbList', itemListElement: [] }, { '@type': 'ComicSeries', name: 'Solo Two', description: STORY }])}<meta name="description" content="اقرأ Solo Two مانهوا كورية. ${STORY}"><div class="app-series-hero-summary"><span>السلسلة مستمرة</span><h1>Solo Two</h1><span>المشاهدات 1,698,799 الحفظ 4,051 المترجم somebody with a long name</span></div>`)).toBe(STORY))
  it('Foxglove: the box has a name of its own, and the head is a table of facts with the genres', () =>
    expect(story(`${data({ '@graph': [{ '@type': 'WebSite', name: 'Fox', alternateName: 'Foxglove', description: 'Read, live and share the story your way, every day.' }] })}<meta property="og:description" content="اقرأ Solo Two بالعربية على Foxglove. تعرّف على قصة العمل وتصنيفاته">
      <div class="profile-manga summary-layout-1"><div class="tab-summary thumb-full"><div class="summary_content"><h2>Solo Two</h2><div class="genres-content"><a href="/manga-genre/action/">أكشن</a>, <a href="/manga-genre/drama/">دراما</a></div>167 فصل مستمرة 3,607 مشاهدات الناشر : Sel الفصل الأول الفصل الأخير</div></div></div>
      <div class="info-block manga-excerpt show-less"><h5>الملخص</h5><div class="excerpt-content"><p>${STORY}</p></div><a>قراءة المزيد</a></div>`)).toBe(STORY))
  it.each([[`Synopsis: ${STORY}`, STORY], [`Summary ${STORY}`, STORY], [`Summary judgement is what Mara fears. ${STORY}`, `Summary judgement is what Mara fears. ${STORY}`], [`القصة تدور حول منارة قديمة. ${STORY}`, `القصة تدور حول منارة قديمة. ${STORY}`], [`${STORY} Alternative Names: الطريق , the way`, STORY]])('%s', (text, wanted) =>
    expect(story(`<h1>Solo Two</h1><div class="description">${text}</div>`)).toBe(wanted))
  it.each([
    ['Poplar', `<p><strong>A brief description of the manga <span>Solo Two</span>:</strong></p><p>${STORY}</p>`],
    ['Thistle', `<p>قراءة مانجا Solo Two مترجمة بجميع الفصول اون لاين على الشوك. ${STORY}</p>`]
  ])('%s: begins with a line about the site, and the story comes behind it', (_site, text) =>
    expect(story(`<h1>Solo Two</h1><div class="description">${text}</div>`)).toBe(STORY))
  it('that begins with such words, or names its work, loses nothing', () => {
    for (const text of [`Solo Two: ${STORY}`, `قراءة الرسائل القديمة. ${STORY}`]) expect(story(`<h1>Solo Two</h1><div class="description">${text}</div>`)).toBe(text)
  })
  it('Marble: signs and line ends that were written down twice', () => {
    expect(story(`<h1>Solo Two</h1><p class="description">She is obsessed with the &amp;#34;Worldwide SpiriNet,&amp;#34; otherwise known as the net of ghosts.&lt;br/&gt;\n&lt;br/&gt;\n(Source: somebody)</p>`)).toBe('She is obsessed with the "Worldwide SpiriNet," otherwise known as the net of ghosts. (Source: somebody)')
    // Heather Scans writes the name of a work between such signs: that is no tag.
    expect(story(`<h1>Solo Two</h1><p class="description">[By the studio that made &lt; Solo One &gt;!] ${START}</p>`)).toBe(`[By the studio that made < Solo One >!] ${START}`)
  })
  it('a short text that nothing on the page completes stays as it is', () => {
    expect(story(`<meta name="description" content="${START.slice(0, 90)}..."><h1>Solo Two</h1><p>Chapters</p>`)).toBe(`${START.slice(0, 90)}...`)
    expect(story('<h1>Solo Two</h1>')).toBeNull()
  })
})

describe('genres and names beside it', () => {
  const genres = (html: string): string[] => findDetails(`<h1>Solo Two</h1><div>${html}</div>`, 'https://a.com/manga/solo-two').genres
  it('Thistle puts a sign before each genre', () => expect(genres('<a href="/manga?genre=drama" class="badge"> # دراما </a><a href="/manga?genre=action" class="badge"> # Military </a>')).toEqual(['دراما', 'Military']))
  it('Poplar counts the state of a work as one', () => expect(genres('<a href="/genres/action/">Action</a><a href="/genres/completed/">Completed</a><a href="/genres/drama/">Drama</a>')).toEqual(['Action', 'Drama']))
  it('the other name of a site is none of its works', () =>
    expect(findDetails(`${data({ '@graph': [{ '@type': 'WebSite', name: 'Fox', alternateName: 'Foxglove - Novels' }, { '@type': 'WebPage', name: 'Solo Two | Fox' }] })}<h1>Solo Two</h1>`, 'https://a.com/manga/solo-two').names).toEqual([]))
  it('Warren says the state in two words', () => expect(findDetails('<div><span>الترجمة نشطة</span><span>السلسلة مستمرة</span><h1>Solo Two</h1></div>', 'https://a.com/manga/solo-two').status).toBe('ongoing'))
})
