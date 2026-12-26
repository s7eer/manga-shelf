/** A small manga site for the add-site tests: catalog pages, search, a paged chapter list and page images. */
import { makePng } from './fixtures'

export const WORKS = Array.from({ length: 24 }, (_, index) => ({ slug: `silver-road-${'abcdefghijklmnopqrstuvwx'[index]}`, title: `Silver Road ${'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey Xray'.split(' ')[index]}` }))
const CHAPTERS = 30

const layout = (title: string, body: string): string => `<!doctype html><html lang="en"><head><title>${title} - Fake Site</title>
<meta property="og:site_name" content="Fake Site"><meta property="og:title" content="${title}"></head>
<body class="sidebar-hidden"><header><a href="/"><img src="/logo.png"></a><a href="/genre/action/">Action</a></header>${body}
<footer><a href="/about">About</a></footer></body></html>`
const card = (work: { slug: string; title: string }): string => `<div class="card"><a href="/comic/${work.slug}/"><img class="lazy" src="/blank.gif" data-src="/covers/${work.slug}.png" alt="Cover of ${work.title}"></a>
<h3><a href="/comic/${work.slug}/">${work.title}</a></h3><a href="/comic/${work.slug}/chapter-${CHAPTERS}/">Chapter ${CHAPTERS}</a></div>`

export interface FakeSiteOptions {
  pages?: number; chapters?: boolean; humanCheck?: boolean; genre?: string; novels?: boolean
  /** The number of the oldest chapter in a work's list, by its place in the catalog. */
  begins?: (work: number) => number
  /** What stands on the page of a chapter behind the third one instead of its pages. */
  later?: string
  /** The letters of its novels are mixed on purpose. */
  scrambled?: boolean
}

/** What the site answers at a path; null = 404. */
export function fakeSitePage(path: string, options: FakeSiteOptions = {}): { type: string; body: string | Buffer } | null {
  const url = new URL(path, 'https://fake-site.com')
  const html = (title: string, body: string) => ({ type: 'text/html; charset=utf-8', body: layout(title, body) })
  if (options.humanCheck) return { type: 'text/html', body: '<html><head><title>Just a moment...</title></head><body><script>window._cf_chl_opt={}</script></body></html>' }
  if (url.pathname.startsWith('/covers/')) return { type: 'image/png', body: makePng(200, 300) }
  if (url.pathname.startsWith('/scans/')) return { type: 'image/png', body: makePng(1100, 1600) }
  if (url.pathname === '/' || url.pathname === '/comic') {
    if (url.searchParams.get('s')) return html('Search', WORKS.filter((work) => work.title.toLowerCase().includes(url.searchParams.get('s')!.toLowerCase())).map(card).join('') || '<p>Nothing</p>')
    const page = Number(url.searchParams.get('page') ?? 1)
    return html('Home', WORKS.slice((page - 1) * 12, page * 12).map(card).join(''))
  }
  const [, , slug, chapter] = url.pathname.split('/')
  const work = WORKS.find((entry) => entry.slug === slug)
  if (!work || !url.pathname.startsWith('/comic/')) return null
  if (options.later !== undefined && Number(/chapter-(\d+)/.exec(chapter ?? '')?.[1]) > 3) return html(`${work.title} ${chapter}`, options.later)
  if (chapter && options.novels) {
    const lines = Array.from({ length: 40 }, (_, index) => `<p>Line ${index + 1} of ${chapter} tells how the silver road went on past the harbour and into the hills.</p>`.replace(/[aeo](?=[a-z])/g, (letter) => (options.scrambled ? { a: 'ب', e: '日', o: 'Ж' }[letter]! : letter))).join('')
    return html(`${work.title} ${chapter}`, `<style>.zz{position:absolute;left:-9999px}</style><h1>${work.title} ${chapter}</h1><div class="text-left">${lines}<p class="zz">Stolen from Fake Site.</p></div><div class="comments"><p>${'Thank you for the chapter. '.repeat(200)}</p></div>`)
  }
  if (chapter) {
    const images = Array.from({ length: options.pages ?? 8 }, (_, index) => `<div class="page"><img src="/scans/${slug}/${chapter}/${index + 1}.png"></div>`).join('')
    return html(`${work.title} ${chapter}`, `<h1>${work.title}</h1><div class="reader main sidebar-hidden">${images}</div><div class="related">${WORKS.slice(0, 5).map(card).join('')}</div>`)
  }
  const at = Number(url.searchParams.get('page') ?? 1)
  const from = (options.begins?.(WORKS.indexOf(work)) ?? 1) - 1
  const rows = options.chapters === false ? '' : Array.from({ length: 10 }, (_, index) => from + CHAPTERS - (at - 1) * 10 - index)
    .map((number) => `<li><a href="/comic/${slug}/chapter-${number}/">Chapter ${number}</a><span>3 days ago</span></li>`).join('')
  return html(work.title, `<h1>${work.title}</h1><p>Status: Ongoing</p>${options.genre ? `<div class="genres-content"><a href="/genre/x/">${options.genre}</a><a href="/genre/action/">Action</a></div>` : ''}${options.chapters === false ? '' : `<a href="/comic/${slug}/chapter-${from + 1}/">Start reading</a>`}<ul class="list">${rows}</ul>
<nav>${[1, 2, 3].map((page) => `<a href="/comic/${slug}/?page=${page}">${page}</a>`).join('')}</nav><aside>${WORKS.slice(3, 7).filter((other) => other !== work).map(card).join('')}</aside>`)
}

export const fakeSiteFetch = (options: FakeSiteOptions = {}) => async (url: string): Promise<Response> => {
  const at = new URL(url)
  if (at.hostname !== 'fake-site.com') throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
  const page = fakeSitePage(at.pathname + at.search, options)
  return page ? new Response(typeof page.body === 'string' ? page.body : new Uint8Array(page.body), { status: 200, headers: { 'content-type': page.type } }) : new Response('Not found', { status: 404 })
}
