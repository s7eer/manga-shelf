/** What is asked of translation files, from wherever: a button, a menu, a file that was dropped. TranslationFiles.tsx answers. */
import { isTranslationFile } from '../../../shared/translation-ending'
import type { KeptKey } from '../../../shared/translation-file'
import type { Chapter } from '../../../shared/types'
import type { Work } from './compare'

export interface Translated {
  chapter: Chapter
  /** Under what its translation is kept. */
  key: KeptKey
  /** Only a part of it is translated: "3 of 20 pages", "40%". */
  part?: string
}

/**
 * Open a file, of which nobody has said which one when there is no path; or choose which of these chapters go into one.
 * `withOthers`: it came together with chapters that are only now put on the shelf.
 */
export type Wish = { path?: string; at?: Work; withOthers?: boolean } | { from: Work; translated: Translated[] }

let answer: ((wish: Wish) => void) | null = null
let fetchWindow: (() => void) | null = null
/** Asked for while nobody could answer yet. */
const waiting: Wish[] = []

/** For the window. What was asked for before it was there comes first. */
export function onWish(listener: (wish: Wish) => void): () => void {
  answer = listener
  waiting.splice(0).forEach(listener)
  return () => { if (answer === listener) answer = null }
}
/** Something is wanted, and the window has to be fetched (TranslationWindow.tsx). */
export function onFirstWish(listener: () => void): () => void {
  fetchWindow = listener
  if (waiting.length) listener()
  return () => { if (fetchWindow === listener) fetchWindow = null }
}
export function wishFor(wish: Wish): void {
  if (answer) { answer(wish); return }
  waiting.push(wish)
  fetchWindow?.()
}

/** Opens the translations among these files, and gives the other files back. */
export function takeTranslations(paths: readonly string[]): string[] {
  const others = paths.filter((path) => !isTranslationFile(path))
  for (const path of paths) if (isTranslationFile(path)) wishFor({ path, withOthers: others.length > 0 })
  return others
}

/** Something is dragged over the window whose kind Windows does not know. Its name is only told when it is dropped. */
export const mayBeTranslation = ({ dataTransfer }: { dataTransfer: { items: Iterable<{ kind: string; type: string }> } | null }): boolean =>
  [...dataTransfer?.items ?? []].some(({ kind, type }) => kind === 'file' && !type)
