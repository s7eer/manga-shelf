/** One made-up site that is read through a recipe, for tests that need nothing but its answers. */
import { AddedSiteConnector, type AddedSiteOptions } from '../src/main/sources/added-site'
import type { SourceFetcher } from '../src/main/sources/base'
import type { SiteDefinition, SiteRecipe } from '../src/shared/sites'

export const QUICK = { minIntervalMs: 0, maxRetries: 0, backoffMs: 0 }
/** The theme most sites of comics have, Madara: its search alone says that. */
export const THEME = { works: 'manga/*', list: '/manga/page/{n}/', search: '/?s={q}&post_type=wp-manga' }

type More = Partial<Omit<SiteDefinition, 'recipe' | 'baseUrl'>> & Partial<AddedSiteOptions>
export function madeUpSite(host: string, recipe: Partial<SiteRecipe>, fetch: SourceFetcher, { id = `custom:${host}`, name = host, language = 'en', ...options }: More = {}): AddedSiteConnector {
  return new AddedSiteConnector({ id, name, baseUrl: `https://${host}`, language, recipe: { render: [], works: 'manga/*', list: null, search: null, ...recipe } }, { ...QUICK, ...options, fetch })
}
