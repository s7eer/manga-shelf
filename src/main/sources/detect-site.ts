/**
 * Works out how to read a site from nothing but its address, and proves it: a
 * site passes only when a real chapter gives real page images, or the text of a novel.
 */
import { unlocked } from '../../shared/chapter-order'
import { imageSize } from '../../shared/image-size'
import type { PagePurpose, SampleWork, SiteCheck, SiteDefinition, SiteProblem, SiteRecipe, SiteStep, SiteStepState } from '../../shared/sites'
import type { NovelText } from '../../shared/novel'
import type { SourceInfo, SourceMangaDetails, SourceMangaSummary } from '../../shared/sources'
import { isExplicitGenre, isExplicitSite, isExplicitTitle } from '../content-filter'
import { plainName } from '../../shared/site-list'
import { LookupError } from '../lookup'
import { metaOf } from './about-work'
import { AddedSiteConnector, type AddedSiteOptions } from './added-site'
import { address, ownForm } from './addresses'
import { byTag, parseHtml, textOf } from './html-tree'
import { learnChapters, learnClock, learnKinds, learnNewest, learnPages, learnPopular, type Trial } from './learn-recipe'
import { searchesOn, searchPageOn } from './learn-site'
import { lengthOf, textOnPage } from './novel-text'
import { nextPieces } from './page-pieces'
import { worksInMap } from './site-map'
import { vcomicsPage } from './vcomics'
import { beginsLate, findPages, findWorks, missingChapters, type FoundWork, type FoundWorks } from './structure'

/** The address a page gives for itself. Sites forward ("site.com" to "www.site.com", an old domain to a new one). */
function pageOrigin(html: string): string | null {
  const head = parseHtml(html.slice(0, 200_000))
  const canonical = byTag(head, 'link').find((link) => /^canonical$/i.test(link.attrs.rel ?? ''))
  const address = canonical?.attrs.href ?? metaOf(head, 'og:url') ?? ''
  return /^https?:\/\//i.test(address) ? siteOrigin(address) : null
}

export type StepListener = (step: SiteStep, state: SiteStepState) => void

/** An address without the invisible marks that Arabic texts put around it. */
const visible = (input: string): string => input.replace(/[\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim()

/** What was typed as a whole address: people leave out "https://". */
export const withScheme = (input: string): string => visible(input).replace(/^(?![a-z][a-z\d+.-]*:)/i, 'https://')

/** "paper-moon.example/x" → "https://paper-moon.example"; null for anything that is not a public web address. */
export function siteOrigin(input: string): string | null {
  try {
    const url = new URL(withScheme(input))
    // "site.com." is the same place.
    const host = url.hostname.replace(/\.+$/, '')
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) return null
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /(?:^|\.)(?:localhost|local|lan|home|internal|test|invalid|onion)$/i.test(host)) return null
    return `https://${host}`
  } catch {
    return null
  }
}

const siteName = (html: string, host: string): string => {
  const said = metaOf(parseHtml(html), 'og:site_name'), named = said && said.length <= 40 ? plainName(said) : null
  const label = host.replace(/^www\./, '').split('.').slice(0, -1).pop() ?? host
  return named && named.length >= 2 ? named : label.charAt(0).toUpperCase() + label.slice(1)
}

const siteLanguage = (html: string): SourceInfo['language'] => {
  const root = parseHtml(html)
  const arabic = (textOf(root).match(/[\u0600-\u06ff]/g) ?? []).length
  return arabic > 300 || /^ar/i.test(byTag(root, 'html')[0]?.attrs.lang ?? '') ? 'ar' : 'en'
}

const key = (url: string): string => url.replace(/\/$/, '')
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

/** "/ar" from "paper-moon.example/ar": sites with one start page per language. */
const languagePath = (input: string): string | undefined =>
  /^(?:https?:\/\/)?[^/]+(\/(?:ar|en|ar-[a-z]{2}))(?:[/?#]|$)/i.exec(visible(input))?.[1]

/** Longest time spent looking for a site's catalog and search addresses. */
const LIST_BUDGET_MS = 25_000
const SEARCH_BUDGET_MS = 30_000
/** And for what makes a site better than readable: nobody waits long for that. */
const MORE_BUDGET_MS = 20_000
/** So many works show somebody that this is the site they meant. */
export const SAMPLES = 5
/** A page with fewer covers than this is not a catalog. */
const MIN_WORKS = 4
/** A map with fewer works is one of something else. */
const MAPPED_WORKS = 20
/** Fewer images than this is a cover and an advert, not a chapter. */
const MIN_PAGES = 5
/** Narrower pages cannot be read comfortably, upscaled or not. */
const MIN_WIDTH = 500
/** A chapter of a novel is longer than what manga sites write under their pages. */
const MIN_LETTERS = 2000
/** So many works have to open from the first chapter to the newest: many a site gives a few chapters and keeps the others for its app. */
const WHOLE_WORKS = 2
/** And so many get a chance to: a site mixes novels, locked and empty chapters. */
const MOST_WORKS = 5
/** The pictures of a page that lists chapters or works, by their addresses. */
const COVER = /(?:^|[/_-])(?:covers?|posters?|thumbs?|thumbnails?)(?=[/_.-]|$)/i

class Stop extends Error {
  constructor(readonly problem: SiteProblem) { super(problem) }
}

/** A few such works slip into any big catalog and are hidden there; a fifth of it says what the site is for. */
const tooMany = (count: number, total: number): boolean => count >= 3 && count >= total * 0.2

const problemOf = (error: unknown): SiteProblem | null =>
  error instanceof LookupError && error.code === 'certificate' ? 'certificate'
    : error instanceof LookupError && error.code === 'human-check' ? 'human-check' : null

/** Is nothing of it asked for on the pages of the site, but all of it at a name below: "https://api.{host}/works"? Then its start page is not needed, and says nothing about it. */
const isBelowSite = ({ list, search, work, chapters, pages }: SiteRecipe, base: string): boolean =>
  [list, work, chapters?.at, pages, search ?? list].every((at) => !!at && ownForm(at, base).startsWith('https://'))

/** `given`: how it is read, as somebody has found out before. Then it only has to be proved. */
export async function checkSite(input: string, options: AddedSiteOptions, onStep: StepListener = () => {}, given?: SiteRecipe): Promise<SiteCheck> {
  const origin = siteOrigin(input)
  if (!origin) return { ok: false, problem: 'bad-address', works: [] }
  const samples: SampleWork[] = []
  let running: SiteStep = 'open'
  /** The site said no to a page of this step. */
  let turnedAway = false
  const start = (step: SiteStep) => { running = step; turnedAway = false; onStep(step, 'running') }
  const homePath = languagePath(input)
  const recipe: SiteRecipe = given ? { ...given, render: [...given.render] } : { render: [], works: '', list: null, search: null, ...(homePath ? { home: homePath } : {}) }
  let base = origin
  const reader = (): AddedSiteConnector =>
    new AddedSiteConnector({ id: `custom:${new URL(base).hostname.replace(/^www\./, '')}`, name: '', baseUrl: base, language: 'en', recipe }, { ...options, lists: undefined })
  const trial: Trial = {
    site: reader, recipe, now: options.now ?? Date.now,
    // Whatever is found besides the works themselves is asked for again and again.
    isOpen: async (url) => await options.mayAsk?.(url, 'list' satisfies PagePurpose) ?? true,
    isText: async (url) => { const text = await reader().novelChapter(url); return lengthOf(text) >= MIN_LETTERS && !isScrambled(text) }
  }
  const human = <T>(fallback: T) => (error: unknown): T => {
    const problem = problemOf(error)
    if (problem) throw new Stop(problem)
    turnedAway ||= error instanceof LookupError && error.code === 'refused'
    return fallback
  }
  /** Plain request first; the hidden browser only when that shows nothing. */
  const worksAt = async (url: string): Promise<{ html: string; found: FoundWorks | null }> => {
    let best: { html: string; found: FoundWorks | null } = { html: '', found: null }
    for (const finished of options.render ? [false, true] : [false]) {
      const site = reader()
      const html = await site.page(url, 'list', finished).catch(human(''))
      // The site can forward to another host ("www.", a new domain): that one is the site.
      base = pageOrigin(html) ?? base
      const found = html ? findWorks(html, new URL(new URL(url).pathname, `${base}/`).href) : null
      if ((found?.works.length ?? 0) > (best.found?.works.length ?? 0) || !best.html) best = { html, found }
      if ((best.found?.works.length ?? 0) >= MIN_WORKS) { if (finished) recipe.render.push('list'); break }
    }
    return best
  }

  try {
    start('open')
    const homeUrl = (given?.home && address(ownForm(given.home, base), base)) ?? new URL(homePath ?? '/', `${base}/`).href
    const isBelow = !!given && isBelowSite(given, origin)
    const start0 = given ? { html: isBelow ? '' : await reader().page(homeUrl, 'list').catch(human('')), found: null } : await worksAt(homeUrl)
    if (given) base = pageOrigin(start0.html) ?? base
    if (!start0.html && !isBelow) throw new Stop(turnedAway ? 'refused' : 'unreachable')
    onStep('open', 'ok')

    start('works')
    let { found } = start0
    if (given) {
      const { items } = await reader().browse(1).catch(human({ items: [] as SourceMangaSummary[] }))
      found = { pattern: recipe.works, works: items.map(({ url, title, thumbnail }) => ({ url, title, cover: thumbnail })) }
      if (turnedAway && !items.length) throw new Stop('refused')
    } else if ((found?.works.length ?? 0) < MIN_WORKS) {
      // The start page can be a landing page: look where such sites keep their catalog.
      for (const path of ['manga', 'series', 'library', 'browse', 'home', 'latest']) {
        const here = (await worksAt(`${base}/${path}`)).found
        if ((here?.works.length ?? 0) >= MIN_WORKS) { found = here; recipe.home = `/${path}`; break }
      }
    }
    if (!found || found.works.length < MIN_WORKS) throw new Stop('no-works')
    recipe.works = found.pattern
    const works = found.works
    if (isExplicitSite(start0.html) || tooMany(works.filter((work) => isExplicitTitle(work.title)).length, works.length)) throw new Stop('explicit-site')
    if (!given) recipe.list = await findList(reader(), recipe, base, nextPieces(start0.html, homeUrl))
    samples.push(...works.flatMap(({ title, cover }) => (cover && !isExplicitTitle(title) ? [{ title, cover, latestChapter: null }] : [])).slice(0, SAMPLES))
    onStep('works', 'ok')

    start('search')
    if (!given) recipe.search = await findSearch(reader(), recipe, base, start0.html, works)
    if (!given && !recipe.search) recipe.index = await findIndex(reader(), recipe, base)
    onStep('search', recipe.search || recipe.index ? 'ok' : 'missing')

    start('chapters')
    let sample: { count: number; width: number } | null = null
    let chaptersSeen = false
    let gaps = false
    let read = 0
    let refused = 0
    /** Works that opened at every chapter that was tried, and works that did so at some of them. */
    const whole = { pages: 0, text: 0 }
    const partly = { pages: 0, text: 0 }
    const known = new Set(works.flatMap((work) => (work.cover ? [work.cover] : [])))
    const samplesOf = works.filter((entry) => !isExplicitTitle(entry.title))
    if (!given && samplesOf.length) await learnChapters(trial, samplesOf[0].url)
    for (const work of samplesOf.slice(0, MOST_WORKS)) {
      let details = await reader().details(work.url).catch(human<SourceMangaDetails | null>(null))
      if (!details?.chapters.length && options.render && !chaptersSeen && !recipe.render.includes('work')) {
        recipe.render.push('work')
        details = await reader().details(work.url).catch(human<SourceMangaDetails | null>(null))
        if (!details?.chapters.length) recipe.render.pop()
      }
      if (!details?.chapters.length) continue
      read++
      // Not proof of a readable site, but it counts towards what kind of site this is.
      if (details.genres.some(isExplicitGenre)) { refused++; continue }
      if (!chaptersSeen) { chaptersSeen = true; onStep('chapters', 'ok'); start('pages') }
      const { chapters } = details
      const open = unlocked(chapters)
      if (!open.length) continue
      if (!given && !sample && !whole.text) await learnPages(trial, open[open.length - 1].url)
      const site = reader()
      const tried = { read: 0, not: 0 }
      let kind: 'pages' | 'text' = 'pages'
      for (const chapter of new Set([open[open.length - 1], open[Math.floor(open.length / 2)], open[0]])) {
        // Sold, though its row does not say so: that is no fault of the site.
        let sold = false
        const failed = <T>(fallback: T) => (error: unknown): T => { sold ||= error instanceof LookupError && error.code === 'locked'; return human(fallback)(error) }
        const isNovel = (tried.read === 0 || kind === 'text') && await isText(site, chapter.url).catch(failed(false))
        const pages = isNovel || kind === 'text' || sold ? null : await tryChapter(site, chapter.url, known, tried.read === 0).catch(failed(null))
        if (isNovel) kind = 'text'
        sample ??= pages
        if (isNovel || pages) tried.read++
        else if (!sold) tried.not++
      }
      if (!tried.read) continue
      if (tried.not) partly[kind]++; else whole[kind]++
      if (whole[kind] + partly[kind] === 1) gaps ||= missingChapters(chapters) > Math.max(4, chapters.length * 0.2) || (beginsLate(chapters) !== null && await allBeginLate(samplesOf.slice(samplesOf.indexOf(work) + 1), (url) => reader().details(url).catch(human(null))))
      if (whole[kind] >= WHOLE_WORKS) break
    }
    if (refused >= 3 && refused >= read / 2) throw new Stop('explicit-site')
    if (!chaptersSeen) throw new Stop(turnedAway ? 'refused' : 'no-chapters')
    const kind = whole.pages + partly.pages ? 'pages' : 'text'
    if (!whole[kind] && !partly[kind]) throw new Stop(turnedAway ? 'refused' : 'no-pages')
    if (kind === 'text') recipe.novels = true
    if (!given) {
      const end = Date.now() + MORE_BUDGET_MS, startPage = { html: start0.html, url: homeUrl }
      await learnClock(trial, startPage)
      const listed = await learnNewest(trial, startPage)
      if (Date.now() < end) await learnKinds(trial, startPage, listed)
      if (Date.now() < end) await learnPopular(trial, startPage, listed)
    }
    onStep('pages', 'ok')

    const site: SiteDefinition = {
      id: `custom:${new URL(base).hostname.replace(/^www\./, '')}`, name: siteName(start0.html, new URL(base).hostname),
      baseUrl: base, language: siteLanguage(start0.html), recipe
    }
    return { ok: true, site, works: samples, ...(sample ? { pageWidth: sample.width, samplePages: sample.count } : { novels: true }), gaps, ...(partly[kind] > whole[kind] ? { partly: true } : {}) }
  } catch (error) {
    onStep(running, 'failed')
    return { ok: false, problem: error instanceof Stop ? error.problem : problemOf(error) ?? 'unreachable', works: samples }
  }
}

/** One list that begins in the middle says little: a story can have been taken over there. Do the next two begin late as well? */
async function allBeginLate(works: FoundWork[], read: (url: string) => Promise<SourceMangaDetails | null>): Promise<boolean> {
  let late = 0
  for (const work of works.slice(0, 4)) {
    const chapters = (await read(work.url))?.chapters ?? []
    if (!chapters.length) continue
    if (beginsLate(chapters) === null) return false
    if (++late === 2) return true
  }
  return late > 0
}

/** A chapter that is a long text and hardly any pictures. */
async function isText(site: AddedSiteConnector, url: string): Promise<boolean> {
  const { pages, novels } = site.site.recipe
  // Its text can lie somewhere else than on the page of the chapter, or in data. Where nobody said that there is text, none is no news.
  if (pages) {
    const text = await site.novelChapter(url).catch((error: unknown) => { if (novels) throw error; return null })
    return !!text && lengthOf(text) >= MIN_LETTERS && !isScrambled(text)
  }
  const html = await site.page(url, 'chapter')
  if (findPages(html, url).length >= MIN_PAGES) return false
  const text = textOnPage(html, url)
  return !!text && lengthOf(text) >= MIN_LETTERS && !isScrambled(text)
}

const SCRIPTS = ['Latin', 'Arabic', 'Cyrillic', 'Greek', 'Hebrew', 'Han', 'Hangul', 'Hiragana', 'Katakana'].map((name) => new RegExp(`\\p{Script=${name}}`, 'u'))
/** Some sites mix the letters of several scripts into every word, and draw them right with a font of their own. No other program can read that. */
export function isScrambled(text: NovelText): boolean {
  const words = text.blocks.flatMap((block) => (block.k === 'p' ? block.t.match(/\p{L}{2,}/gu) ?? [] : [])).slice(0, 2000)
  // Chinese and Japanese signs stand together in one text, and so do they with a Latin word or two.
  const mixed = words.filter((word) => { const [latin, arabic, cyrillic, greek, hebrew, han, hangul, ...kana] = SCRIPTS.map((script) => script.test(word)); return [latin, arabic, cyrillic, greek, hebrew, hangul, han || kana.some(Boolean)].filter(Boolean).length > 1 })
  return mixed.length > words.length * 0.3
}

/** Reads one chapter and three of its images, or one; null when it is not a proper chapter. */
async function tryChapter(site: AddedSiteConnector, url: string, covers: ReadonlySet<string>, closely: boolean): Promise<{ count: number; width: number } | null> {
  const images = (await site.chapterPages(url)).images.filter((image) => !covers.has(image))
  if (images.length < MIN_PAGES || images.filter((image) => COVER.test(new URL(image).pathname)).length > images.length / 2) return null
  const widths: number[] = []
  for (const image of closely ? [images[0], images[Math.floor(images.length / 2)], images[images.length - 1]] : [images[Math.floor(images.length / 2)]]) {
    const size = await site.fetchImage(image).then((data) => imageSize(data.bytes)).catch(() => null)
    if (size) widths.push(size.width)
  }
  return widths.length >= (closely ? 2 : 1) && median(widths) >= MIN_WIDTH ? { count: images.length, width: median(widths) } : null
}

/** The address of the full catalog: page 1 and page 2 must both list works, and different ones. `said`: where the start page itself goes on. */
async function findList(site: AddedSiteConnector, recipe: SiteRecipe, base: string, said: string[]): Promise<string | null> {
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  const candidates = [
    ...said, `/${at}/?page={n}&order=update`, `/${at}/page/{n}/?m_orderby=latest`, `/${at}?page={n}`, `/page/{n}/`, `/?page={n}`,
    `/latest?page={n}`, `/browse?page={n}`, `/library?page={n}`, `/manga-list?page={n}`, `/${at}/list?page={n}`
  ]
  const end = Date.now() + LIST_BUDGET_MS
  for (const list of [...new Set(candidates)]) {
    if (Date.now() > end) return null
    const works: FoundWork[][] = []
    for (const page of [1, 2]) {
      const url = new URL(list.replace('{n}', String(page)), `${base}/`).href
      const html = await site.page(url, 'list').catch((error) => { const problem = problemOf(error); if (problem) throw new Stop(problem); return '' })
      works.push(html ? findWorks(html, url, recipe.works)?.works ?? [] : [])
      if (works[0].length < 6) break
    }
    if (works.length < 2 || works[1].length < 6) continue
    const first = new Set(works[0].map((work) => key(work.url)))
    const fresh = works[1].filter((work) => !first.has(key(work.url))).length
    const covered = works[1].filter((work) => work.cover).length
    if (fresh >= works[1].length / 2 && covered >= works[1].length / 2) return list
  }
  return null
}

/** One page that lists the whole catalog, or the map a site gives to search engines: its titles can be searched here when the site's own search cannot. */
async function findIndex(site: AddedSiteConnector, recipe: SiteRecipe, base: string): Promise<string | undefined> {
  const map = `/${recipe.works.split('/')[0]}-sitemap.xml`
  if (worksInMap(await site.page(`${base}${map}`, 'list', false).catch(() => ''), `${base}${map}`, recipe.works).length >= MAPPED_WORKS) return map
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  for (const path of ['/browse', `/${at}`, '/manga-list', '/library']) {
    const url = `${base}${path}`
    const html = await site.page(url, 'list', false).catch(() => '')
    if (html && (findWorks(html, url, recipe.works)?.works.length ?? 0) >= 100) return path
  }
  return undefined
}

/** Made with WordPress, and not with the theme that has an address of its own for this. */
const isPlainWordPress = (html: string): boolean => /\/wp-(?:content|includes)\//.test(html) && !/wp-manga|madara/i.test(html)

/** A search that finds a known work by a word of its title, and finds nothing for nonsense. */
async function findSearch(site: AddedSiteConnector, recipe: SiteRecipe, base: string, home: string, works: FoundWork[]): Promise<string | null> {
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  const probes = works.slice(2).concat(works.slice(0, 2)).flatMap((work) => { const word = work.title.match(/[\p{L}\p{N}]{5,}/gu)?.sort((x, y) => y.length - x.length)[0]; return word ? [{ work, word }] : [] })
  if (!probes.length) return null
  let said = searchesOn(home, `${base}/`)
  const own = said.length ? null : searchPageOn(home, `${base}/`)
  if (own) said = searchesOn(await site.page(own, 'search').catch(() => ''), own)
  const prefix = recipe.home && languagePath(`x${recipe.home}`) ? recipe.home : ''
  const candidates = [
    ...said, ...(isPlainWordPress(home) ? ['/?s={q}'] : []), '/?s={q}&post_type=wp-manga', '/search?q={q}', `/${at}?q={q}`, `/${at}?search={q}`,
    `${prefix}/browse?query={q}`, '/search?query={q}', '/browse?keyword={q}', '/browse?search={q}', '/?s={q}',
    '/search?keyword={q}', '/search?s={q}', `/${at}?title={q}`, '/search/{q}', '/library?search={q}'
  ]
  /** Does it count the pages of its search as those of its list? */
  let isCounted = false
  const run = async (template: string, words: string, finished: boolean): Promise<FoundWork[]> => {
    const url = address(ownForm(template, base), base, { words })
    const html = url ? await site.page(url, 'search', finished).catch(() => '') : ''
    isCounted = vcomicsPage(html) !== null
    return html ? findWorks(html, url!, recipe.works)?.works ?? [] : []
  }
  /** Does it find this work, and nothing for nonsense? */
  const finds = async (template: string, { work, word }: (typeof probes)[number], finished: boolean): Promise<string | null> => {
    const hits = await run(template, word, finished), isPaged = isCounted
    const found = new Set(hits.map((hit) => key(hit.url)))
    if (!found.has(key(work.url))) return null
    // The start page takes any address of a search it does not have, and shows what it always shows.
    if (works.length >= MIN_WORKS * 2 && works.filter((one) => found.has(key(one.url))).length > works.length * 0.8) return null
    const nonsense = await run(template, 'zxqvwk', finished)
    if (nonsense.length >= hits.length && nonsense.length > 0) return null
    if (finished) recipe.render.push('search')
    // Some know their works by Latin letters alone, and answer every other word with their whole list.
    else if (siteLanguage(home) === 'ar' && (await run(template, 'ظضغطثذ', false)).length >= Math.max(MIN_WORKS, nonsense.length + 1)) recipe.searchWords = 'latin'
    return isPaged ? `${template}&page={n}` : template
  }
  const end = Date.now() + SEARCH_BUDGET_MS
  for (const finished of site.canRender ? [false, true] : [false]) {
    // The hidden browser is slow: it only tries the usual addresses.
    for (const template of [...new Set(candidates)].slice(0, finished ? 8 : undefined)) {
      // What the site itself calls its search deserves more than one word: it may not know one of them.
      for (const probe of probes.slice(0, said.includes(template) && !finished ? 3 : 1)) {
        if (Date.now() > end) return null
        const found = await finds(template, probe, finished)
        if (found) return found
      }
    }
  }
  return null
}
