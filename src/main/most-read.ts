/**
 * What is read most on each site, kept in userData/most-read.json: a site is asked for it
 * once a day, however often the app starts. A file that cannot be read only means that the
 * sites are asked again.
 */
import { promises as fsp } from 'node:fs'
import { isWorkKind } from '../shared/kinds'
import { isSourceId, type SourceMangaSummary } from '../shared/sources'

export interface KeptMostRead {
  /** When the site was asked. */
  at: number
  /** The address it had then: at another one it is asked again. */
  baseUrl: string
  /** Empty where the site has no such list. */
  items: SourceMangaSummary[]
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isAddress = (value: unknown): value is string => typeof value === 'string' && value.length < 3000 && /^https?:\/\//i.test(value)
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const words = (value: unknown): string[] => (Array.isArray(value) ? value.filter((word): word is string => typeof word === 'string' && word.length > 0 && word.length < 300) : [])

/** A work out of the file: what is not as it should be is left out. */
function readWork(raw: unknown): SourceMangaSummary[] {
  if (!isObject(raw) || !isSourceId(raw.sourceId) || !isAddress(raw.url) || typeof raw.title !== 'string' || !raw.title) return []
  const [genres, names, languages] = [words(raw.genres), words(raw.names), words(raw.languages)]
  return [{
    sourceId: raw.sourceId, url: raw.url, title: raw.title.slice(0, 500), thumbnail: isAddress(raw.thumbnail) ? raw.thumbnail : null,
    latestChapter: typeof raw.latestChapter === 'string' ? raw.latestChapter.slice(0, 300) : null,
    ...(isTime(raw.latestAt) ? { latestAt: raw.latestAt } : {}), ...(isTime(raw.latestBy) ? { latestBy: raw.latestBy } : {}),
    ...(isWorkKind(raw.kind) ? { kind: raw.kind } : {}), ...(genres.length ? { genres } : {}), ...(raw.adult === true ? { adult: true as const } : {}),
    ...(typeof raw.rating === 'string' ? { rating: raw.rating.slice(0, 40) } : {}), ...(names.length ? { names } : {}), ...(languages.length ? { languages } : {}),
    ...(isTime(raw.atLeast) ? { atLeast: raw.atLeast } : {})
  }]
}

export function readMostRead(raw: unknown): Map<string, KeptMostRead> {
  const sites = isObject(raw) && isObject(raw.sites) ? Object.entries(raw.sites) : []
  return new Map(sites.flatMap(([id, entry]): [string, KeptMostRead][] =>
    isSourceId(id) && isObject(entry) && isTime(entry.at) && isAddress(entry.baseUrl) && Array.isArray(entry.items)
      ? [[id, { at: entry.at, baseUrl: entry.baseUrl, items: entry.items.slice(0, 200).flatMap(readWork) }]] : []))
}

export class MostReadFile {
  private sites: Promise<Map<string, KeptMostRead>> | null = null
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {}

  private all(): Promise<Map<string, KeptMostRead>> {
    return this.sites ??= fsp.readFile(this.file, 'utf8').then((text) => readMostRead(JSON.parse(text)), () => new Map()).catch(() => new Map())
  }

  async get(site: string): Promise<KeptMostRead | null> {
    return (await this.all()).get(site) ?? null
  }

  /** One after the other. When it cannot be written, the site is asked again after the next start. */
  keep(site: string, entry: KeptMostRead): Promise<void> {
    this.writing = this.writing.then(async () => {
      const sites = await this.all()
      sites.set(site, entry)
      const part = `${this.file}.part`
      try {
        await fsp.writeFile(part, JSON.stringify({ version: 1, sites: Object.fromEntries(sites) }), 'utf8')
        await fsp.rename(part, this.file)
      } catch {
        await fsp.rm(part, { force: true }).catch(() => {})
      }
    })
    return this.writing
  }
}
