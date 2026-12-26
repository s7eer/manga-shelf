/**
 * How a site is read, as it counts. A recipe is data that anybody can have written, so each of its fields is looked at: what does not
 * check out is left out, and the rest counts. Where its addresses lead is looked at once more when they are asked for (addresses.ts).
 */
import { isWorkKind } from '../shared/kinds'
import { DATA_NAMES, type PagePurpose, type SiteChapters, type SiteList, type SiteRecipe, type SiteVolumes } from '../shared/sites'
import { hasPages, isAddress, LONGEST_ADDRESS, ownForm } from './sources/addresses'
import { isPath } from './sources/data-path'

const PURPOSES: PagePurpose[] = ['list', 'search', 'work', 'chapter']
const fieldsOf = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? raw as Record<string, unknown> : {})
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null)

/** An address of the site. Some recipes have it whole: "https://site.com/list?page={n}". */
function place(value: unknown): string | null {
  const said = text(value, LONGEST_ADDRESS)
  const origin = /^https?:\/\/[^/?#{}\s]+/i.exec(said ?? '')?.[0]
  if (!said || (origin ? !URL.canParse(origin) : /^[a-z][a-z\d+.-]*:/i.test(said) && !said.startsWith('https://{host}/'))) return null
  return isAddress(ownForm(said, origin ?? 'https://site')) ? said : null
}
const joined = (value: unknown): string | null => { const said = place(value); return said?.includes('{ids}') ? said : null }

/** What the addresses of its works look like: "works/*". It is a place on the site, so no other site can be hidden in it. */
function family(value: unknown): string | null {
  const said = text(value, 200)?.replace(/^\/(?!\/)/, '')
  return said && /^[^\s/\\?][^\s\\?]*$/.test(said) && !said.includes('//') && !/^[a-z][a-z\d+.-]*:/i.test(said) ? said : null
}

/** The fields that have something, in this order. */
const known = <T extends object>(fields: T): { [Name in keyof T]?: NonNullable<T[Name]> } =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined)) as { [Name in keyof T]?: NonNullable<T[Name]> }
const flag = (value: unknown): true | null => (value === true ? true : null)

function readList(raw: unknown): SiteList | null {
  const { at, under, byViews, works, chapters, apart } = fieldsOf(raw)
  const address = place(at)
  return address ? { at: address, ...known({ under: text(under, 100), byViews: flag(byViews), works: joined(works), chapters: joined(chapters), apart: flag(apart) }) } : null
}

function readChapters(raw: unknown): SiteChapters | null {
  const { at, send, else: other, chapter } = fieldsOf(raw)
  const address = place(at), lasting = place(chapter)
  if (!address) return lasting ? { chapter: lasting } : null
  return { at: address, ...known({ send: typeof send === 'string' && send.length <= LONGEST_ADDRESS ? send.trim() : null, else: place(other), chapter: lasting }) }
}

const pathIn = (value: unknown): string | null => { const path = text(value, 200); return path && isPath(path) ? path : null }

function readData(raw: unknown): SiteRecipe['data'] | null {
  const said = fieldsOf(raw)
  const paths = DATA_NAMES.flatMap((name) => { const path = Object.hasOwn(said, name) ? pathIn(said[name]) : null; return path ? [[name, path]] : [] })
  return paths.length ? Object.fromEntries(paths) : null
}

function readVolumes(raw: unknown): SiteVolumes | null {
  const { at, also, covers, cover, small, volume, language, file } = fieldsOf(raw)
  const chapters = place(at), list = place(covers)
  const found = {
    ...(chapters ? known({ at: chapters, also: place(also) }) : {}),
    ...(list ? known({ covers: list, cover: place(cover), small: place(small), volume: pathIn(volume), language: pathIn(language), file: pathIn(file) }) : {})
  }
  return chapters || list ? found : null
}

/** What the address of a picture is made of can also begin with a host that the data names. */
const pictureAt = (value: unknown): string | null => { const said = text(value, 300); return said && /^(?:\{@[\w$.:-]+\}|\/(?![/\\])|https:\/\/)[^\s\\]*$/.test(said) ? said : null }

export function normalizeRecipe(raw: unknown): SiteRecipe | null {
  const item = fieldsOf(raw)
  const works = family(item.works)
  if (!works) return null
  const list = place(item.list), search = place(item.search), find = place(item.find)
  return {
    render: Array.isArray(item.render) ? PURPOSES.filter((purpose) => (item.render as unknown[]).includes(purpose)) : [],
    works,
    list: list && hasPages(list) ? list : null,
    search: search?.includes('{q}') ? search : null,
    ...known({
      index: place(item.index), home: place(item.home), newest: text(item.newest, 100), more: readList(item.more), popular: readList(item.popular),
      kind: isWorkKind(item.kind) ? item.kind : null, zone: typeof item.zone === 'string' && /^[+-]\d\d:\d\d$/.test(item.zone) ? item.zone : null,
      tiny: text(item.tiny, 40), full: text(item.full, 40), coverAt: place(item.coverAt), firstPage: Number.isInteger(item.firstPage) ? item.firstPage as number : null,
      novels: flag(item.novels), comicsOnly: flag(item.comicsOnly), alsoNovels: flag(item.alsoNovels), novelList: place(item.novelList), about: place(item.about),
      chapters: readChapters(item.chapters), pages: place(item.pages), work: place(item.work), data: readData(item.data), pageAt: pictureAt(item.pageAt),
      searchWords: item.searchWords === 'plain' || item.searchWords === 'latin' ? item.searchWords : null, openly: flag(item.openly), steady: text(item.steady, 40),
      nameMark: text(item.nameMark, 100), rawNames: flag(item.rawNames), find: find?.includes('{q}') ? find : null, everyName: flag(item.everyName), sureKinds: flag(item.sureKinds),
      volumes: readVolumes(item.volumes)
    }),
    ...(item.dated === false ? { dated: false as const } : {})
  }
}
