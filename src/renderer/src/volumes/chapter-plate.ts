/** What stands on the plate of a chapter. Pure, no React. */
import { calledNumber } from '../../../shared/chapter-name'
import type { Chapter } from '../../../shared/types'

export interface Plate {
  /** "Chapter", "Volume": said where only the number is seen. */
  before: string
  /** Large: "307", "10.5", "0A". Null = it only has a name. */
  number: string | null
  /** What is left of its name: "The Storm". */
  name: string
}
const NUMBERED = /^(Chapter|Volume) (\d+(?:\.\d+)?[A-Z]?)(?:\s*[:–—-]\s*|\s+|$)(.*)$/

/** What a site or a book writes before the name of a chapter: "Chapter 12:", "الفصل 86 -", "86. ". */
const LED = /^(?:(?:chapter|ch\.?|episode|ep\.?|الفصل|فصل|الحلقة)\s*)?([\d٠-٩]+(?:[.,][\d٠-٩]+)?)\s*(?:[:：.,\-–—|)]\s*)?/iu
/** The same for a row in the list of a novel, where nearly every chapter has a name: its number, what is said of it, and the name alone. */
export function rowOf(chapter: Pick<Chapter, 'kind' | 'file' | 'label' | 'number'>): Plate {
  const text = chapter.label.trim(), [led = '', said = ''] = LED.exec(text) ?? [], own = calledNumber(chapter)
  // "100 Years Later" is a name, unless it is chapter 100.
  const name = said && Number(latinDigits(said).replace(',', '.')) === own ? text.slice(led.length).trim() : text
  return { before: name && name !== text ? led : '', number: own === null ? null : String(own), name }
}
const latinDigits = (text: string): string => text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))

export function plateOf({ label }: Pick<Chapter, 'label'>): Plate {
  const [, before, number, name] = NUMBERED.exec(label.trim()) ?? []
  return number ? { before, number, name } : { before: '', number: null, name: label.trim() }
}
