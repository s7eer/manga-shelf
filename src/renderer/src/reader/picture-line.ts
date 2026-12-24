/**
 * What the readers on screen want from their sites, told to the main process as one list: the pages on screen first,
 * then the ones after them. More than one chapter can be open at a time (the next one flows on under this one), and
 * the one that was opened first is the one being read.
 */
import { hasBackend } from '../state/library'

interface Wanted { now: string[]; next: string[] }

const chapters = new Map<object, Wanted>()
let told = ''

function tell(): void {
  if (!hasBackend()) return
  const all = [...chapters.values()]
  const now = all.flatMap((chapter) => chapter.now), next = all.flatMap((chapter) => chapter.next)
  const list = JSON.stringify([now, next])
  if (list === told) return
  told = list
  window.mangaShelf.wantPictures(now, next)
}

/** The pictures of one open chapter, by address. */
export function wantPictures(chapter: object, now: string[], next: string[]): void {
  chapters.set(chapter, { now, next })
  tell()
}

/** The chapter was left: what it still waited for is not fetched any further. */
export function leavePictures(chapter: object): void {
  if (chapters.delete(chapter)) tell()
}
