import { describe, expect, it } from 'vitest'
import { chapterListPages, findChapters, findDetails, findPages, findWorks, linkPattern, readPages } from '../src/main/sources/structure'

const page = 'https://site.com/manga/solo-2/'
const chapters = (html: string, url = page) => findChapters(html, url).map((chapter) => [chapter.number, chapter.title, chapter.dateText])

describe('works', () => {
  it('knows a family of addresses, ids included', () => {
    expect(linkPattern(new URL('https://a.com/manga/one-piece/'))).toBe('manga/*')
    expect(linkPattern(new URL('https://a.com/manga/3262/one-piece'))).toBe('manga/#/*')
  })
  it('prefers covers over menus, and reads background covers', () => {
    const cards = ['a', 'b', 'c', 'd'].map((slug) => `<a href="/title/${slug}-x"><i style="background-image:url('/c/${slug}.jpg')"></i><b class="name">Work ${slug}</b></a>`).join('')
    const menu = Array.from({ length: 20 }, (_, index) => `<a href="/genre/g${index}">G</a>`).join('')
    expect(findWorks(menu + cards, 'https://a.com/')).toMatchObject({ pattern: 'title/*', works: [{ title: 'Work a', cover: 'https://a.com/c/a.jpg' }, {}, {}, {}] })
  })
})

describe('chapters', () => {
  it('reads Arabic rows: digits, direction marks, dates and labels', () => {
    const rows = [['٣', 'الفصل ٣ مجاني'], ['2', 'الفصل 2 الفصل 2'], ['1', '#1 الفصل 1: البداية']].map(([, text], index) => `<li><a href="/manga/solo-2/${3 - index}/">${text}</a><i>منذ يومين</i></li>`).join('')
    expect(chapters(rows)).toEqual([[3, 'Chapter 3', 'منذ يومين'], [2, 'Chapter 2', 'منذ يومين'], [1, 'Chapter 1 - البداية', 'منذ يومين']])
  })
  it('does not take the number in the title for a chapter', () =>
    expect(chapters('<a href="/manga/solo-2/chapter-7/">Read</a><a href="/manga/solo-2/">Solo 2</a>')).toEqual([[7, 'Chapter 7', null]]))
  it('leaves out chapters of other works', () =>
    expect(chapters('<a href="/manga/solo-2/chapter-2/">Chapter 2</a><a href="/manga/other/chapter-90/">Chapter 90</a>').map((row) => row[0])).toEqual([2]))
  it('finds the whole list of a work that was renamed: its chapters carry another name than its address', () => {
    const row = (name: string, number: number): string => `<li><a href="https://site.com/${name}-chapter-${number}/">فصل ${number}</a><i>2026/12/0${number}</i></li>`
    const list = `<ul>${[7, 6, 5, 4, 3, 2].map((number) => row('the-new-name', number)).join('')}${row('solo-2', 1)}</ul>`
    const aside = `<div>${['blue-door', 'grey-hill', 'tin-soldiers'].map((name) => `<a href="https://site.com/${name}-chapter-90/">فصل 90</a><a href="https://site.com/${name}-chapter-89/">فصل 89</a>`).join('')}</div>`
    expect(chapters(`<h1>Solo 2</h1><a href="https://site.com/solo-2-chapter-1/">ابدأ القراءة</a>${list}${aside}`).map((found) => found[0]).sort()).toEqual([1, 2, 3, 4, 5, 6, 7])
    // The newest chapters of others beside a work that has one chapter so far are not its own.
    expect(chapters(`<h1>Solo 2</h1><ul>${row('solo-2', 1)}</ul>${aside}`).map((found) => found[0])).toEqual([1])
  })
  it('completes a short list from the page data, never past its newest', () => {
    const shown = [5, 4, 3].map((number) => `<a href="/manga/solo-2/chapter-${number}">Chapter ${number}</a>`).join('')
    const slugs = (numbers: number[]) => `<script>x=[${numbers.map((number) => `{id:1,slug:"chapter-${number}"}`).join()}]</script>`
    expect(chapters(shown + slugs([5, 4, 3, 2, 1])).map((row) => row[0])).toEqual([5, 4, 3, 2, 1])
    expect(chapters(shown + slugs([5, 4, 3, 344])).map((row) => row[0])).toEqual([5, 4, 3])
  })
  it('finds the further pages of a list', () =>
    expect(chapterListPages('<a href="?page=2">2</a><a href="?page=3">3</a><a href="/other?page=9">9</a>', page)).toEqual([`${page}?page=2`, `${page}?page=3`]))
})

describe('pages', () => {
  const image = (url: string, extra = '') => `<img src="${url}" ${extra}>`
  it('reads the MangaThemesia list', () =>
    expect(findPages('<script>ts_reader.run({"sources":[{"images":["https:\\/\\/c.com\\/1.jpg","https:\\/\\/c.com\\/2.jpg"]}]});</script>', page)).toEqual(['https://c.com/1.jpg', 'https://c.com/2.jpg']))
  it('takes Madara lazy images and skips covers, logos and side columns', () => {
    const html = `${image('/logo.png')}<div class="main sidebar-hidden">${[1, 2, 3].map((number) => `<div>${image('/dflazy.jpg', `data-src=" https://c.com/${number}.jpg"`)}</div>`).join('')}</div>
      <div class="c-sidebar">${[1, 2, 3, 4, 5].map((number) => image(`/s/${number}.jpg`)).join('')}</div>${[1, 2, 3, 4].map((number) => `<a href="/manga/x${number}">${image(`/k/${number}.jpg`)}</a>`).join('')}`
    expect(findPages(html, page)).toEqual(['https://c.com/1.jpg', 'https://c.com/2.jpg', 'https://c.com/3.jpg'])
  })
  it('leaves out what a site hides from its own readers, and keeps the hidden pages of one that shows them one by one', () => {
    const picture = (url: string, display: string) => image(url, `style="width:100%;height:auto;display:${display}"`)
    const flame = Array.from({ length: 12 }, (_, index) => picture(`https://c.com/series/2/${index}.jpg`, 'block') + (index < 8 ? picture(`https://c.com/assets/read/read_on_flame_${index + 1}.webp`, 'none') : '')).join('')
    expect(findPages(`<div>${flame}</div>`, page)).toEqual(Array.from({ length: 12 }, (_, index) => `https://c.com/series/2/${index}.jpg`))
    const oneByOne = Array.from({ length: 12 }, (_, index) => picture(`https://c.com/series/2/${index}.jpg`, index ? 'none' : 'block')).join('')
    expect(findPages(`<div>${oneByOne}</div>`, page)).toHaveLength(12)
  })
  it('reads image lists that exist only in the page data', () =>
    expect(findPages(`<script>push("{\\"images\\":[\\"https://c.com/a/1.webp\\",\\"https://c.com/a/2.webp\\",\\"https://c.com/a/3.webp\\"],\\"x\\":\\"https://c.com/z/9.webp\\"}")</script>`, page)).toHaveLength(3))
  it('notices places kept for pages that are not there yet', () => {
    const rows = (full: number, empty: number) => `<div>${Array.from({ length: full + empty }, (_, index) => `<div class="p">${index < full ? image(`https://c.com/${index}.jpg`) : ''}</div>`).join('')}</div>`
    expect(readPages(rows(2, 8), page).partial).toBe(true)
    expect(readPages(rows(8, 0), page).partial).toBe(false)
  })
})

describe('names on real sites', () => {
  const row = (slug: string, text: string): string => `<li><a href="/comic/tower/${slug}/">${text}</a><span>3 days ago</span></li>`
  it('leaves nothing of the number, however a site writes it', () => {
    const card = (number: number, title: string): string => `<div class="chapter-card"><a href="/series/SL/${number}"><div>الفصل ${number}</div><div>${title}</div><div><i></i><span>3 years ago</span></div></a></div>`
    expect(findChapters(`<h1>Solo Leveling</h1>${card(41, 'الفصل رقم  41')}${card(6, 'الفصل رقم  06')}${card(5, 'فتيان غيزارد')}${card(4, 'رقم 4')}`, 'https://a.com/series/SL').map((chapter) => chapter.title)).toEqual(['Chapter 41', 'Chapter 6', 'Chapter 5 - فتيان غيزارد', 'Chapter 4'])
  })
  it('takes the time for a time, and never for a name or a season', () => {
    const link = (number: number, name: string, time: string): string => `<a href="/series/24/${'abcdef0123456789'.slice(number % 8)}${number}"><p>Chapter ${number}</p><p>${name}</p><p>${time}</p></a>`
    const found = findChapters(`<h1>Jungle Juice</h1><div>${link(227, 'Side Story - Grad Student (1)', 'a few seconds ago')}${link(226, 'Side Story - Summer Mating Season', '13 days ago')}${link(225, 'Sloth', 'just now')}</div>`, 'https://a.com/series/24')
    expect(found.map((chapter) => [chapter.title, chapter.dateText])).toEqual([
      ['Chapter 227 - Side Story - Grad Student (1)', 'a few seconds ago'], ['Chapter 226 - Side Story - Summer Mating Season', '13 days ago'], ['Chapter 225 - Sloth', 'just now']
    ])
  })
  it('takes the times from the data of the page where it has them: a page that was made days ago still says "a few seconds ago"', () => {
    const link = (number: number, time: string): string => `<a href="/series/24/a${number}"><p>Chapter ${number}</p><p>${time}</p></a>`
    const rows = `<h1>Jungle Juice</h1><div>${link(227, 'a few seconds ago')}${link(226, '13 days ago')}</div>`
    const data = (chapters: object[]): string => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { series: { series_id: 24, time: 1723049203 }, chapters } })}</script>`
    const both = [{ chapter_id: 12565, chapter: '227.00', title: 'Grad Student (1)', release_date: 1797933090, token: 'a4' }, { chapter_id: 12531, chapter: '226.00', title: 'Mating Season', release_date: 1796809069, token: '2c' }]
    const times = (html: string) => findChapters(html, 'https://a.com/series/24').map((chapter) => chapter.dateText)
    expect(times(rows + data(both))).toEqual(['2026-12-22T09:51:30.000Z', '2026-12-09T09:37:49.000Z'])
    // Data that knows only some of them may speak of something else.
    expect(times(rows + data(both.slice(1)))).toEqual(['a few seconds ago', '13 days ago'])
  })
  it('leaves the season in the name of a chapter, also when only its address says it', () => {
    const slugs = ['s2-chapter-2', 's2-chapter-1', 's1-chapter-2', 's1-chapter-1']
    const named = findChapters(`<h1>Tower</h1><ul>${slugs.map((slug) => row(slug, slug.replace('s', 'S').replace('-chapter-', ' - Chapter '))).join('')}</ul>`, 'https://a.com/comic/tower/')
    expect(named.map((chapter) => chapter.title)).toEqual(['S2 - Chapter 2', 'S2 - Chapter 1', 'S1 - Chapter 2', 'S1 - Chapter 1'])
    const plain = findChapters(`<h1>Tower</h1><ul>${slugs.map((slug) => row(slug, `Chapter ${slug.slice(-1)}`)).join('')}</ul>`, 'https://a.com/comic/tower/')
    expect(plain.map((chapter) => chapter.title)).toEqual(['S2 - Chapter 2', 'S2 - Chapter 1', 'S1 - Chapter 2', 'S1 - Chapter 1'])
  })
  it('keeps the first chapter when a "Start reading" button links to it too', () => {
    // The rows say "chapter", the button and the addresses do not.
    const html = `<h1>Tower</h1><a href="/tower/1">Start here</a><ul>${[1, 2, 3, 4].map((number) => `<li><a href="/tower/${number}"><span class="badge">…</span><span class="sr-only">Chapter ${['one', 'two', 'three', 'four'][number - 1]}</span> <span>${number}</span>: <span>Name ${'abcd'[number - 1]}</span></a></li>`).join('')}</ul>`
    expect(findChapters(html, 'https://a.com/tower').map((chapter) => [chapter.number, chapter.title])).toEqual([[1, 'Chapter 1 - Name a'], [2, 'Chapter 2 - Name b'], [3, 'Chapter 3 - Name c'], [4, 'Chapter 4 - Name d']])
    const worded = `<h1>Tower</h1><a href="/tower/1">Start here</a><ul>${[1, 2, 3, 4].map((number) => `<li><a href="/tower/${number}">Chapter ${number}</a></li>`).join('')}</ul>`
    expect(findChapters(worded, 'https://a.com/tower')).toHaveLength(4)
  })
  it('does not take a rating and a state for the name of a work', () => {
    const card = (slug: string, title: string): string => `<article><a href="/manga/${slug}/"><img src="/c/${slug}.webp" alt="${title}"><div> 9.0 </div><div><span>مستمر</span></div></a><h3><a href="/manga/${slug}/">${title}</a></h3></article>`
    expect(findWorks(`<main>${card('silver-road', 'Silver Road')}${card('grey-hill', 'Grey Hill')}${card('blue-door', 'Blue Door')}</main>`, 'https://a.com/?s=x')?.works.map((work) => work.title)).toEqual(['Silver Road', 'Grey Hill', 'Blue Door'])
  })
})

describe('details', () => {
  it('takes the cover named after the work when the page declares none', () =>
    expect(findDetails('<a href="/manga/x"><img src="/x.jpg" alt="Solo Two spin-off"></a><img src="/own.jpg" alt="Solo Two cover"><h1>Solo Two</h1>', 'https://a.com/manga/solo-two').cover).toBe('https://a.com/own.jpg'))
  it('finds the title among site names and wrapped headings', () => {
    expect(findDetails('<h2>مناقشات القراء حول Solo Two</h2>', 'https://a.com/manga/solo-two').title).toBe('Solo Two')
    expect(findDetails('<h1>قاتل الآلهة</h1>', 'https://a.com/manga/god-killer').title).toBe('قاتل الآلهة')
  })
  it('takes the story of a work, not the head of its page', () => {
    const story = 'After ten years the old lighthouse is lit again, and nobody on the coast knows who climbs its stairs at night.'
    const facts = '<div class="tab-summary"><div class="summary_image"></div><div class="summary_content"><div class="post-content_item"><div class="summary-heading"><h5>Your Rating</h5></div><div class="summary-content vote-details">Solo Two Average 3.9 / 5 out of 129</div></div></div></div>'
    const madara = `${facts}<div class="description-summary"><div class="summary__content show-more"><p>${story}</p></div><div class="c-content-readmore"><span>Show more</span></div></div>`
    expect(findDetails(`<h1>Solo Two</h1>${madara}`, 'https://a.com/manga/solo-two').description).toBe(story)
    expect(findDetails(`<h1>Solo Two</h1><div class="entry-content entry-content-single" itemprop="description"><p>${story}</p></div>`, 'https://a.com/manga/solo-two').description).toBe(story)
    expect(findDetails(`<h1>Solo Two</h1><div class="manga-story">${story}<button>عرض المزيد</button></div>`, 'https://a.com/manga/solo-two').description).toBe(story)
    // Where nothing is called better, "summary" it is.
    expect(findDetails(`<h1>Solo Two</h1><div class="summary">${story}</div>`, 'https://a.com/manga/solo-two').description).toBe(story)
  })
  // The lines of the real sites, December 2026.
  it.each([
    ['a site made with MangaThemesia', '<div class="imptdt">Type <a href="/manga/?type=manhwa">Manhwa</a></div>', 'manhwa'],
    ['one that only has it among the genres', '<div class="genres-content"><a href="/genres/action/">Action</a>, <a href="/genres/webtoons/">Webtoons</a></div>', 'manhwa'],
    ['a filter that names every kind', '<form><label>Type</label><select><option>Manga</option><option>Manhwa</option><option>Manhua</option></select></form>', null],
    ['words about the story', '<div class="summary">Type of manhwa that nobody wants to put down, the readers of this site say.</div>', null],
    ['genres that name two', '<div class="genres-content"><a href="/genres/manhwa/">Manhwa</a>, <a href="/genres/manhua/">Manhua</a></div>', null],
    ['a manga of a novel', '<div class="genres-content"><a href="/genres/action/">Action</a>, <a href="/genres/light-novel/">Light Novel</a></div>', null]
  ])('reads what a work is: %s', (_site, html, kind) => {
    expect(findDetails(`<h1>Solo Two</h1>${html}`, 'https://a.com/manga/solo-two').kind).toBe(kind)
  })
})
