/** What a finished translation is called as a file (translation-file.ts). It stands by itself because every start of the app needs this much, and no more. */
export const TRANSLATION_ENDING = '.mangatranslation'
export const isTranslationFile = (name: string): boolean => name.toLowerCase().endsWith(TRANSLATION_ENDING)
