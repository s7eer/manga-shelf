/**
 * What an added site says to a library that asks for a work of its own: works by a name in any language, the chapters of each
 * volume, and covers of volumes. Only where its recipe has a place for it (`volumes`, `everyName`).
 */
import type { PagePurpose, SiteRecipe } from '../../shared/sites'
import type { SourceInfo, SourceMangaSummary } from '../../shared/sources'
import type { NamedWork, VolumeChapters, VolumeCover } from '../../shared/volume-lists'
import { classifyError, LookupError } from '../lookup'
import { hasPages, stepOf, type Filling } from './addresses'
import type { VolumeSite } from './base'
import { dataOf, goesOn, picture, type DataReader } from './data-answers'
import { coversIn, namedWorksIn, volumesIn } from './data-volumes'

/** A list of covers has no more pages than this: six hundred of them are read. */
const MOST_PAGES = 6
/** Whoever does not answer now does not answer the next question either. */
const NO_ANSWER = new Set(['offline', 'timeout', 'rate-limited'])

export interface AskSite {
  /** The whole address, or a failure where something of it is not known. */
  at(text: string, filling: Filling): string
  page(url: string, purpose: PagePurpose): Promise<string>
  /** The works on a page of a search. */
  read(answer: string, url: string): SourceMangaSummary[]
  data(): DataReader
  image(url: string): Promise<{ bytes: Uint8Array }>
}

const byPage = ({ url, title, names = [] }: SourceMangaSummary): NamedWork => ({ url, title, names: [title, ...names], aniList: null, year: null })

export class VolumesOfSite implements VolumeSite {
  constructor(readonly info: SourceInfo, private readonly recipe: SiteRecipe, private readonly ask: AskSite) {}

  get hasChapters(): boolean { return !!this.recipe.volumes?.at }
  get hasCovers(): boolean { return !!this.recipe.volumes?.covers }

  async called(title: string): Promise<NamedWork[]> {
    const at = this.recipe.find ?? this.recipe.search
    if (!at) return []
    const url = this.ask.at(at, { words: title }), answer = await this.ask.page(url, 'search'), data = dataOf(answer)
    return data === undefined ? this.ask.read(answer, url).map(byPage) : namedWorksIn(data, this.ask.data())
  }

  async chapters(work: string): Promise<VolumeChapters[][]> {
    const { at, also } = this.recipe.volumes ?? {}
    const lists: VolumeChapters[][] = []
    let failed: unknown
    for (const text of [at, also]) {
      if (!text) continue
      try {
        const volumes = volumesIn(dataOf(await this.ask.page(this.ask.at(text, { url: work }), 'work')))
        if (volumes.length) lists.push(volumes)
      } catch (error) {
        failed = error
        if (NO_ANSWER.has(classifyError(error))) break
      }
    }
    if (failed && !lists.length) throw failed
    return lists
  }

  async covers(work: string): Promise<VolumeCover[]> {
    const { volumes } = this.recipe, reader = this.ask.data()
    if (!volumes?.covers) return []
    const found: VolumeCover[] = []
    for (let page = 1; page <= MOST_PAGES; page++) {
      const data = dataOf(await this.ask.page(this.ask.at(volumes.covers, { url: work, page }), 'work'))
      const covers = coversIn(data, volumes, (said) => {
        const whole = (text: string): string | null => { try { return this.ask.at(text, { url: work, said }) } catch { return null } }
        const url = volumes.cover ? whole(volumes.cover) : picture(said('file') ?? undefined, reader.home), small = volumes.small && whole(volumes.small)
        return url ? { url, ...(small ? { small } : {}) } : null
      })
      found.push(...covers)
      if (!hasPages(volumes.covers) || !goesOn(data, { page, count: covers.length, step: stepOf(volumes.covers) ?? Math.max(1, covers.length) })) break
    }
    return found
  }

  async picture({ url, small }: VolumeCover, whole = false): Promise<Uint8Array | null> {
    for (const address of whole || !small ? [url] : [small, url]) {
      try {
        return (await this.ask.image(address)).bytes
      } catch (error) {
        // It has no copy of this one, or not the cover itself. Whatever else is wrong is wrong with all of them.
        if (!(error instanceof LookupError) || !['not-found', 'refused'].includes(error.code)) throw error
      }
    }
    return null
  }
}
