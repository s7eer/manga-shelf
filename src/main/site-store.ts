/**
 * The sites the reader added, and which ready-made sites are hidden, in
 * userData/sites.json. A damaged file never blocks the app: entries that do not
 * check out are left out, and the last good copy is kept as .bak.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isSourceId } from '../shared/sources'
import type { PagePurpose, SiteDefinition, SiteRecipe } from '../shared/sites'

export interface StoredSites {
  sites: SiteDefinition[]
  /** Ready-made sites the reader removed. */
  hidden: string[]
}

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

export function normalizeSites(raw: unknown): StoredSites {
  const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const sites: SiteDefinition[] = []
  for (const value of Array.isArray(item.sites) ? item.sites : []) {
    const site = normalizeSite(value)
    if (site && !sites.some((other) => other.id === site.id)) sites.push(site)
  }
  return { sites, hidden: (Array.isArray(item.hidden) ? item.hidden : []).filter((id): id is string => isSourceId(id)) }
}

export class SiteStore {
  private data: StoredSites

  constructor(private readonly file: string) {
    const main = this.read(file)
    // A file that cannot be read is kept: the next save would write over it.
    if (!main && existsSync(file)) try { renameSync(file, `${file}.corrupt-${Date.now()}`) } catch { /* in use: then it stays where it is */ }
    this.data = main ?? this.read(`${file}.bak`) ?? { sites: [], hidden: [] }
  }

  private read(file: string): StoredSites | null {
    try {
      return existsSync(file) ? normalizeSites(JSON.parse(readFileSync(file, 'utf8'))) : null
    } catch {
      return null
    }
  }

  get(): StoredSites {
    return this.data
  }

  save(next: StoredSites): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = `${this.file}.${process.pid}.tmp`
    writeFileSync(temp, JSON.stringify({ version: 1, ...next }, null, 1), 'utf8')
    if (existsSync(this.file)) copyFileSync(this.file, `${this.file}.bak`)
    renameSync(temp, this.file)
    this.data = next
  }
}
