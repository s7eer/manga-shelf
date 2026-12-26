/** The text of a novel's chapter in an answer of its site: on a page, in the data of a page, or in data alone. */
import type { NovelText } from '../../shared/novel'
import { LookupError } from '../lookup'
import { decodeHtmlEntities } from './base'
import { dataOf, type DataReader } from './data-answers'
import { textInData } from './data-chapters'
import { wordsAt } from './data-path'
import { parseHtml } from './html-tree'
import { storyOnly } from './novel-calls'
import { novelName } from './novel-names'
import { chapterText, textOnPage } from './novel-text'
import { asksForProof, isOtherChapter } from './structure'
import { vcomicsChapter } from './vcomics'

export interface TextReader {
  data: DataReader
  /** What the site is called (namesOfSite): some write that between the lines. */
  names: readonly string[]
  /** Its novels are in Arabic: there the chapters are called so, and the translators write into the text. */
  isArabic: boolean
}

/** ".../chapter-12", ".../12" */
const numberInAddress = (url: string): number | null => {
  const said = /(?:^|[/_-])(?:chapter[-_]?)?(\d{1,5}(?:[.-]\d{1,2})?)\/?$/i.exec(new URL(url).pathname)?.[1]
  return said === undefined ? null : Number(said.replace('-', '.'))
}

/** What a chapter is called by its number and its name. */
const called = (number: number | null, name: string, isArabic: boolean): string =>
  isArabic ? novelName(number, name) : number === null ? name || 'Chapter' : name && name !== String(number) ? (/^(?:chapter|ch\.?)\s/i.test(name) ? name : `Chapter ${number} - ${name}`) : `Chapter ${number}`

/** The text without what its translators and its site say in it. */
const cleaned = (text: NovelText, number: number | null, { names, isArabic }: TextReader): NovelText =>
  (isArabic ? { ...text, blocks: storyOnly(text.blocks, number, text.title, names) } : text)

/** `asked`: the address it was asked for at. Throws where the chapter is locked, gone, or something else. */
export function readText(answer: string, chapterUrl: string, asked: string, reader: TextReader): NovelText {
  const data = dataOf(answer)
  if (data !== undefined) {
    const html = textInData(data, reader.data)
    const number = Number(wordsAt(data, reader.data.names.number)[0] ?? Number.NaN)
    const own = Number.isFinite(number) ? number : numberInAddress(chapterUrl)
    const text = html && chapterText(html, parseHtml(html), called(own, wordsAt(data, reader.data.names.name)[0] ?? '', reader.isArabic), { url: reader.data.home })
    if (!text) throw new LookupError('locked')
    return cleaned(text, own, reader)
  }
  const said = vcomicsChapter(answer)
  if (said?.locked) throw new LookupError('locked')
  if (said?.novel?.html) {
    const number = said.number ?? numberInAddress(chapterUrl)
    const text = chapterText(answer, parseHtml(said.novel.html), called(number, decodeHtmlEntities(said.name), reader.isArabic), { url: chapterUrl })
    if (text) return cleaned(text, number, reader)
  }
  if (isOtherChapter(answer, chapterUrl)) throw new LookupError('not-found')
  const text = textOnPage(answer, asked)
  if (!text) throw new LookupError(asksForProof(answer) ? 'human-check' : 'locked')
  return cleaned(text, said?.number ?? null, reader)
}

