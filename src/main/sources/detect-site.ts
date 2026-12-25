/**
 * Works out how to read a site from nothing but its address, and proves it: a
 * site passes only when a real chapter gives real page images, or the text of a novel.
 */
import { unlocked } from '../../shared/chapter-order'
import { imageSize } from '../../shared/image-size'
import type { SiteCheck, SiteDefinition, SiteProblem, SiteRecipe, SiteStep, SiteStepState } from '../../shared/sites'
import type { SourceInfo, SourceMangaDetails } from '../../shared/sources'
import { isExplicitGenre, isExplicitSite, isExplicitTitle } from '../content-filter'
import { LookupError } from '../lookup'
import { metaOf } from './about-work'
import { AddedSiteConnector, type AddedSiteOptions } from './added-site'
import { byTag, parseHtml, textOf } from './html-tree'
import { lengthOf, textOnPage } from './novel-text'
import { beginsLate, findPages, findSearchForm, findWorks, missingChapters, type FoundWork, type FoundWorks } from './structure'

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

export function siteOrigin(input: string): string | null {
  const text = visible(input)
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`)
    const host = url.hostname
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) return null
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /(?:^|\.)(?:localhost|local|lan|home|internal|test|invalid|example|onion)$/i.test(host)) return null
    return `https://${host}`
  } catch {
    return null
  }
}

const siteName = (html: string, host: string): string => {
  const name = metaOf(parseHtml(html), 'og:site_name')
  const meta = name && name.length >= 2 && name.length <= 40 ? name : undefined
  const label = host.replace(/^www\./, '').split('.').slice(0, -1).pop() ?? host
  return (meta ?? label.charAt(0).toUpperCase() + label.slice(1)).trim()
}

const siteLanguage = (html: string): SourceInfo['language'] => {
  const root = parseHtml(html)
  const arabic = (textOf(root).match(/[\u0600-\u06ff]/g) ?? []).length
  return arabic > 300 || /^ar/i.test(byTag(root, 'html')[0]?.attrs.lang ?? '') ? 'ar' : 'en'
}

const key = (url: string): string => url.replace(/\/$/, '')
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0

const languagePath = (input: string): string | undefined =>
  /^(?:https?:\/\/)?[^/]+(\/(?:ar|en|ar-[a-z]{2}))(?:[/?#]|$)/i.exec(visible(input))?.[1]

/** Longest time spent looking for a site's catalog and search addresses. */
const LIST_BUDGET_MS = 25_000
const SEARCH_BUDGET_MS = 30_000
/** A page with fewer covers than this is not a catalog. */
const MIN_WORKS = 4
/** Fewer images than this is a cover and an advert, not a chapter. */
const MIN_PAGES = 5
/** Narrower pages cannot be read comfortably, upscaled or not. */
const MIN_WIDTH = 500
/** A chapter of a novel is longer than what manga sites write under their pages. */
const MIN_LETTERS = 2000
/** So many works made of text, and none of pictures: a site of novels. */
const TEXT_WORKS = 2

class Stop extends Error {
  constructor(readonly problem: SiteProblem) { super(problem) }
}

/** A few such works slip into any big catalog and are hidden there; a fifth of it says what the site is for. */
const tooMany = (count: number, total: number): boolean => count >= 3 && count >= total * 0.2

const problemOf = (error: unknown): SiteProblem | null =>
  error instanceof LookupError && error.code === 'human-check' ? 'human-check' : null

export async function checkSite(input: string, options: AddedSiteOptions, onStep: StepListener = () => {}): Promise<SiteCheck> {
  const origin = siteOrigin(input)
  if (!origin) return { ok: false, problem: 'bad-address', covers: [] }
  const covers: string[] = []
  let running: SiteStep = 'open'
  /** The site said no to a page of this step. */
  let turnedAway = false
  const start = (step: SiteStep) => { running = step; turnedAway = false; onStep(step, 'running') }
  const homePath = languagePath(input)
  const recipe: SiteRecipe = { render: [], works: '', list: null, search: null, ...(homePath ? { home: homePath } : {}) }
  let base = origin
  const reader = (): AddedSiteConnector =>
    new AddedSiteConnector({ id: `custom:${new URL(base).hostname.replace(/^www\./, '')}`, name: '', baseUrl: base, language: 'en', recipe }, options)
  const human = <T>(fallback: T) => (error: unknown): T => {
    if (problemOf(error)) throw new Stop('human-check')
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
    const homeUrl = new URL(homePath ?? '/', `${base}/`).href
    const start0 = await worksAt(homeUrl)
    if (!start0.html) throw new Stop(turnedAway ? 'refused' : 'unreachable')
    onStep('open', 'ok')

    start('works')
    let { found } = start0
    // The start page can be a landing page: look where such sites keep their catalog.
    if ((found?.works.length ?? 0) < MIN_WORKS) {
      for (const path of ['manga', 'series', 'library', 'browse', 'home', 'latest']) {
        const here = (await worksAt(`${base}/${path}`)).found
        if ((here?.works.length ?? 0) >= MIN_WORKS) { found = here; recipe.home = `/${path}`; break }
      }
    }
    if (!found || found.works.length < MIN_WORKS) throw new Stop('no-works')
    recipe.works = found.pattern
    const works = found.works
    if (isExplicitSite(start0.html) || tooMany(works.filter((work) => isExplicitTitle(work.title)).length, works.length)) throw new Stop('explicit-site')
    recipe.list = await findList(reader(), recipe, base)
    covers.push(...works.flatMap((work) => (work.cover ? [work.cover] : [])).slice(0, 4))
    onStep('works', 'ok')

    start('search')
    recipe.search = await findSearch(reader(), recipe, base, start0.html, works)
    if (!recipe.search) recipe.index = await findIndex(reader(), recipe, base)
    onStep('search', recipe.search || recipe.index ? 'ok' : 'missing')

    start('chapters')
    let sample: { count: number; width: number } | null = null
    let texts = 0
    let chaptersSeen = false
    let gaps = false
    let read = 0
    let refused = 0
    // A site mixes novels, locked and empty chapters: up to five works get a chance to show real pages.
    const samplesOf = works.filter((entry) => !isExplicitTitle(entry.title))
    for (const work of samplesOf.slice(0, 5)) {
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
      const samples = [...new Set([open[open.length - 1], open[Math.floor(open.length / 2)]])]
      const text = await isText(reader(), samples[0].url).catch(human(false))
      if (text) texts++
      else for (const chapter of samples) {
        sample = await tryChapter(reader(), chapter.url).catch(human(null))
        if (sample) break
      }
      if (sample || texts >= TEXT_WORKS) {
        gaps = missingChapters(chapters) > Math.max(4, chapters.length * 0.2) || (beginsLate(chapters) !== null && await allBeginLate(samplesOf.slice(samplesOf.indexOf(work) + 1), (url) => reader().details(url).catch(human(null))))
        break
      }
    }
    if (refused >= 3 && refused >= read / 2) throw new Stop('explicit-site')
    if (!chaptersSeen) throw new Stop(turnedAway ? 'refused' : 'no-chapters')
    if (!sample && !texts) throw new Stop(turnedAway ? 'refused' : 'no-pages')
    onStep('pages', 'ok')
    if (!sample) recipe.novels = true

    const site: SiteDefinition = {
      id: `custom:${new URL(base).hostname.replace(/^www\./, '')}`, name: siteName(start0.html, new URL(base).hostname),
      baseUrl: base, language: siteLanguage(start0.html), recipe
    }
    return { ok: true, site, covers, ...(sample ? { pageWidth: sample.width, samplePages: sample.count } : { novels: true }), gaps }
  } catch (error) {
    onStep(running, 'failed')
    return { ok: false, problem: error instanceof Stop ? error.problem : problemOf(error) ?? 'unreachable', covers }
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
  const html = await site.page(url, 'chapter')
  if (findPages(html, url).length >= MIN_PAGES) return false
  const text = textOnPage(html, url)
  return !!text && lengthOf(text) >= MIN_LETTERS
}

/** Reads one chapter and three of its images; null when it is not a proper chapter. */
async function tryChapter(site: AddedSiteConnector, url: string): Promise<{ count: number; width: number } | null> {
  const { images } = await site.chapterPages(url)
  if (images.length < MIN_PAGES) return null
  const widths: number[] = []
  for (const image of [images[0], images[Math.floor(images.length / 2)], images[images.length - 1]]) {
    const size = await site.fetchImage(image).then((data) => imageSize(data.bytes)).catch(() => null)
    if (size) widths.push(size.width)
  }
  return widths.length >= 2 && median(widths) >= MIN_WIDTH ? { count: images.length, width: median(widths) } : null
}

/** The address of the full catalog: page 1 and page 2 must both list works, and different ones. */
async function findList(site: AddedSiteConnector, recipe: SiteRecipe, base: string): Promise<string | null> {
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  const candidates = [
    `/${at}/?page={n}&order=update`, `/${at}/page/{n}/?m_orderby=latest`, `/${at}?page={n}`, `/page/{n}/`, `/?page={n}`,
    `/latest?page={n}`, `/browse?page={n}`, `/library?page={n}`, `/manga-list?page={n}`, `/${at}/list?page={n}`
  ]
  const end = Date.now() + LIST_BUDGET_MS
  for (const list of [...new Set(candidates)]) {
    if (Date.now() > end) return null
    const works: FoundWork[][] = []
    for (const page of [1, 2]) {
      const url = new URL(list.replace('{n}', String(page)), `${base}/`).href
      const html = await site.page(url, 'list').catch((error) => { if (problemOf(error)) throw new Stop('human-check'); return '' })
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

/** One page that lists the whole catalog: its titles can be searched here when the site's own search cannot. */
async function findIndex(site: AddedSiteConnector, recipe: SiteRecipe, base: string): Promise<string | undefined> {
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  for (const path of ['/browse', `/${at}`, '/manga-list', '/library']) {
    const url = `${base}${path}`
    const html = await site.page(url, 'list', false).catch(() => '')
    if (html && (findWorks(html, url, recipe.works)?.works.length ?? 0) >= 100) return path
  }
  return undefined
}

/** A search that finds a known work by a word of its title, and finds nothing for nonsense. */
async function findSearch(site: AddedSiteConnector, recipe: SiteRecipe, base: string, home: string, works: FoundWork[]): Promise<string | null> {
  const at = recipe.works.split('/').slice(0, -1).filter((part) => part !== '#').join('/') || 'manga'
  const probe = works.slice(2).concat(works.slice(0, 2)).map((work) => ({ work, word: work.title.match(/[\p{L}\p{N}]{5,}/gu)?.sort((a, b) => b.length - a.length)[0] })).find((entry) => entry.word)
  if (!probe?.word) return null
  const form = findSearchForm(home, `${base}/`)
  const prefix = recipe.home && languagePath(`x${recipe.home}`) ? recipe.home : ''
  const candidates = [
    ...(form ? [form.replace(base, '')] : []), '/?s={q}&post_type=wp-manga', '/search?q={q}', `/${at}?q={q}`, `/${at}?search={q}`,
    `${prefix}/browse?query={q}`, '/search?query={q}', '/browse?keyword={q}', '/browse?search={q}', '/?s={q}',
    '/search?keyword={q}', '/search?s={q}', `/${at}?title={q}`, '/search/{q}', '/library?search={q}'
  ]
  const run = async (template: string, words: string, finished: boolean): Promise<FoundWork[]> => {
    const url = new URL(template.replace('{q}', encodeURIComponent(words)), `${base}/`).href
    const html = await site.page(url, 'search', finished).catch(() => '')
    return html ? findWorks(html, url, recipe.works)?.works ?? [] : []
  }
  const end = Date.now() + SEARCH_BUDGET_MS
  for (const finished of site.canRender ? [false, true] : [false]) {
    // The hidden browser is slow: it only tries the usual addresses.
    for (const template of [...new Set(candidates)].slice(0, finished ? 8 : undefined)) {
      if (Date.now() > end) return null
      const hits = await run(template, probe.word, finished)
      if (!hits.some((hit) => key(hit.url) === key(probe.work.url))) continue
      const nonsense = await run(template, 'zxqvwk', finished)
      if (nonsense.length < hits.length || nonsense.length === 0) {
        if (finished) recipe.render.push('search')
        return template
      }
    }
  }
  return null
}
