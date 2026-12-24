/** What a chapter's menu offers. Pure, no React. */
import type { Chapter, Series } from '../../../shared/types'
import type { MenuItem } from '../components/menu-item'

export type Mark = (keys: readonly string[], read: boolean) => void

const keysOf = (chapters: readonly Chapter[]): string[] => chapters.map((chapter) => chapter.key)

/**
 * Only what changes something is offered. The chapter is known by its key: while the menu is
 * open, a page count that comes in or a new file in the folder puts another one in its place.
 */
export function markEntries({ chapters }: Pick<Series, 'chapters'>, chapter: Pick<Chapter, 'key'>, read: ReadonlySet<string>, mark: Mark): MenuItem[] {
  const at = chapters.findIndex(({ key }) => key === chapter.key)
  if (at < 0) return []
  const upToHere = chapters.slice(0, at + 1)
  const fromHere = chapters.slice(at)
  const isRead = read.has(chapter.key)
  const entries: MenuItem[] = [isRead
    ? { label: 'Mark as unread', run: () => mark([chapter.key], false) }
    : { label: 'Mark as read', run: () => mark([chapter.key], true) }]
  if (chapters.slice(0, at).some(({ key }) => !read.has(key))) entries.push({ label: 'Mark as read up to here', run: () => mark(keysOf(upToHere), true) })
  if (fromHere.slice(1).some(({ key }) => read.has(key))) entries.push({ label: 'Mark as unread from here on', run: () => mark(keysOf(fromHere), false) })
  return entries
}
