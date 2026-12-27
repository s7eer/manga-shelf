/** Covers and title pages (renderer/src/translate/titles.ts): what an Arabic line says of itself. */
import type { LanguageTitles } from './types'

/** A name or the names of the authors: no more words than this. */
const FEW = 4
/** Words of a sentence and short cries, beside those a row should not end with. */
const SENTENCE = 'أنا أنت أنتم نحن هو هي هم قبل بعد كان كانت ليس اليوم الآن غدا غدًا أمس هنا هناك حين عندما بينما لقد نعم كلا آه أوه ها هاه هه هيه غاه كه'.split(' ')
const LABELLED = /^(?:(?:الفصل|المجلد|الجزء|الكتاب|الحلقة|العدد) (?:ال|[#\p{N}])|(?:قصة|رسم|رسوم|تأليف|ترجمة)(?: ورسو?م)?:|(?:قصة|تأليف) ورسو?م )/u

export function arabicTitles(leaning: readonly string[]): LanguageTitles {
  const words = new Set([...leaning, ...SENTENCE])
  const isOfSentence = (word: string): boolean => words.has(word) || words.has(word.replace(/^[وف]/, ''))
  return {
    isSaid: (text) => /[…!؟?]|\.{2}|[.،؛:»"~—–♪♥-]$/.test(text.trim()),
    // Two names beside each other are none, nor is one that begins with two of a letter (وو).
    isCry: (text) => /(?<=\p{L})([اوي])\1|(\p{L}{1,3})\2{2}|(?<!\p{L})(\p{L}+)(?:\s+\3){2}(?!\p{L})/u.test(text),
    isTime: (text) => /^(?:بعد|قبل|منذ) | لاحق\S*$/.test(text),
    isOfSentence,
    isName: (text) => { const said = text.split(/\s+/); return LABELLED.test(text) || (said.length <= FEW && !said.some(isOfSentence)) },
    isNumber: (text) => !/\.{2}/.test(text) && /^(?:(?:الفصل|المجلد|الجزء|العدد) )?[\s#]*\p{N}[\s\p{N}.,٫٬/-]*$/u.test(text)
  }
}
