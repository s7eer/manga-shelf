import type { LanguageId } from '../../../shared/languages/index'
import type { TranslatedLine } from '../../../shared/translate'
import { preparePage, type Placement } from './bubbles'
import type { Pixels } from './cutout'

/** Takes the old lettering off pages beside the window (see clean-page.ts). */

export interface CleanRequest { page: Pixels; lines: TranslatedLine[]; unit: number; hasTitles: boolean; language: LanguageId }
export type CleanAnswer = { placements: Placement[] } | { error: string }

const here = self as unknown as { onmessage: ((event: MessageEvent<CleanRequest>) => void) | null; postMessage(answer: CleanAnswer, moved?: Transferable[]): void }

here.onmessage = ({ data: { page, lines, unit, hasTitles, language } }) => {
  try {
    const placements = preparePage(page, lines, unit, hasTitles, language)
    here.postMessage({ placements }, placements.flatMap(({ room, patch }) => [room.free.buffer, ...(patch ? [patch.data.buffer] : [])] as ArrayBuffer[]))
  } catch (error) {
    here.postMessage({ error: String(error) })
  }
}
