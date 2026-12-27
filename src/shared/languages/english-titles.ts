/** Covers and title pages (renderer/src/translate/titles.ts): what an English line says of itself. */
import type { LanguageTitles } from './types'

/** A name or the names of the authors: no more words than this. */
const FEW = 5
/** Words of a sentence and short cries, beside those a row should not end with. */
const SENTENCE = ('he she it we they you me him them us this that these those what who where when why how which while before after since than then there here now today tonight tomorrow yesterday ' +
  "be been being am do does did don't doesn't didn't have has had will won't would can can't could should must may might isn't aren't wasn't it's that's there's he's she's we're they're i'll i've let's " +
  'not yes yeah nope okay ok please thanks sorry oh ah uh um huh hey ugh ow ouch ha heh hah eh whoa wow tch').split(' ')
/** Small words that stand in names, too, but not at their end. */
const IN_NAMES = new Set('a an the of and on in to for with no my'.split(' '))
const NUMBER = 'chapter|ch\\.?|volume|vol\\.?|part|book|episode|ep\\.?|issue|no\\.?'
const LABELLED = new RegExp(`^(?:${NUMBER}) (?:[#\\p{N}]|[ivx]+(?!\\p{L})|(?:one|two|three|four|five|six|seven|eight|nine|ten)(?!\\p{L}))|^(?:original )?(?:story|art|illustrations?|author|translation|written)(?: ?(?:&|and|,) ?(?:story|art|illustrations?|drawn))?(?::| by )`, 'iu')
const NUMBERED = new RegExp(`^(?:(?:${NUMBER}) )?[\\s#]*\\p{N}[\\s\\p{N}.,/-]*$`, 'iu')
const TIME = 'seconds?|minutes?|hours?|days?|nights?|weeks?|months?|years?|decades?|centur(?:y|ies)'
const PASSED = new RegExp(`^(?:after|before|since|for) .*(?<!\\p{L})(?:${TIME})(?!\\p{L})|(?<!\\p{L})(?:later|ago|earlier)$|^(?:the|that) (?:(?:next|following|same) )?(?:day|morning|afternoon|evening|night)$`, 'iu')

export function englishTitles(leaning: readonly string[]): LanguageTitles {
  const words = new Set([...leaning, ...SENTENCE].map((word) => word.toLowerCase()))
  const isOfSentence = (word: string): boolean => words.has(word.toLowerCase().replaceAll('’', "'"))
  return {
    isSaid: (text) => /[…!?]|\.{2}|[.,;:”"~—–♪♥-]$/.test(text.trim()),
    // A number in Roman letters (III) is none.
    isCry: (text) => /(?<!\p{L})(\p{L}+)(?:[\s-]+\1){2}(?!\p{L})/iu.test(text) || text.split(/\s+/).some((word) => !/^[IVX]+$/.test(word) && /(\p{L}{1,3})\1{2}/iu.test(word)),
    isTime: (text) => PASSED.test(text.trim()),
    isOfSentence,
    // A name has capitals: "The Dark Tower" is one, "The door" and "Get in" are none.
    isName: (text) => {
      const said = text.trim().split(/\s+/), own = said.filter((word) => !IN_NAMES.has(word.toLowerCase()))
      return LABELLED.test(text.trim()) || (said.length <= FEW && own.at(-1) === said.at(-1) && own.every((word) => !isOfSentence(word) && /^\P{L}*\p{Lu}|^\P{L}+$/u.test(word)))
    },
    isNumber: (text) => !/\.{2}/.test(text) && NUMBERED.test(text)
  }
}
