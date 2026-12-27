/** Four hundred names in forty chapters, translated by a stand-in that spells a name in a new way whenever nobody told it how. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelTranslator } from '../src/main/novel/translate'
import { Translator } from '../src/main/translate'
import { WorkNames } from '../src/main/work-names'
import { DEFAULT_TRANSLATE_PREFS } from '../src/shared/translate-prefs'
import { TILES_PER_REQUEST, type ChapterTranslation } from '../src/shared/translate'
import { contextFor } from '../src/renderer/src/translate/pages'
import { LONG_NAMES, pictureOf, spellingsIn, standIn, storyPages, type StandIn, type StoryLine } from './fixtures/long-work'

const folders: string[] = []
afterEach(() => { for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }) })

const WORK = 'A Long Road'
const CHAPTERS = 40
const PAGES = 72
type Lines = [StoryLine, string][]

function make(engine: StandIn) {
  const directory = mkdtempSync(join(tmpdir(), 'manga-long-'))
  folders.push(directory)
  const names = new WorkNames(join(directory, 'names'))
  const parts = { names, engines: { claude: engine, chatgpt: engine }, choice: { get: () => 'claude' as const, set: () => {} } }
  const pages = new Translator({ ...parts, directory, prefs: { get: () => DEFAULT_TRANSLATE_PREFS, set: () => {} } })
  const novels = new NovelTranslator({ ...parts, directory: join(directory, 'novels'), notes: () => '' })
  const keyOf = (chapter: number) => ({ language: 'ar' as const, sourceUrl: `https://long.test/${chapter}`, pageCount: PAGES })
  const beside = (chapter: number, doc: ChapterTranslation): Lines => storyPages(chapter, PAGES).flatMap((lines, page) => lines.map((line, at): Lines[number] => [line, doc.pages[page + 1][at].text]))

  return {
    names,
    /** A chapter as the reader translates it: the first request alone, then the others at once. Answers with its lines as they were shown. */
    async translate(chapter: number): Promise<Lines> {
      const story = storyPages(chapter, PAGES)
      const doc: ChapterTranslation = { version: 1, pageCount: PAGES, pages: {} }
      const send = async (from: number): Promise<void> => {
        const reply = await pages.translate({ translator: 'claude', language: 'ar', sourceUrl: keyOf(chapter).sourceUrl, work: WORK, title: `${WORK}, ${chapter}`, tiles: story.slice(from, from + TILES_PER_REQUEST).map(pictureOf), context: contextFor(doc, from + 1) })
        if (!reply.ok) throw new Error(reply.message)
        reply.tiles.forEach((lines, index) => { doc.pages[from + index + 1] = lines })
      }
      await send(0)
      await Promise.all(Array.from({ length: PAGES / TILES_PER_REQUEST - 1 }, (_, index) => send((index + 1) * TILES_PER_REQUEST)))
      await pages.save(keyOf(chapter), doc)
      return beside(chapter, doc)
    },
    /** What a chapter says when it is opened again. */
    open: async (chapter: number): Promise<Lines> => beside(chapter, (await pages.load(keyOf(chapter), WORK))!),
    /** The same chapter of its novel. */
    async tell(chapter: number): Promise<Lines> {
      const lines = storyPages(chapter, PAGES).flat().slice(0, 150)
      const reply = await novels.translate({ translator: 'claude', language: 'ar', work: WORK, chapter: `site:x:https://a/${chapter}`, title: WORK, paragraphs: lines.map(({ original }) => original), before: [] })
      if (!reply.ok) throw new Error(reply.message)
      return lines.map((line, at) => [line, reply.paragraphs[at]])
    }
  }
}
const every = Array.from({ length: CHAPTERS }, (_, index) => index + 1)
const inTwoWays = (lines: Lines): string[] => [...spellingsIn(lines)].filter(([, ways]) => ways.size > 1).map(([name, ways]) => `${name}: ${[...ways].join(', ')}`)
/** Of requests that are out at once the later one is answered first. */
const laterFirst = (request: number): number => (request % 3 === 2 ? 6 : 1)

describe('a work with four hundred names', () => {
  it('has one spelling for each of them, on every page of every chapter', async () => {
    expect(LONG_NAMES).toHaveLength(400)
    const engine = standIn(laterFirst), work = make(engine)
    const shown: Lines = []
    for (const chapter of every) shown.push(...await work.translate(chapter))
    expect(spellingsIn(shown).size).toBeGreaterThan(550)
    // Some of them nobody told it again, so it wrote them in another way.
    expect(engine.untold.size).toBeGreaterThan(0)
    expect(inTwoWays(shown)).toEqual([])
    expect(inTwoWays((await Promise.all(every.map(work.open))).flat())).toEqual([])
  })
  it('has the same one in its novel, read at the same time', async () => {
    const work = make(standIn(laterFirst))
    const shown: Lines = []
    for (const chapter of every) shown.push(...(await Promise.all([work.tell(chapter), work.translate(chapter)])).flat())
    expect(inTwoWays(shown)).toEqual([])
  })
})
