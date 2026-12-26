/**
 * Every chapter of a work, however its site gives them: on the page of the work, on further pages, behind a request that the
 * theme Madara makes, or at an address that the recipe names, in a page or in data.
 */
import type { SiteRecipe } from '../../shared/sites'
import type { SourceChapter } from '../../shared/sources'
import { address, formOf, hasPages, stepOf, type Filling } from './addresses'
import { bestList, dataOf, htmlInData, lastPageOf, type DataReader } from './data-answers'
import { chaptersInData, saidIn, uploadsInData } from './data-chapters'
import { parseHtml, walk } from './html-tree'
import { Rows, type ListPage, type LongLists } from './long-lists'
import { inOneLanguage, type Upload } from './one-language'
import { chapterPager, findChapters, missingChapters, type RowOptions } from './structure'

/** What is asked of the site for this. */
export interface ChapterSource {
  recipe: SiteRecipe
  home: string
  data: DataReader
  lists: LongLists
  /** Several pages of one list, a few at a time and in their order. `send`: what goes along with each of them, where they are asked for with POST. */
  together(urls: string[], send?: (index: number) => Record<string, string>): Promise<string[]>
  /** Throws where the site closes one of these to programs. A list that a recipe names is asked for again and again, like any other. */
  mayAsk(urls: string[]): Promise<void>
  /** The page of the work once its own scripts have run; null where there is no hidden browser. */
  finished: (() => Promise<string>) | null
}

/** What stands in a page under a name: the attribute of an element, or a value in its scripts (`"nonce":"a1b2"`). */
export function saidOnPage(html: string): (name: string) => string | null {
  return (name) => {
    let found: string | null = null
    const key = name.toLowerCase()
    walk(parseHtml(html), ({ attrs }) => { if (found === null && attrs[key]) found = attrs[key]; return found === null })
    if (found !== null || !/^[\w$-]+$/.test(name)) return found
    return new RegExp(`["']?(?<![\\w$-])${name.replace(/[$-]/g, '\\$&')}["']?\\s*[:=]\\s*["']([^"'<>\\\\]{1,200})["']`).exec(html)?.[1] ?? null
  }
}

interface Answered extends ListPage {
  uploads: Upload[]
}

/** The chapters in one answer of an address that has nothing but them. `page`: which one of its pages it is. `perPage`: so many stand on each, when the address counts them. */
function answered(answer: string, url: string, page: number, workUrl: string, perPage: number | null, { home, data: reader, recipe }: ChapterSource): Answered {
  const at = recipe.chapters?.chapter
  const data = dataOf(answer)
  const uploads = data === undefined ? [] : uploadsInData(data, reader, workUrl, at)
  const html = uploads.length ? '' : data === undefined ? answer : htmlInData(data) ?? ''
  const rows = uploads.length ? uploads.map(({ chapter }) => chapter) : findChapters(html, url, workUrl, { alone: true, ...(at ? { at: (said) => address(at, home, { url: workUrl, said }) } : {}) })
  // So many stand on a full page as on the first one, also those that are left out here.
  const step = uploads.length ? bestList(data, (entry) => entry).length : rows.length
  const pages = data === undefined || page > 1 ? undefined : lastPageOf(data, page, perPage ?? step)
  return { rows, uploads, isMixed: isMixed(uploads), isGone: !answer, ...(pages === undefined ? {} : { pages }) }
}

const isMixed = (uploads: readonly Upload[]): boolean => uploads.some(({ language, team }) => language !== null || team !== null)

/** The list at the address that the recipe names; empty where that has nothing. `send`: what goes along. */
async function listedAt(place: string, send: string | undefined, html: string, workUrl: string, own: SourceChapter[], source: ChapterSource): Promise<SourceChapter[]> {
  const { home, data: reader } = source
  const page = dataOf(html)
  const filling = (number: number): Filling => ({ url: workUrl, page: number, said: page === undefined ? saidOnPage(html) : saidIn(page, reader) })
  const at = (number: number): string | null => address(place, home, filling(number))
  const forms = (number: number): Record<string, string> | null | undefined => (send === undefined ? undefined : formOf(send, home, filling(number)))
  if (!at(1) || forms(1) === null) return []
  const all = new Map<string, Upload>()
  const ask = async (pages: number[]): Promise<ListPage[]> => {
    const urls = pages.map((number) => at(number)!)
    await source.mayAsk(urls)
    const answers = await source.together(urls, send === undefined ? undefined : (index) => forms(pages[index])!)
    return answers.map((answer, index) => {
      const { uploads, ...page } = answered(answer, urls[index], pages[index], workUrl, stepOf(place), source)
      for (const upload of uploads) if (!all.has(upload.chapter.url)) all.set(upload.chapter.url, upload)
      return page
    })
  }
  const list = hasPages(place) || hasPages(send ?? '') ? await source.lists.whole(workUrl, own, ask) : (await ask([1]))[0].rows
  return isMixed([...all.values()]) ? inOneLanguage([...all.values()]) : [...new Map(list.map((chapter) => [chapter.url, chapter])).values()]
}

const MANY = 0.15
const hasHoles = (chapters: SourceChapter[]): boolean => missingChapters(chapters) > Math.max(4, chapters.length * MANY)

/** How the address of a chapter is made, where its row does not have it. */
const chapterAt = (url: string, { recipe: { chapters: place }, home }: ChapterSource): RowOptions =>
  (place?.chapter ? { at: (said) => address(place.chapter!, home, { url, said }) } : {})

/** The chapters that stand in the page of the work itself. Nothing more is asked for. */
export async function chaptersOnPage(html: string, url: string, source: ChapterSource): Promise<SourceChapter[]> {
  const { recipe: { chapters: place }, data: reader } = source
  const data = dataOf(html)
  if (data === undefined) return findChapters(html, url, url, chapterAt(url, source))
  // Whatever else has a number there is no chapter, where these are known to be somewhere else.
  return place?.at ? [] : chaptersInData(data, reader, url, place?.chapter)
}

/** The whole chapter list of the work at `url`, whose page is `html`. */
export async function allChapters(html: string, url: string, source: ChapterSource): Promise<SourceChapter[]> {
  const { recipe, lists } = source
  const { chapters: place } = recipe
  const at = chapterAt(url, source)
  const data = dataOf(html)
  const rows = new Rows()
  rows.add(await chaptersOnPage(html, url, source))
  if (place?.at) {
    const own = rows.chapters
    const list = await listedAt(place.at, place.send, html, url, own, source)
    if (list.length || !place.else) return list.length ? list : own
    const other = await listedAt(place.else, undefined, html, url, own, source)
    return other.length ? other : own
  }
  if (data !== undefined) return rows.chapters
  if (/wp-manga|madara/i.test(html) && (rows.chapters.length < 2 || /manga-chapters-holder/.test(html) || hasHoles(rows.chapters))) {
    const base = `${url.replace(/\/?$/, '/')}ajax/chapters/`
    // Some installs answer in pages of 50; the rest ignore ?t= and repeat themselves. The page's own list stands when the request is not there.
    const ask = async (pages: number[]): Promise<ListPage[]> =>
      (await source.together(pages.map((page) => (page > 1 ? `${base}?t=${page}` : base)), () => ({}))).map((answer) => ({ rows: findChapters(answer, url) }))
    rows.add(await lists.whole(url, [], ask).catch(() => []))
  }
  const pager = chapterPager(html, url)
  if (pager) {
    const first: ListPage = { rows: rows.chapters, last: pager.last }
    const ask = async (pages: number[]): Promise<ListPage[]> => {
      if (pages[0] === 1) return [first]
      const urls = pages.map(pager.at)
      return (await source.together(urls)).map((answer, index) => ({ rows: findChapters(answer, urls[index], url, at), isGone: !answer, last: chapterPager(answer, url)?.last ?? pages[index] }))
    }
    rows.add(await lists.whole(url, first.rows, ask))
  }
  // A list with real gaps is usually cut short by a "Show more" button.
  if (source.finished && !recipe.render.includes('work') && hasHoles(rows.chapters)) rows.add(findChapters(await source.finished().catch(() => ''), url))
  return rows.chapters
}
