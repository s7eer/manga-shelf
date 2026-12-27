/**
 * The works in the answers of one site, as a list shows them: out of the cards of a page, out of the data that came with it,
 * or out of an answer that is nothing but data. What a list said of a work (its cover, its name, its kind) is remembered,
 * because a map of the site, a chapter or the page of the work itself may not say it.
 */
import { comicKindIn, type WorkKind } from '../../shared/kinds'
import type { SiteDefinition } from '../../shared/sites'
import type { SourceMangaSummary } from '../../shared/sources'
import { nameKey } from '../../shared/title-key'
import { address, stepOf } from './addresses'
import { readCards, workKeyOf } from './cards'
import { dataOf, goesOn, htmlInData, ownPage, type DataReader } from './data-answers'
import { namesOf } from './data-names'
import { newestById, worksInData, type DataWork, type ListOptions } from './data-works'
import { partUnder } from './list-pages'
import { named } from './other-names'
import { readPageData } from './page-data'
import { isMap, worksInMap } from './site-map'
import { findWorks } from './structure'
import { vcomicsCatalog, vcomicsFamous, vcomicsList, type ListedWork } from './vcomics'

/** The copies WordPress cuts out of a picture say their size: "cover-175x238.jpg" was "cover.jpg". */
const CUT_OUT = /(?<=\/wp-content\/uploads\/.*)-(\d{2,3})x\d{2,4}(?=\.(?:jpe?g|png|webp|avif)$)/i
/** Narrower than this a cover is blurred where it is shown large. */
const SHARP = 300
/** A name of fewer letters says too little to be found inside another one. */
const SHORTEST_NAME = 8
/** Covers and addresses kept at most, before they are all forgotten. */
const MOST_COVERS = 2000
/** The signs that some novels have in place of every space: "The^Silver^Road". */
const SIGNS = /\p{L}[%^&(_]\p{L}/u
/** What nobody sees, or what turns a line around: a name from a page is one plain line. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff0-\uffff]+/g

/** Do both lie at the same host? */
function isBeside(url: string, other: string): boolean {
  const [one, two] = [url, other].map((address) => (URL.canParse(address) ? new URL(address) : null))
  return !!one && !!two && one.origin === two.origin && !one.username
}

interface Ranked { item: SourceMangaSummary; rank?: number; views?: number }

export class SiteWorks {
  /** Covers by work, as its lists showed them: not every page of a work names its own. */
  private readonly covers = new Map<string, string>()
  /** The small copy of a cover, by the large one it was made of. */
  private readonly copies = new Map<string, string>()
  /** The names of works, as lists have written them: a map only has their addresses. */
  private readonly titles = new Map<string, string>()
  /** And what kind of work they have called them. */
  private readonly kinds = new Map<string, WorkKind>()
  /** Works of which a list said more than their name. */
  private readonly known = new Set<string>()
  private readonly ownWord: RegExp | null

  constructor(private readonly site: SiteDefinition, private readonly home: () => string, private readonly now: () => number) {
    const { nameMark } = site.recipe
    this.ownWord = nameMark ? new RegExp(`[\\s_-]+(?:${nameMark.split('|').map((word) => word.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean).join('|')})$`, 'iu') : null
  }

  /** How the data of the site is read. */
  get data(): DataReader {
    const { recipe } = this.site
    return { home: this.home(), works: recipe.works, names: namesOf(recipe), now: this.now(), ...(recipe.coverAt ? { coverAt: recipe.coverAt } : {}) }
  }

  /** Its works, in the order of the page. `url`: where it was asked for. */
  read(answer: string, url: string, options: ListOptions = {}): SourceMangaSummary[] {
    return this.ranked(answer, url, options).map(({ item }) => item)
  }

  /** Does a list in data go on behind this page? Null for a page, which has links for that. */
  goesOn(answer: string, at: string, page: number, count: number): boolean | null {
    const data = dataOf(answer)
    return data === undefined ? null : goesOn(data, { page, count, step: stepOf(at) ?? Math.max(count, 1) })
  }

  /** What a page says is read most: a list in its data, or the part of it under these words. */
  famous(answer: string, url: string, under?: string): SourceMangaSummary[] {
    const said = vcomicsCatalog(answer, this.now()) ? null : vcomicsFamous(answer, this.now())
    if (said) return this.fromPlatform(said).map(({ item }) => item)
    const works = this.ranked(answer, url, { under })
    // Where its data has a rank for each of them, that is their order.
    const isRanked = works.filter(({ rank }) => rank !== undefined).length * 2 > works.length
    return (isRanked ? works.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity)) : works).map(({ item }) => item)
  }

  ranked(answer: string, url: string, options: ListOptions = {}): Ranked[] {
    this.forgetSome()
    const data = dataOf(answer)
    if (data !== undefined) {
      const found = worksInData(data, this.data, options)
      const piece = found.length ? null : htmlInData(data)
      return piece ? this.onPage(piece, url) : this.readable(found).map((work) => ({ item: this.fromData(work) }))
    }
    const part = options.under ? partUnder(answer, options.under) : answer
    const own = vcomicsList(part, this.now())
    return own ? this.fromPlatform(own) : this.onPage(part, url)
  }

  private forgetSome(): void {
    if (this.covers.size > MOST_COVERS) this.covers.clear()
    if (this.titles.size > MOST_COVERS) { this.titles.clear(); this.kinds.clear() }
    if (this.known.size > MOST_COVERS) this.known.clear()
  }

  private onPage(html: string, url: string): Ranked[] {
    const { works: pattern, zone, comicsOnly } = this.site.recipe
    const works = findWorks(html, url, pattern)?.works ?? []
    if (!works.length) return []
    const cards = readCards(html, url, pattern, { now: this.now(), zone })
    const data = readPageData(html, this.now())
    return works.map((work) => {
      const thumbnail = this.fullCover(work.cover)
      const known = data?.(work.url, work.title)
      const { latestChapter = null, latestAt, latestBy, ...card } = cards.get(workKeyOf(work.url)) ?? {}
      // The data has the moment itself, a card only words for it.
      const newest = known?.latestAt !== undefined ? {} : { latestChapter, ...(latestAt === undefined ? {} : { latestAt }), ...(latestBy === undefined ? {} : { latestBy }) }
      const { rank, kind, views, ...said } = { ...card, ...newest, ...known }
      return { rank, views, item: this.noted({ sourceId: this.site.id, url: work.url, title: this.plainName(work.title), thumbnail, latestChapter: null, ...said, ...this.kindOr(kind), ...named(work.names ?? []) }) }
    }).filter(({ item }) => !comicsOnly || item.kind !== 'novel')
  }

  /** Works out of the pages of a platform whose data says everything (vcomics.ts). */
  private fromPlatform(works: ListedWork[]): Ranked[] {
    const { works: pattern, comicsOnly, rawNames } = this.site.recipe
    return works.flatMap(({ slug, title, cover, rank, kind, latestChapter = null, ...said }) => {
      // As the site writes it in its links and on its map: "a-road%3A-the-king's-crown!".
      const path = pattern.replace('*', () => (rawNames ? slug : encodeURIComponent(slug)))
      const url = rawNames ? `${this.home()}/${path}` : ownPage(`/${path}`, this.home())
      if (!url) return []
      const item = this.noted({ sourceId: this.site.id, url, title, thumbnail: cover, latestChapter, ...said, ...this.kindOr(kind) }, kind)
      return comicsOnly && kind === 'novel' ? [] : [{ rank, item }]
    })
  }

  /** Novels of some sites cannot be read here. */
  private readable<T extends { kind?: WorkKind }>(works: T[]): T[] {
    return this.site.recipe.comicsOnly ? works.filter(({ kind }) => kind !== 'novel') : works
  }

  private fromData({ id: _id, latestId: _latest, cover, title, latestChapter, kind, ...said }: DataWork): SourceMangaSummary {
    return this.noted({ sourceId: this.site.id, title: this.plainName(title), thumbnail: this.fullCover(cover), latestChapter: latestChapter ?? null, ...said, ...this.kindOr(kind) }, kind)
  }

  /** A list in data whose entries name works or chapters by their number alone, with what the site says of these: `ask` brings the answer for so many of them. */
  async joined(answer: string, { under, works, chapters }: { under?: string; works?: string; chapters?: string }, ask: (at: string, ids: string[]) => Promise<string>): Promise<SourceMangaSummary[]> {
    const data = dataOf(answer)
    const listed = worksInData(data, this.data, { under, ofChapters: !!works })
    if (works) {
      const said = new Map(this.readable(worksInData(dataOf(await ask(works, listed.map(({ id }) => id))), this.data)).map((work) => [work.id, work]))
      return listed.flatMap(({ id, latestChapter, latestAt, latestBy }) => { const work = said.get(id); return work ? [this.fromData({ ...work, latestChapter, ...(latestAt === undefined ? {} : { latestAt }), ...(latestBy === undefined ? {} : { latestBy }) })] : [] })
    }
    const ids = listed.flatMap(({ latestId }) => latestId ?? [])
    // Without that answer the works are listed all the same.
    const newest = chapters && ids.length ? newestById(dataOf(await ask(chapters, ids).catch(() => '')), this.data) : null
    return this.readable(listed).map((work) => this.fromData({ ...work, ...newest?.get(work.latestId) }))
  }

  /** The whole catalog of a site, out of one page or its map. A map says nothing but addresses: the rest is what lists have said. */
  catalog(answer: string, url: string): SourceMangaSummary[] {
    const { recipe } = this.site
    const cover = (work: string): string | null => this.covers.get(work) ?? (recipe.coverAt ? address(recipe.coverAt, this.home(), { url: work }) : null)
    const items = isMap(url) ? worksInMap(answer, url, recipe.works).map((work) => ({ sourceId: this.site.id, url: work.url, title: work.title, thumbnail: work.cover, latestChapter: null })) : this.read(answer, url)
    return items.map((item) => (item.thumbnail ? item : { ...item, thumbnail: cover(item.url) }))
  }

  /** The works of a whole catalog with these words in their name, as the site's lists write it, or as their address does. */
  called(words: string, all: SourceMangaSummary[]): SourceMangaSummary[] {
    const wanted = words.split(/\s+/).map(nameKey).filter(Boolean)
    if (!wanted.length) return []
    const readable = this.site.recipe.comicsOnly ? all.filter((item) => !this.isNovel(item)) : all
    const works = readable.map((item) => { const title = this.titles.get(item.url) ?? item.title; return { item: { ...item, title, ...this.kindOr(item.kind ?? this.kinds.get(item.url)) }, keys: [nameKey(item.title), nameKey(title)] } })
    const found = works.filter(({ keys }) => wanted.every((word) => keys.some((key) => key.includes(word))))
    // "Omniscient Reader's Viewpoint" lies at ".../omniscient-reader".
    const short = found.length ? [] : works.filter(({ keys: [key] }) => key.length >= SHORTEST_NAME && nameKey(words).startsWith(key))
    return [...found, ...short].map(({ item }) => item)
  }

  /** On a map nothing says that a work is a novel. The lists did, or its address does: "-novel", "-(novel)", "-novel-2". */
  private isNovel({ url }: SourceMangaSummary): boolean {
    const said = this.kinds.get(url)
    return said ? said === 'novel' : /novel\)?(?:-\d)?\/?$/i.test(new URL(url).pathname)
  }

  /** What a work is: a novel on a site of novels, else what is said of it, else what everything there is. */
  kindOr(said: WorkKind | null | undefined): { kind?: WorkKind } {
    const { novels, kind: usual } = this.site.recipe
    const kind = novels ? 'novel' : said ?? usual
    return kind ? { kind } : {}
  }

  /** Remembers what a list said of a work. `kind`: the one that it says itself. */
  private noted(said: SourceMangaSummary, kind?: WorkKind): SourceMangaSummary {
    // A chapter of a novel in Arabic is called so everywhere.
    const number = said.kind === 'novel' && this.site.language === 'ar' ? /^Chapter (\d+(?:\.\d+)?)$/.exec(said.latestChapter ?? '')?.[1] : undefined
    const item = number ? { ...said, latestChapter: `الفصل ${number}` } : said
    if (item.thumbnail) this.covers.set(item.url, item.thumbnail)
    this.titles.set(item.url, item.title)
    if (kind) this.kinds.set(item.url, kind)
    if (kind || item.genres?.length || comicKindIn(item.kind ?? '')) this.known.add(item.url)
    return item
  }

  /** Is there a work among these of which no list has said more than its name? */
  hasUnknown = (items: SourceMangaSummary[]): boolean => items.some(({ url }) => !this.known.has(url))

  coverOf = (url: string): string | null => this.covers.get(url) ?? null

  /** The name without the words a site writes behind it, and with its spaces, where signs stand in their place. */
  plainName(name: string): string {
    const clean = name.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim()
    const plain = !/\s/.test(clean) && SIGNS.test(clean) ? clean.replace(/[%^&(_-]+/g, ' ').trim() : clean
    return (this.ownWord && plain.replace(this.ownWord, '').trim()) || plain
  }

  /** The cover a tiny copy was made of. A moving one stays tiny: the real one can have fifty megabytes. */
  fullCover(cover: string | null): string | null {
    const { tiny, full: large = '' } = this.site.recipe
    if (!cover || /\.gif(?:$|\?)/i.test(cover)) return cover
    const made = tiny ? (large ? cover.replace(tiny, () => large) : cover.replace(`/${tiny}`, '/')) : Number(CUT_OUT.exec(cover)?.[1] ?? SHARP) < SHARP ? cover.replace(CUT_OUT, '') : cover
    // Another name of the same picture, and never the picture of somebody else.
    const full = made === cover || isBeside(made, cover) ? made : cover
    if (this.copies.size > MOST_COVERS) this.copies.clear()
    if (full !== cover) this.copies.set(full, cover)
    return full
  }

  /** The small copy it was made of, for a site that has thrown the large one away. */
  copyOf = (cover: string): string | undefined => this.copies.get(cover)
}
