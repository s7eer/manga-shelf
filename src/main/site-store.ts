/**
 * The sites the reader added, and which ready-made sites are hidden, in
 * userData/sites.json. A damaged file never blocks the app: entries that do not
 * check out are left out, and a copy of the list takes the place of one that
 * cannot be read (kept-file.ts).
 */
import { isSourceId } from '../shared/sources'
import type { PagePurpose, SiteDefinition, SiteRecipe } from '../shared/sites'
import { KeptFile } from './kept-file'
import { CarriedFields, type Shape } from './library-carry'

export interface StoredSites {
  sites: SiteDefinition[]
  /** Ready-made sites the reader removed. */
  hidden: string[]
}

/** What a later version notes about a site stays with it. A recipe is one value: learned anew, nothing of the old one belongs to it. */
const SHAPE: Shape = { names: () => ['sites'], list: { sites: { names: (site) => [`site ${String(site.id)}`] } }, skip: ['version'] }

const PURPOSES: PagePurpose[] = ['list', 'search', 'work', 'chapter']
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null)

export function normalizeRecipe(raw: unknown): SiteRecipe | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const works = text(item.works, 200)
  if (!works) return null
  const list = text(item.list, 300)
  const search = text(item.search, 300)
  return {
    render: Array.isArray(item.render) ? PURPOSES.filter((purpose) => (item.render as unknown[]).includes(purpose)) : [],
    works,
    list: list?.includes('{n}') ? list : null,
    search: search?.includes('{q}') ? search : null,
    ...(text(item.index, 300) ? { index: text(item.index, 300)! } : {}),
    ...(text(item.home, 100) ? { home: text(item.home, 100)! } : {}),
    ...(text(item.newest, 100) ? { newest: text(item.newest, 100)! } : {}),
    ...(text(item.tiny, 40) ? { tiny: text(item.tiny, 40)! } : {}),
    ...(typeof item.firstPage === 'number' && Number.isInteger(item.firstPage) ? { firstPage: item.firstPage } : {}),
    ...(item.novels === true ? { novels: true as const } : {})
  }
}

export function normalizeSite(raw: unknown): SiteDefinition | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const recipe = normalizeRecipe(item.recipe)
  const name = text(item.name, 60)
  const baseUrl = text(item.baseUrl, 300)
  if (!recipe || !name || !baseUrl || !isSourceId(item.id) || !item.id.startsWith('custom:') || !/^https?:\/\/[^/]+$/.test(baseUrl) || !URL.canParse(baseUrl)) return null
  return {
    id: item.id as SiteDefinition['id'], name, baseUrl,
    language: item.language === 'ar' || item.language === 'multi' ? item.language : 'en', recipe
  }
}

/** `became` notes which entry of the file is which site. */
export function normalizeSites(raw: unknown, became = new Map<object, object>()): StoredSites {
  const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const sites: SiteDefinition[] = []
  for (const value of Array.isArray(item.sites) ? item.sites : []) {
    const site = normalizeSite(value)
    if (!site || sites.some((other) => other.id === site.id)) continue
    sites.push(site)
    became.set(value as object, site)
  }
  return { sites, hidden: (Array.isArray(item.hidden) ? item.hidden : []).filter((id): id is string => isSourceId(id)) }
}

const isList = (raw: unknown): boolean => { const { sites, hidden } = (raw ?? {}) as Record<string, unknown>; return Array.isArray(sites) || Array.isArray(hidden) }

export class SiteStore {
  private readonly kept: KeptFile
  private data: StoredSites
  private carried = new CarriedFields()
  private lost: boolean

  constructor(file: string) {
    this.kept = new KeptFile(file, isList)
    const { raw, lost } = this.kept.readAtStart()
    const became = new Map<object, object>()
    this.data = normalizeSites(raw, became)
    if (raw !== undefined) this.carried = new CarriedFields(raw, this.data, became, SHAPE)
    this.lost = lost
  }

  /** What the person should hear about their sites, once. */
  takeNotice(): string | undefined {
    if (!this.lost) return undefined
    this.lost = false
    return 'The list of sites you added was damaged and could not be restored. Add them again in Sites.'
  }

  get(): StoredSites {
    return this.data
  }

  save(next: StoredSites): void {
    const whole = structuredClone(next)
    this.carried.putBack(whole)
    this.kept.write({ version: 1, ...whole }, true)
    this.data = next
  }
}
