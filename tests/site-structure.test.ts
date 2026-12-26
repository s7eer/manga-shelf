import { describe, expect, it } from 'vitest'
import { chapterListPages, findChapters, findDetails, findPages, findWorks, linkPattern, readPages } from '../src/main/sources/structure'
import { orderOf } from '../src/shared/chapter-order'

const page = 'https://site.com/manga/solo-2/'
const chapters = (html: string, url = page) => findChapters(html, url).map((chapter) => [chapter.number, chapter.title, chapter.dateText])

describe('works', () => {
  it('knows a family of addresses, ids included', () => {
    expect(linkPattern(new URL('https://a.com/manga/one-piece/'))).toBe('manga/*')
    expect(linkPattern(new URL('https://a.com/manga/3262/one-piece'))).toBe('manga/#/*')
  })
  it('is not stopped by an address with a stray percent sign', () => {
    const card = (slug: string): string => `<a href="/manga/${slug}"><img src="/c/${encodeURIComponent(slug)}.jpg"></a>`
    expect(findWorks(['100%', 'a%zz', 'i%27d-rather', 'x-y'].map(card).join(''), 'https://site.com/')?.works.map(({ title }) => title)).toEqual(['100%', 'A%Zz', "I'd Rather", 'X Y'])
  })
  it('prefers covers over menus, and reads background covers', () => {
    const cards = ['a', 'b', 'c', 'd'].map((slug) => `<a href="/title/${slug}-x"><i style="background-image:url('/c/${slug}.jpg')"></i><b class="name">Work ${slug}</b></a>`).join('')
    const menu = Array.from({ length: 20 }, (_, index) => `<a href="/genre/g${index}">G</a>`).join('')
    expect(findWorks(menu + cards, 'https://a.com/')).toMatchObject({ pattern: 'title/*', works: [{ title: 'Work a', cover: 'https://a.com/c/a.jpg' }, {}, {}, {}] })
  })
})

describe('works beside the list', () => {
  const card = (slug: string, mark = ''): string => `<div class="card"><a href="/manga/${slug}/" title="${slug} x"><img src="/c/${slug}.jpg" alt="Read Manga ${slug} x">${mark}</a><h3><a href="/manga/${slug}/">${slug} x</a></h3></div>`
  const titles = (html: string) => findWorks(html, 'https://a.com/manga/', 'manga/*')?.works.map((work) => work.title)
  const list = ['one', 'two', 'three', 'four', 'five'].map((slug) => card(slug)).join('')

  it('a side column is no part of it, wherever it stands: it repeats the newest works, or has some at random', () => {
    const side = ['six', 'one'].map((slug) => card(slug)).join('')
    expect(titles(`<body class="archive is-sidebar text-ui-dark"><div class="main-col">${list}</div><div class="sidebar-col col-md-4"><div id="main-sidebar">${side}</div></div></body>`)).toEqual(['one x', 'two x', 'three x', 'four x', 'five x'])
    expect(titles(`<aside>${side}</aside><main>${list}</main>`)).toEqual(['one x', 'two x', 'three x', 'four x', 'five x'])
  })
  it('a page with nothing else is read as it is', () => {
    expect(titles(`<div class="content has-sidebar">${list}</div>`)).toHaveLength(5)
    expect(titles(`<div class="content has-sidebar">${list}</div><div>${card('six')}</div>`)).toHaveLength(6)
  })
  it('a mark on the cover is no name', () => {
    // "SS" stood for Martial Peak, One Piece and six others.
    expect(titles(list + card('six', '<span class="manga-title-badges custom ss">SS</span>'))?.at(-1)).toBe('six x')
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
    const parts = [3, 2, 1].map((n) => `<li><a href="/novel/shadow/${900 + n}/">البارت ${n}</a></li>`).join('')
    expect(findChapters(`<h1>ظل القصر</h1><ul>${parts}</ul>`, 'https://a.com/novel/shadow/').map((chapter) => chapter.number)).toEqual([3, 2, 1])
    const card = (number: number, title: string): string => `<div class="chapter-card"><a href="/series/SL/${number}"><div>الفصل ${number}</div><div>${title}</div><div><i></i><span>3 years ago</span></div></a></div>`
    expect(findChapters(`<h1>Solo Leveling</h1>${card(41, 'الفصل رقم  41')}${card(6, 'الفصل رقم  06')}${card(5, 'فتيان غيزارد')}${card(4, 'رقم 4')}`, 'https://a.com/series/SL').map((chapter) => chapter.title)).toEqual(['Chapter 41', 'Chapter 6', 'Chapter 5 - فتيان غيزارد', 'Chapter 4'])
  })
  it('takes the name on a card and nothing of what stands around it', () => {
    const card = (id: string, title: string, alt = title): string => `<a href="/manga/${id}"><div class="fold-cover"><picture><img src="/p/${id}.avif" alt="${alt}"></picture><div class="fold-tags"><span>Manhwa</span><span class="fold-rating">5.9</span><span>154.3K</span></div></div><p>${title}</p><time>10m ago</time></a>`
    expect(findWorks(card('ii8o', 'The Eccentric Escort Warrior') + card('BCYH', 'I&#039;m Really Not a Magical Beast') + card('x3Kd', 'Pick Me Up'), 'https://a.com/')!.works.map((work) => work.title)).toEqual(['The Eccentric Escort Warrior', "I'm Really Not a Magical Beast", 'Pick Me Up'])
    // The words on a picture can be less than the name.
    expect(findWorks('<a href="/manga/a1"><img src="/a.jpg" alt="Road"><span>Road 2</span></a><a href="/manga/b2"><img src="/b.jpg" alt="Sea"><span>Sea of Stars</span></a>', 'https://a.com/')!.works.map((work) => work.title)).toEqual(['Road 2', 'Sea of Stars'])
  })
  it('finds a list whose addresses are made of signs, beside links that lie nearer to the work', () => {
    const row = (number: number): string => `<div><a href="/read/b7K5/${'qwrtzplk'[number]}XxkW${'ABCDEFGH'[number]}"><span>Chapter ${number}</span><b>Thunder</b><i>28 minutes ago</i></a></div>`
    const html = `<a href="/manga/b7K5/gallery"><img src="/x.jpg"><b>1/3</b></a><a href="/manga/b7K5/reviews">Reviews 12</a><a href="/read/b7K5/wXxkWB">Start reading</a><h1>X</h1>${[7, 6, 5, 4, 3, 2, 1].map(row).join('')}<aside><a href="/read/zzzz/aaa">Chapter 90</a></aside>`
    expect(findChapters(html, 'https://a.com/manga/b7K5').map((chapter) => chapter.number)).toEqual([7, 6, 5, 4, 3, 2, 1])
  })
  it('leaves nothing of the volume before the number', () => {
    const link = (number: number, text: string): string => `<div><a href="/title/x/chapter/${'abcdef'[number]}${number}"><span>${text}</span></a><span>3 days ago</span></div>`
    expect(findChapters(`<h1>X</h1>${link(5, 'Volume 2 Chapter 5: The Bridge')}${link(4, 'Vol. 1 Ch. 4')}${link(3, 'المجلد 1 الفصل 3')}`, 'https://a.com/title/x').map((chapter) => chapter.title)).toEqual(['Chapter 5 - The Bridge', 'Chapter 4', 'Chapter 3'])
    expect(findChapters(`<h1>X</h1>${link(5, 'Chapter 5 - Volume 3 End')}`, 'https://a.com/title/x')[0].title).toMatch(/^Chapter 5 - Volume/)
  })
  it('keeps the parts of a chapter apart', () => {
    const link = (text: string, address: string): string => `<div><a href="/title/x/chapter/${address}">${text}</a><i>3 days ago</i></div>`
    const parts = findChapters(`<h1>X</h1>${link('Chapter 6', '6')}${link('Chapter 5 Part 2', '5-b')}${link('Chapter 5 Part 1', '5-a')}${link('الفصل 4 الجزء 2', '4-b')}${link('الفصل 4 الجزء 1', '4-a')}`, 'https://a.com/title/x')
    expect(orderOf(parts).map((entry) => entry.chapter.title)).toEqual(['Chapter 4 - الجزء 1', 'Chapter 4 - الجزء 2', 'Chapter 5 - Part 1', 'Chapter 5 - Part 2', 'Chapter 6'])
  })
  it('leaves nothing of a time that stands there twice, in long and in short', () => {
    const row = '<div><a href="/title/x/chapter/61"><span>Chapter 61</span><b>Thunder</b><time><span>7 days ago</span><span>7d ago</span></time></a></div>'
    expect(findChapters(`<h1>X</h1>${row}`, 'https://a.com/title/x')).toMatchObject([{ title: 'Chapter 61 - Thunder', dateText: '7 days ago' }])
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

describe('the state of a work in a badge without a label', () => {
  const head = (before: string, after = '') => `<nav><a href="/status/completed">Completed</a></nav><div>${before}<h1>Solo Two</h1>${after}</div><p>A story.</p><aside><div class="card"><a href="/manga/x"><b>Other</b></a><span class="badge">Completed</span></div></aside>`
  // The lines of the real sites, December 2026.
  it.each([
    ['a label still counts more', head('<span class="badge">Completed</span>', '<p>Status: Ongoing</p>'), 'ongoing'],
    ['only another work has one', head(''), 'unknown'],
    ['a word in the story is none', head('', '<p>The hero has completed his training.</p>'), 'unknown']
  ])('%s', (_site, html, status) => expect(findDetails(html, 'https://a.com/manga/solo-two').status).toBe(status))
  it('and what it is, where that is more than "manga"', () => {
    const kind = (word: string) => findDetails(head(`<span class="badge">${word}</span>`), 'https://a.com/manga/solo-two').kind
    expect(['Manhua', 'مانهوا', 'مانجا', 'Manga', '2025'].map(kind)).toEqual(['manhua', 'manhwa', null, null, null])
  })
})

describe('details', () => {
  it('takes the cover named after the work when the page declares none', () =>
    expect(findDetails('<a href="/manga/x"><img src="/x.jpg" alt="Solo Two spin-off"></a><img src="/own.jpg" alt="Solo Two cover"><h1>Solo Two</h1>', 'https://a.com/manga/solo-two').cover).toBe('https://a.com/own.jpg'))
  it('takes the cover that lies behind the page when its own place is empty', () => {
    const html = '<div class="backdrop"><img alt="" src="/images/poster/3/84/384d.webp"></div><a href="/title/other"><img alt="" src="/images/poster/9/9.webp"></a><span class="poster-fallback" aria-label="Solo Two"></span><h1>Solo Two</h1><img alt="" src="/images/avatar/1.webp">'
    expect(findDetails(html, 'https://a.com/title/solo-two').cover).toBe('https://a.com/images/poster/3/84/384d.webp')
    expect(findDetails('<h1>Solo Two</h1><img alt="" src="/images/avatar/1.webp">', 'https://a.com/title/solo-two').cover).toBeNull()
  })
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
    const html = `<main><aside class="content"><p>مكتمل</p><h1 itemProp="name">Solo Two</h1><h6>Two Alone, 二人</h6><a href="/manga/solo-two/chapter/3"><span>اقرأ الآن</span></a><div class="description"><div class="text">صديقان منذ الطفولة، وقد تعاهدا على سر لا يعلم به أحد غيرهما في المدينة كلها</div></div></aside>
      <aside class="sidebar"><div><span class="meta-label">التصنيفات<!-- -->:</span><span><span><a href="/browse?genre=drama">دراما</a></span><span>, <a href="/browse?genre=school">مدرسي</a></span></span></div><div><span>النوع<!-- -->:</span><span>مانجا</span></div><div><span>حالة الترجمة<!-- -->:</span><span>مستمر</span></div></aside>
      <ul>${[3, 2, 1].map((number) => `<li><a class="chapter-row-link" title="الفصل ${number}" href="/manga/solo-two/chapter/${number}"><span><span class="chapter-title-text">الفصل ${number}${number === 2 ? ' الباب' : ''}</span></span><span class="chapter-row-meta"><span class="chapter-row-uploader">فريق ما</span><span>${number === 3 ? 'منذ يومان' : 'منذ شهر واحد'}</span></span></a></li>`).join('')}</ul></main>
      <aside><a href="/browse?genre=action">أكشن</a><a href="/browse?genre=horror">رعب</a></aside>`
    expect(findDetails(html, 'https://a.com/manga/solo-two')).toMatchObject({ title: 'Solo Two', names: ['Two Alone', '二人'], genres: ['دراما', 'مدرسي'], status: 'ongoing', kind: 'manga' })
    // Who put a chapter up is not its name, and "since childhood" is no date.
    expect(findChapters(html, 'https://a.com/manga/solo-two').map(({ title, dateText }) => [title, dateText])).toEqual([['Chapter 3', 'منذ يومان'], ['Chapter 2 - الباب', 'منذ شهر واحد'], ['Chapter 1', 'منذ شهر واحد']])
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
