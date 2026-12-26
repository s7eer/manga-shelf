/**
 * Which lists and searches of a site its robots.txt closes to programs. The app asks those by itself, again and again, so one that is
 * closed is not used. Looked at when a site is added, or read in another way from now on. What a person opens, a work or a chapter, is
 * opened as a browser opens it.
 */
import type { PagePurpose, SiteRecipe } from '../../shared/sites'
import { textUpTo } from '../read-up-to'
import { address, ownForm } from './addresses'
import type { SourceFetcher } from './base'
import { isClosed, readRobots, type RobotsRule } from './robots'

const MOST = 500 * 1024
const PATIENCE_MS = 10_000
/** What a recipe names of these. */
const LISTS = ['list', 'search', 'index', 'home', 'more', 'popular', 'novelList', 'about'] as const satisfies (keyof SiteRecipe)[]
/** As the first page would be asked for, some words and some work. */
const SOME = { page: 1, words: 'a', ids: ['a'], said: () => 'a' }

export class ClosedLists {
  private readonly rules = new Map<string, Promise<RobotsRule[]>>()

  constructor(private readonly fetch: SourceFetcher) {}

  /** May the app ask for this page of a site? */
  mayAsk = async (url: string, purpose: PagePurpose): Promise<boolean> => (purpose !== 'list' && purpose !== 'search') || !isClosed(await this.of(new URL(url).origin), url)

  /** A recipe with the lists and searches that are open. */
  async openOf(recipe: SiteRecipe, baseUrl: string): Promise<SiteRecipe> {
    const open = { ...recipe }
    for (const field of LISTS) {
      const said = recipe[field]
      const all = typeof said === 'object' && said !== null ? [said.at, said.works, said.chapters] : [said]
      const urls = all.filter((at) => typeof at === 'string').map((at) => address(ownForm(at, baseUrl), baseUrl, { ...SOME, url: `${baseUrl}/a/a/a` }))
      if ((await Promise.all(urls.map((url) => url !== null && this.mayAsk(url, 'list')))).every(Boolean)) continue
      if (field === 'list' || field === 'search') open[field] = null
      else delete open[field]
    }
    return open
  }

  /** Whoever has no such file, or does not give it, closes nothing. */
  private of(origin: string): Promise<RobotsRule[]> {
    const known = this.rules.get(origin)
    if (known) return known
    const rules = this.fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(PATIENCE_MS), headers: { 'User-Agent': 'MangaShelf/1.0' } })
      .then(async (answer) => (answer.ok ? readRobots(await textUpTo(answer, MOST)) : []), () => [])
      .catch(() => [])
    this.rules.set(origin, rules)
    return rules
  }
}
