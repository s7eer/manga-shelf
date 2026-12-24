import type { SourceChapter } from '../../../shared/sources'

/** "Chapter 12", "الفصل 12:", "#12 -" at the start of a title: the label beside it says that already. */
const NUMBER = /^\s*(?:chapter|chap|ch|episode|ep|الفصل|فصل|الحلقة|حلقة)?[\s.#:_-]*[\d٠-٩]+(?:[.,][\d٠-٩]+)?[\s:.\-–—|]*/iu

/** What a site calls a chapter besides its number ("12 - The Brand" is "The Brand"), or null when that is all it says. */
export function chapterName({ number, title }: Pick<SourceChapter, 'number' | 'title'>, label: string): string | null {
  const said = title.trim()
  if (number === null || said === label) return null
  const more = said.replace(NUMBER, '')
  return /\p{L}/u.test(more) ? more : null
}
