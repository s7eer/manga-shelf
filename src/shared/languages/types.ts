/** The shape of one language the app translates into. Every row is data and small pure functions. */
import type { LetteringFont, TranslateStyle } from '../translate-prefs'

/** The languages the app has a row for. */
export type LanguageId = 'ar' | 'en'

/** The field an answer and a saved file have the words of a name in. */
export type WordKey = 'arabic' | 'english'

export type Direction = 'rtl' | 'ltr'

export interface LanguageStyle {
  id: TranslateStyle
  /** As Settings shows it. */
  name: string
  /** The sample beside it in Settings. */
  sample: string
  /** How the lines sound, in the prompt. */
  rule: string
}

export interface LanguageFace {
  family: string
  weight: number
  /** Size next to the others, so every font looks equally large. */
  scale: number
  /** Line height, as a share of the size. */
  line: number
  /** Why scale and line are so. */
  why?: string
}

export interface LanguageAlready {
  /** The code a site or a chapter has when it is in this language already. */
  siteCode: string
  /** Words in a file or folder name that say so. */
  says: RegExp
  /** Letters of the script that say so; null when letters alone say nothing. */
  script: RegExp | null
}

export interface LanguageOrdinary {
  isOrdinaryWord(text: string): boolean
  isMeant(text: string): boolean
  isAlsoWord(text: string): boolean
}

/** What a line on a cover or a title page says of itself: whether it belongs to the drawing, or is told. */
export interface LanguageTitles {
  /** What is said ends with a mark, and so does a cry; dots and questions say it in the middle as well. */
  isSaid(text: string): boolean
  /** A cry is drawn out, or says the same three times. */
  isCry(text: string): boolean
  /** "38 months later" can be as large as a title. */
  isTime(text: string): boolean
  /** A word of a sentence or a short cry, which no name has. */
  isOfSentence(word: string): boolean
  /** A name, or what a chapter, a volume or a credit is called, in as many words as that takes. */
  isName(text: string): boolean
  /** "#143" becomes "chapter 143" in a translation, and is only a number all the same. "3..." is counted aloud. */
  isNumber(text: string): boolean
}

export interface LanguageRow {
  id: LanguageId
  /** Its name in English, as the app says it. */
  name: string
  /** Its name in its own language. */
  ownName: string
  /** "In Arabic" as somebody says it in the language itself. */
  inItself: string
  direction: Direction
  key: WordKey
  /** Styles it has, in the order Settings shows them. The first is the usual one. */
  styles: readonly LanguageStyle[]
  /** First line of the prompt for comic pages. */
  pageHeading: string
  /** The lines after it that are the same whatever style is chosen. */
  pageReadAll: string
  pageWaiting: string
  /** The signs and marks of its writing, on a page and in one bubble. */
  signs(style: TranslateStyle): string
  /** The other rules for a page beside the style, with the unit of the boxes. */
  pageRules(boxUnit: string): string
  /** How a new name is written and what is said about its gender, with the names on a page. */
  namesRule(pageByPage: boolean): string
  /** First line of the prompt for one bubble. */
  mendHeading: string
  /** What the reader found wrong with the bad line. */
  mendBad: string
  /** The other line it has to be, and the one item for the bubble, with the unit of the boxes. */
  mendRules(boxUnit: string): string
  /** The reader's own instructions at the end of a prompt. */
  wishes(notes: string): string
  /** The prompt for a novel's part: its lines and the parts it is put together from. */
  novel: {
    heading: string
    waiting: string
    readAll: string
    literary: string
    faithful: string
    editor: string
    actors: string
    numbered: string
    quotes: string
    punctuation: string
    names: string
    teller: string
    wishes(notes: string): string
    before: string
    ask(count: number): string
  }
  punctuation: {
    comma: string
    semicolon: string
    question: string
    ellipsis: string
    quoteOpen: string
    quoteClose: string
  }
  /** Text sampled when a font is loaded and measured. */
  fontProbe: string
  /** Text the Settings shows the lettering choices in. */
  letteringSample: string
  /** The fonts it may use, and its usual one. */
  fonts: readonly LetteringFont[]
  usualFont: LetteringFont
  faces: Record<LetteringFont, LanguageFace>
  /** Whether pages are lettered in capitals. */
  capitals: boolean
  /** Words a row should not end with. */
  noLineEnd: readonly string[]
  /** Which lines of a cover stay as they were drawn. */
  titles: LanguageTitles
  /** Is this line a sound, and nothing that people say? One can stay as it was drawn. In doubt it is said. */
  isSound(text: string): boolean
  /** Ordinary words that are also names. */
  ordinary: LanguageOrdinary
  /** How a chapter says that it is in this language already. */
  already: LanguageAlready
  /** The lines of the drawn picture in Settings. */
  samplePage: readonly string[]
}
