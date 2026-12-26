/** A work that is open on one site and read on another one. */
import { unlocked } from '../../../shared/chapter-order'
import { isNovel } from '../../../shared/kinds'
import type { SourceMangaDetails } from '../../../shared/sources'
import { nameKey } from '../../../shared/title-key'
import type { Library, Series } from '../../../shared/types'
import { nameFromUrl } from '../../../shared/web-series'
import { namesOf } from '../library/work-facts'
import { namesInTitle } from './names-in-title'

/**
 * The work of the library that is this one, but read on another site; of several the one that was read last. Null when
 * there is none, or when this one stands on the shelf itself: then somebody wants both.
 */
export function readElsewhere({ series, progress }: Pick<Library, 'series' | 'progress'>, { url, title, kind, chapters }: Pick<SourceMangaDetails, 'url' | 'title' | 'kind' | 'chapters'>): Series | null {
  if (!unlocked(chapters).length || series.some(({ web }) => web?.url === url && web.shelved)) return null
  const keys = new Set([...namesInTitle(title), nameFromUrl(url) ?? ''].map(nameKey).filter(Boolean))
  const same = series.filter((entry) => entry.web && entry.web.url !== url && isNovel(entry) === (kind === 'novel') && namesOf(entry).some((name) => keys.has(nameKey(name))))
  return same.sort((a, b) => (progress[b.id]?.updatedAt ?? 0) - (progress[a.id]?.updatedAt ?? 0))[0] ?? null
}
