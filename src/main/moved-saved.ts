/**
 * A work goes to another site (shared/move-work.ts): what this computer has of its chapters goes along. Saved chapters
 * are found under their new address, with their translation, and a novel's saved text and its translation as well. No file in
 * a download folder is touched, and what is copied stays where it was: an older library may still name it.
 */
import type { IpcMain } from 'electron'
import { LANGUAGE_IDS } from '../shared/languages/index'
import { novelRefKey } from '../shared/novel'
import { isSourceId, type SavedMove } from '../shared/sources'
import type { NovelTranslator } from './novel/translate'
import type { SiteTexts } from './novel/site-texts'
import type { SavedChapters } from './saved-chapters'
import type { Translator } from './translate'

export interface MovedParts {
  saved: SavedChapters
  texts: SiteTexts
  /** Translations of chapters made of pages, and of text. */
  pages: Pick<Translator, 'copy'>
  novels: Pick<NovelTranslator, 'copy'>
}

/** More chapters than any work has. */
const MOST = 10_000

const isAddress = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value) && value.length <= 4000

/** What the window asks for, checked; null when it names no two pages of a work. */
export function readSavedMove(raw: unknown): SavedMove | null {
  const { from, to, novel, chapters } = (raw ?? {}) as Partial<Record<keyof SavedMove, unknown>>
  const page = (value: unknown): SavedMove['from'] | null => {
    const { sourceId, url } = (value ?? {}) as Record<string, unknown>
    return isSourceId(sourceId) && isAddress(url) ? { sourceId, url } : null
  }
  const [here, there] = [page(from), page(to)]
  if (!here || !there || !Array.isArray(chapters)) return null
  const pairs = chapters.slice(0, MOST).filter((pair): pair is [string, string] => Array.isArray(pair) && pair.length === 2 && pair.every(isAddress))
  return { from: here, to: there, ...(novel === true ? { novel: true as const } : {}), chapters: pairs.map(([one, other]) => [one, other]) }
}

/** Answers with the chapters that were saved, under their new address and the one they had: the way back. */
export async function moveSaved({ from, to, novel, chapters }: SavedMove, { saved, texts, pages, novels }: MovedParts): Promise<SavedMove['chapters']> {
  if (novel) {
    for (const [here, there] of chapters) {
      if (here === there && from.sourceId === to.sourceId) continue
      await novels.copy(novelRefKey({ from: 'site', sourceId: from.sourceId, url: here }), novelRefKey({ from: 'site', sourceId: to.sourceId, url: there }))
      if (here === there || saved.get(here)?.folder !== null || await texts.isSaved(there)) continue
      const text = await texts.get(here)
      if (text) await texts.pin(there, text)
    }
  }
  const back = saved.moveTo(to, chapters)
  // The same files, so the same pages: what was translated of them is still right.
  if (!novel) for (const [there, here] of back) {
    const count = there === here ? undefined : (await saved.pages(there))?.length
    if (count) for (const language of LANGUAGE_IDS) await pages.copy({ language, sourceUrl: here, pageCount: count }, { language, sourceUrl: there, pageCount: count })
  }
  return back
}

export function registerMovedSaved(ipcMain: IpcMain, parts: () => MovedParts): void {
  ipcMain.handle('source:move-saved', async (_event, raw: unknown) => {
    const move = readSavedMove(raw)
    if (!move) throw new Error('This series cannot be moved.')
    return moveSaved(move, parts())
  })
}
