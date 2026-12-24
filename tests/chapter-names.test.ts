import { describe, expect, it } from 'vitest'
import { parseChapterEntries, parseDownloadChapterName } from '../src/shared/scan-rules'

/**
 * Names that real downloaders, sites and groups give a chapter, and the number a person reads in them.
 * The same name has to give the same number wherever it is met: added by hand (folder, CBZ, PDF) or found in
 * a download folder. A name the watcher cannot read is a chapter that never reaches the library, without a word.
 */
const NAMES: [string, number][] = [
  // Prologues are numbered 0 on most sites.
  ['Chapter 0', 0], ['Ch.0000 - Prologue (en) [Group]', 0], ['الفصل 0', 0],
  // Webtoons.
  ['Episode 12', 12], ['Ep. 12', 12], ['EP12', 12], ['Webtoons_Episode 12', 12], ['Ep.12 - Title', 12],
  // Seasons: the number that counts is the chapter's.
  ['Season 2 Episode 13', 13], ['[Season 2] Ep. 13', 13], ['(S2) Ep. 13', 13], ['S2E13', 13], ['Tower of God S3 Ep. 12', 12], ['الموسم 2 الفصل 13', 13],
  // Arabic, with and without Arabic digits.
  ['الفصل 12', 12], ['الفصل 12.5', 12.5], ['فصل 12', 12], ['الفصل ١٢', 12], ['الفصل ١٢٫٥', 12.5], ['ون بيس الفصل 1100 مترجم', 1100], ['ون بيس 1100', 1100], ['المجلد 3 الفصل 12', 12], ['الحلقة 12', 12], ['354 - مشروع الطريق', 354],
  // Other languages.
  ['Chapitre 12', 12], ['Capítulo 12', 12], ['Kapitel 12', 12], ['Глава 12', 12], ['Том 2 Глава 12', 12], ['第12話', 12], ['第3巻 第12話', 12], ['12화', 12],
  // A volume before the chapter, a chapter after its own number, a number inside the title.
  ['Vol.1 Ch.12', 12], ['Vol.01 Ch.0012.5 - Extra (en) [Some Group]', 12.5], ['Volume 3 Chapter 25', 25], ['v01 c012', 12], ['Chapter 83 - Vol2 Ch3', 83],
  ['Mob Psycho 100 - 012', 12], ['Kaiju No. 8 012 (2021) (Digital)', 12], ['20th Century Boys 012', 12], ['One Piece 1080 (2023) (Digital) (1r0n)', 1080], ['12 The Title', 12],
  // Zero padding and decimals.
  ['Chapter 00012', 12], ['Chapter 12,5', 12.5], ['Chapter 012.5', 12.5]
]

describe('the number in a chapter name', () => {
  for (const [name, number] of NAMES) {
    it(`"${name}" is ${number}, added by hand or downloaded`, () => {
      expect({
        folder: parseChapterEntries([{ name, kind: 'images' }])[0].number,
        cbz: parseChapterEntries([{ name: `${name}.cbz`, kind: 'zip' }])[0].number,
        pdf: parseChapterEntries([{ name: `${name}.pdf`, kind: 'pdf' }])[0].number,
        watcher: parseDownloadChapterName(name)?.number ?? null
      }).toEqual({ folder: number, cbz: number, pdf: number, watcher: number })
    })
  }

  it('still keeps out what is not a chapter', () => {
    for (const name of ['Artbook 2020', 'Extra', 'Chapter 12.cbz.part', 'Thumbs.db']) expect(parseDownloadChapterName(name)).toBeNull()
  })
})
