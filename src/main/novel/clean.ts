import { inArabicLetters } from '../../shared/arabic-letters'
import type { LanguageId } from '../../shared/languages/index'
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

/** One paragraph of a model's English: <i> and </i> stay where the book had italics, and for nothing else. */
export function cleanEnglish(value: unknown, original = ''): string {
  let line = cleanParagraph(value).replace(/[\u200c\u200d]/g, '').replace(/ ?\.{3,}/g, '…')
  if (/<\/?i>/i.test(original)) line = line.replace(/<\/?i>/gi, (tag) => tag.toLowerCase())
  else line = line.replace(/<\/?i>/gi, '')
  if (!/[<>]/.test(original.replace(/<\/?i>/gi, ''))) line = line.replace(/<([^<>\n]+)>/g, (all, inside: string) => (/^\/?i$/i.test(inside) ? all : ''))
  return line.trim()
}

/** One paragraph of a model's answer in the language it was asked in. */
export function cleanNovel(value: unknown, original: string, language: LanguageId): string {
  return language === 'ar' ? cleanArabic(value, original) : cleanEnglish(value, original)
}
