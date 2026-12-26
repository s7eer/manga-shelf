/**
 * What stands beside the name of a work in a badge of its own, without a word before
 * it: "مستمر", "Completed", "Manhua", "Releasing". Only the badges around the heading
 * count: menus and the cards of other works have the same words.
 */
import { comicKindIn, type WorkKind } from '../../shared/kinds'
import type { SourceMangaStatus } from '../../shared/sources'
import { closest, findAll, firstText, type HtmlElement } from './html-tree'

/** So many elements before the heading and after it. */
const BEFORE = 30
const AFTER = 60
const LONGEST = 24
const STATES: [RegExp, SourceMangaStatus][] = [
  [/^(?:on-?going|releasing|publishing|(?:السلسلة |القصة |العمل )?مستمر[ةه]?|جاري النشر)$/i, 'ongoing'],
  [/^(?:completed?|finished|(?:السلسلة |القصة |العمل )?(?:مكتمل|منتهي)[ةه]?)$/i, 'completed']
]
const isElsewhere = (element: HtmlElement): boolean => /^(?:a|nav|aside|footer|form|select|button)$/.test(element.tag)

/** The short words around the heading of a work, the nearest first. */
export function badgesOf(root: HtmlElement, title: string | null): string[] {
  const headings = findAll(root, (element) => /^h[12]$/.test(element.tag))
  const heading = headings.find((element) => title && firstText(element, 200).includes(title)) ?? headings[0]
  if (!heading) return []
  return findAll(root, (element) => element !== heading && element.index > heading.index - BEFORE && element.index < heading.index + AFTER)
    .map((element) => ({ element, words: firstText(element, LONGEST + 1) }))
    .filter(({ element, words }) => words.length > 0 && words.length <= LONGEST && !closest(element, isElsewhere))
    .sort((a, b) => Math.abs(a.element.index - heading.index) - Math.abs(b.element.index - heading.index)).map(({ words }) => words)
}

export function stateIn(badges: readonly string[]): SourceMangaStatus {
  for (const words of badges) for (const [state, said] of STATES) if (state.test(words)) return said
  return 'unknown'
}

/** A site that calls everything "manga" says nothing with it. */
export function kindIn(badges: readonly string[]): WorkKind | null {
  const kinds = badges.filter((words) => /^\p{L}+$/u.test(words)).map(comicKindIn)
  return kinds.find((kind) => kind && kind !== 'manga') ?? null
}
