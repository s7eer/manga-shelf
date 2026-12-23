import type { SourceMangaSummary } from '../../../shared/sources'

/** The pages of one site, or of one search on it, that were loaded so far. */
export interface SitePages {
  items: SourceMangaSummary[]
  /** How many works the first page had. */
  first: number
  page: number
  more: boolean
  at: number
}

/** Add a site's next page to what is known. A work that moved down a page since is not listed twice. */
export function joinPages(old: SitePages | null, items: SourceMangaSummary[], page: number, more: boolean, at: number): SitePages {
  const seen = new Set(old?.items.map((item) => item.url))
  const fresh = items.filter((item) => !seen.has(item.url) && seen.add(item.url))
  return {
    items: [...(old?.items ?? []), ...fresh],
    first: old?.first ?? fresh.length,
    page,
    more: more && fresh.length > 0,
    at
  }
}
