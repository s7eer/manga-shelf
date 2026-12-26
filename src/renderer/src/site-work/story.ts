/** What a work is about and who made it, in the words of the page. Pure, no React. */
import type { SourceMangaDetails } from '../../../shared/sources'

/** Some sites send the story as HTML (`<p>…</p>`): plain paragraphs of it. React escapes the rest, so this is about looks, not safety. */
export function plainStory(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** What AniList knows beside the site. */
export interface MadeBy {
  people: readonly string[]
  since: number | null
  /** "FINISHED", "HIATUS", "RELEASING" */
  status: string | null
}

/** What sites write where they do not know the name. */
const NOBODY = /^(?:updating|unknown|n\/?a|none|-+|\?+|غير معروف|مجهول|جاري التحديث)$/i

/** Whoever wrote and drew it, each once: the site's names, or else AniList's. */
export function peopleOf({ author, artist }: Pick<SourceMangaDetails, 'author' | 'artist'>, known: readonly string[]): string[] {
  const own = [author, artist].flatMap((name) => name?.split(/\s*[,،;]\s*/) ?? []).map((name) => name.trim()).filter((name) => name && !NOBODY.test(name))
  const seen = new Set<string>()
  return (own.length ? own : [...known]).filter((name) => { const key = name.toLowerCase(); return !seen.has(key) && seen.add(key) }).slice(0, 3)
}

/** "since 2020", "1992", or nothing; and what the work does now, where that is not said by it. */
export function timesOf(site: SourceMangaDetails['status'], { since, status }: MadeBy): { year: string | null; state: string | null } {
  const finished = site === 'completed' || (site === 'unknown' && status === 'FINISHED')
  if (finished) return { year: since ? String(since) : null, state: 'Finished' }
  if (status === 'HIATUS') return { year: since ? `since ${since}` : null, state: 'On hiatus' }
  return { year: since ? `since ${since}` : null, state: site === 'ongoing' && !since ? 'Ongoing' : null }
}
