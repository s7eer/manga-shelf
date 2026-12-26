/** What an entry of AniList says of a work somebody found, and by which name it is looked for there. Pure, no React. */
import type { AniListMedia, AniListMetadata } from '../../../shared/anilist'

/** "A", or "A and B" where another one drew it. */
export function makersOf(author: string | null, artist: string | null): string | null {
  const [one, other] = [author?.trim(), artist?.trim()]
  return one && other && one !== other ? `${one} and ${other}` : one || other || null
}

export interface WorkFacts {
  /** The address of its key art. */
  art: string | null
  cover: string | null
  story: string | null
  by: string | null
  since: number | null
  ended: boolean
  /** How many chapters it has; only known of a finished one. */
  chapters: number | null
}

/** "(Source: VIZ Media)" at the end of a text. */
const SOURCE = /\s*\((?:source|from):[^)]*\)\s*$/i
export function factsOf(media: AniListMedia | AniListMetadata): WorkFacts {
  const whoDid = (role: RegExp): string | null => media.staff.find((one) => role.test(one.role))?.name ?? null
  return {
    art: media.more?.bannerUrl ?? null, cover: media.coverUrl, story: media.description?.replace(SOURCE, '') || null, by: makersOf(whoDid(/story/i) ?? whoDid(/./), whoDid(/^art|& art/i)),
    since: media.startYear, ended: media.status === 'FINISHED', chapters: media.chapters
  }
}

/** The name it can be searched by there: one in Latin letters, or in signs. AniList has no Arabic ones. */
export function searchable(names: readonly string[]): string | undefined {
  const fit = names.filter((name) => !/\p{Script=Arabic}/u.test(name))
  return fit.find((name) => /\p{Script=Latin}/u.test(name)) ?? fit[0]
}
