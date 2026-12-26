/**
 * Works out more of a recipe than where the works, the list and the search of a site are: parts of its pages that are loaded
 * later, the newest works with their times, what is read most, and whether it has novels beside its comics. A finding of
 * learn-site.ts or page-pieces.ts only counts when the site was read with it, and better than without.
 */
import { unlocked } from '../../shared/chapter-order'
import type { SiteDefinition, SiteRecipe } from '../../shared/sites'
import type { SourceMangaSummary } from '../../shared/sources'
import { AddedSiteConnector } from './added-site'
import { address, hasPages, ownForm } from './addresses'
import { clockOf, headingsOn, lastingAddress, namesMoments, newestOn, popularOn, saysNewest } from './learn-site'
import { isMadara, MADARA_LIST, mostReadOn, pageAddress } from './list-pages'
import { textOnPage } from './novel-text'
import { chapterPieces, pagePieces, templateOf } from './page-pieces'
import { routerData } from './router-data'
import { SiteWorks } from './site-works'
import { findChapters, findPages } from './structure'

/** A site while its recipe is worked out: `site` reads it with what is known so far. */
export interface Trial {
  site: () => AddedSiteConnector
  recipe: SiteRecipe
  /** Is this address open to programs? */
  isOpen: (url: string) => Promise<boolean>
  /** Is there a chapter of text at this address? */
  isText: (url: string) => Promise<boolean>
  now: () => number
}

/** So many are a list, and fewer an advert. */
const FEW = 5
const LIST = 8
/** Fewer pictures than this are no chapter. */
const MIN_PAGES = 5
const MOST_TRIES = 3
const nothing = (): null => null

/* ---------- parts of a page ---------- */

/** The chapters of a work can come from an address of their own, and each of them can have one that lasts longer than the one it shows. */
export async function learnChapters({ site, recipe, isOpen }: Trial, workUrl: string): Promise<void> {
  if (recipe.chapters) return
  const html = await site().page(workUrl, 'work').catch(() => '')
  const own = html ? findChapters(html, workUrl) : []
  for (const piece of html ? chapterPieces(html, workUrl).slice(0, MOST_TRIES) : []) {
    const at = templateOf(piece, workUrl, site().info.baseUrl)
    if (!at || !await isOpen(piece)) continue
    recipe.chapters = { at }
    const found = await site().details(workUrl).catch(nothing)
    if (found && found.chapters.length > own.length) return
    delete recipe.chapters
  }
  const chapter = lastingAddress(html, workUrl, own.map(({ url }) => url))
  if (chapter) recipe.chapters = { chapter }
}

/** Pages that a script puts into a chapter, from an address below its own. */
export async function learnPages({ site, recipe, isOpen }: Trial, chapterUrl: string): Promise<void> {
  if (recipe.pages || recipe.render.includes('chapter')) return
  const html = await site().page(chapterUrl, 'chapter', false).catch(() => '')
  if (!html || findPages(html, chapterUrl).length >= MIN_PAGES || textOnPage(html, chapterUrl)) return
  for (const piece of pagePieces(html, chapterUrl).slice(0, MOST_TRIES)) {
    const at = templateOf(piece, chapterUrl, site().info.baseUrl)
    if (!at || !await isOpen(piece)) continue
    recipe.pages = at
    if (((await site().chapterPages(chapterUrl).catch(nothing))?.images.length ?? 0) >= MIN_PAGES) return
    delete recipe.pages
  }
}

/* ---------- its lists ---------- */

const timed = (items: SourceMangaSummary[]): number => items.filter(({ latestAt }) => latestAt !== undefined).length
/** The last change first, but for a few. */
function isByTime(items: SourceMangaSummary[]): boolean {
  const times = items.flatMap(({ latestAt }) => latestAt ?? [])
  return times.length > 1 && times.slice(1).filter((time, index) => time <= times[index] + 60_000).length >= (times.length - 1) * 0.8
}
const isByName = (items: SourceMangaSummary[]): boolean => items.length >= LIST && items.slice(1).filter(({ title }, index) => title.localeCompare(items[index].title) >= 0).length >= (items.length - 1) * 0.95
const sameAs = (items: SourceMangaSummary[], others: SourceMangaSummary[]): number => { const known = new Set(others.map(({ url }) => url)); return items.filter(({ url }) => known.has(url)).length }

export interface StartPage {
  html: string
  url: string
}

/** So long the parts of a start page are read. A large page takes its time for each of them. */
const PARTS_MS = 3000

/** What a part of the start page has, under its words. The app goes on between two of them. */
async function partsOf(trial: Trial, { html, url }: StartPage, headings: string[]): Promise<{ under: string; items: SourceMangaSummary[] }[]> {
  const { site, recipe, now } = trial
  const works = new SiteWorks({ ...site().site, recipe } as SiteDefinition, () => site().info.baseUrl, now), parts: { under: string; items: SourceMangaSummary[] }[] = []
  for (const until = performance.now() + PARTS_MS; parts.length < headings.length && performance.now() < until; await new Promise((done) => { setImmediate(done) })) {
    const under = headings[parts.length]
    parts.push({ under, items: works.read(html, url, { under }) })
  }
  return parts
}

/** Do these stand in the order of their last change, or under words that say so? One that is sold brings its work up, and is not what can be read. */
const isNewest = ({ under, items }: { under: string; items: SourceMangaSummary[] }): boolean => {
  const open = items.filter(({ sold }) => !sold)
  return timed(items) >= LIST && timed(items) >= items.length * 0.8 && ((open.length >= FEW && isByTime(open)) || saysNewest(under))
}
const named = (items: SourceMangaSummary[]): number => items.filter(({ latestChapter }) => latestChapter).length

/** A page with the newest works and nothing else: its address, with {n} when it has several. */
async function newestPage({ site, recipe, isOpen, now }: Trial, start: StartPage): Promise<{ at: string; items: SourceMangaSummary[] } | null> {
  const { baseUrl } = site().info, works = new SiteWorks({ ...site().site, recipe }, () => baseUrl, now)
  const read = async (path: string): Promise<SourceMangaSummary[]> => { const url = `${baseUrl}${path}`; return await isOpen(url) ? works.read(await site().page(url, 'list').catch(() => ''), url) : [] }
  for (const path of newestOn(start.html, start.url, recipe.works).slice(0, MOST_TRIES)) {
    const items = await read(`${path}?page=1`)
    if (!isNewest({ under: path, items })) continue
    const next = await read(`${path}?page=2`)
    return { at: next.length >= FEW && sameAs(next, items) * 2 < next.length ? `${path}?page={n}` : path, items }
  }
  return null
}

/** Where its list says no times, the newest works may stand on its start page, or on a page of their own. Answers with what the list has. */
export async function learnNewest(trial: Trial, start: StartPage): Promise<SourceMangaSummary[]> {
  const { site, recipe } = trial
  const listed = (await site().browse(1).catch(nothing))?.items ?? []
  // Every site with the theme Madara has such a list at the same address. Without a list these are all the works of its start page, whatever they stand there for.
  if (recipe.more || isMadara(recipe) || (timed(listed) * 2 > listed.length && (recipe.list || isByTime(listed)))) return listed
  const home = recipe.home ?? '/'
  const parts = (await partsOf(trial, start, headingsOn(start.html, start.url, recipe.works).all)).map((part) => ({ ...part, at: home }))
  // Of two parts with the same works the smaller one is meant: the larger one goes on behind it.
  const [part] = parts.filter(isNewest).sort((a, b) => timed(b.items) - timed(a.items) || a.items.length - b.items.length)
  const page = part ? null : await newestPage(trial, start)
  // Without times the order alone is better than none.
  const best: { at: string; under?: string; items: SourceMangaSummary[] } | undefined = part ?? page ?? parts.find(({ under, items }) => saysNewest(under) && named(items) >= LIST)
  if (best) {
    const { at, under, items } = best
    const isApart = !!recipe.list && !hasPages(at) && (items.length < listed.length - 2 || sameAs(items, listed) * 2 < items.length)
    recipe.more = { at, ...(under ? { under } : {}), ...(isApart ? { apart: true as const } : {}) }
  } else if (recipe.list && !timed(listed) && isByName(listed)) recipe.dated = false
  return listed
}

/** How its clock stands, where its lists need that. Only a site made with WordPress says it. */
export async function learnClock({ site, recipe, isOpen }: Trial, start: StartPage): Promise<void> {
  if (recipe.zone || !/\/wp-(?:content|includes)\//.test(start.html)) return
  const { baseUrl } = site().info, about = `${baseUrl}/wp-json/`
  const list = isMadara(recipe) ? new URL(pageAddress(MADARA_LIST, 1), `${baseUrl}/`).href : null
  if (!namesMoments(start.html) && !(list && namesMoments(await site().page(list, 'list').catch(() => '')))) return
  const zone = await isOpen(about) ? clockOf(await site().page(about, 'list', false).catch(() => '')) : null
  if (zone) recipe.zone = zone
}

/** What is read most: an order of the list of works, a page of its own, or a part of the start page. The theme Madara and the platform VComics have it at the same place everywhere. */
export async function learnPopular(trial: Trial, start: StartPage, listed: SourceMangaSummary[]): Promise<void> {
  const { site, recipe, isOpen, now } = trial, { baseUrl } = site().info
  if (recipe.popular || isMadara(recipe) || routerData(start.html)) return
  const isOther = (items: SourceMangaSummary[]): boolean => items.filter(({ thumbnail }) => thumbnail).length >= FEW && !items.slice(0, FEW).every(({ url }, index) => url === listed[index]?.url)
  const list = recipe.list && address(ownForm(pageAddress(recipe.list, 1), baseUrl), baseUrl)
  const orders = list ? mostReadOn(await site().page(list, 'list').catch(() => ''), list).map((url) => ownForm(url, baseUrl)) : []
  for (const at of [...new Set([...orders, ...popularOn(start.html, start.url, recipe.works)])].slice(0, MOST_TRIES + orders.length)) {
    const url = new URL(at, `${baseUrl}/`).href
    if (!await isOpen(url)) continue
    const html = await site().page(url, 'list').catch(() => '')
    if (html && isOther(new SiteWorks({ ...site().site, recipe }, () => baseUrl, now).read(html, url))) { recipe.popular = { at }; return }
  }
  const part = (await partsOf(trial, start, headingsOn(start.html, start.url, recipe.works).popular)).find(({ items }) => isOther(items))
  if (part) recipe.popular = { at: recipe.home ?? '/', under: part.under }
}

/* ---------- novels beside comics ---------- */

/** Its novels alone, on a site built with VComics: these stand among the newest works only now and then. */
async function novelsAlone({ site, recipe }: Trial, start: StartPage): Promise<{ at: string; items: SourceMangaSummary[] } | null> {
  if (!routerData(start.html)) return null
  const at = `/${recipe.works.replace(/\/\*$/, '')}?seriesType=NOVEL&page={n}`
  const trial = new AddedSiteConnector({ ...site().site, recipe: { ...recipe, alsoNovels: true, novelList: at } }, site().options)
  const items = (await trial.browse(1, 'novel').catch(nothing))?.items ?? []
  return items.length ? { at, items } : null
}

/** A site of comics that calls some of its works novels: are they read here as well? If not they are left out of its lists. */
export async function learnKinds(trial: Trial, start: StartPage, listed: SourceMangaSummary[]): Promise<void> {
  const { site, recipe, isText } = trial
  if (recipe.novels || recipe.alsoNovels || recipe.comicsOnly) return
  const alone = await novelsAlone(trial, start)
  const novels = alone?.items ?? listed.filter(({ kind }) => kind === 'novel')
  if (!novels.length) return
  recipe.alsoNovels = true
  for (const { url } of novels.slice(0, MOST_TRIES)) {
    const open = unlocked((await site().details(url).catch(nothing))?.chapters ?? [])
    if (!open.length || !await isText(open[open.length - 1].url).catch(() => false)) continue
    if (alone && alone.items.length >= FEW) recipe.novelList = alone.at
    return
  }
  delete recipe.alsoNovels
  recipe.comicsOnly = true
}
