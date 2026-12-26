import { inArabicLetters } from '../../shared/arabic-letters'
import { cleanParagraph } from '../../shared/novel'

/**
 * One paragraph of a model's Arabic, without slips of the pen: a mark of ours that came back (<i>), a word between
 * < and > that was stressed that way, joiners that Arabic does not have, three dots in place of one sign. In a book
 * that itself writes <Blade of Dawn> the brackets stay.
 */
export function cleanArabic(value: unknown, original = ''): string {
  let line = cleanParagraph(value).replace(/<\/?i>/gi, '').replace(/[\u200c\u200d]/g, '').replace(/ ?\.{3,}/g, '…')
  if (!/[<>]/.test(original.replace(/<\/?i>/g, ''))) line = line.replace(/<([^<>\n]+)>/g, '$1')
  return inArabicLetters(line.trim())
}
