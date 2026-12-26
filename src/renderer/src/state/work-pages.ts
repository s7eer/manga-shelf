/**
 * The pages of works on sites, as they were read last. Whoever comes back from the reader finds the page as they left it, in
 * the same moment, and a site that is chosen under "Where else it is" opens at once.
 */
import type { LookupResult } from '../../../shared/online'
import type { SourceId, SourceMangaDetails } from '../../../shared/sources'

const MOST = 24
const pages = new Map<string, SourceMangaDetails>()

export const pageKept = (url: string): SourceMangaDetails | null => pages.get(url) ?? null

export function keepPage(details: SourceMangaDetails): void {
  pages.delete(details.url)
  pages.set(details.url, details)
  if (pages.size > MOST) pages.delete(pages.keys().next().value!)
}

/** Asks its site for it. The main process keeps an answer for a few minutes, so this costs a site nothing when it was read just now. */
export async function askPage(sourceId: SourceId, url: string): Promise<LookupResult<SourceMangaDetails>> {
  const reply = await window.mangaShelf.sourceManga(sourceId, url)
  if (reply.ok) keepPage(reply.value)
  // It was taken down: what was known of it is not true any more.
  else if (reply.error === 'not-found') pages.delete(url)
  return reply
}
