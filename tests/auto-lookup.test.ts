import { describe, expect, it } from 'vitest'
import type { OnlineCandidate } from '../src/shared/online'
import {
  chooseVolumeSplit,
  decideOnlineInfo,
  issueCountMatches,
  mayReplaceVolumeSplit,
  nameMatches,
  wholeChapterCount
} from '../src/shared/auto-lookup'

const KNOWN_MAP = [10, 12, 12, 11, 11, 11, 11, 12, 11, 11, 11, 11, 11, 11, 11, 12]

const candidate = (patch: Partial<OnlineCandidate> & Pick<OnlineCandidate, 'id' | 'name'>): OnlineCandidate => ({
  startYear: null,
  publisher: null,
  issueCount: 0,
  thumbnail: null,
  ...patch
})

// The real editions of Tokyo Ghoul:re on ComicVine: the Japanese edition (Shueisha)
// started before the Viz and Glénat translations and has the same 16 volumes.
const SHUEISHA = candidate({ id: 89123, name: 'Tōkyō Ghoul:re', publisher: 'Shueisha', issueCount: 16, startYear: 2015 })
const VIZ = candidate({ id: 103466, name: 'Tokyo Ghoul:re', publisher: 'Viz', issueCount: 16, startYear: 2017 })
const GLENAT = candidate({ id: 97310, name: 'Tokyo Ghoul:re', publisher: 'Glénat', issueCount: 16, startYear: 2016 })
const WRONG_SERIES = candidate({ id: 84021, name: 'Tokyo Ghoul', publisher: 'Viz', issueCount: 14, startYear: 2015 })
const JACK = candidate({ id: 110501, name: 'Tokyo Ghoul: [Jack]', issueCount: 1 })
const NOVEL = candidate({ id: 120777, name: 'Tokyo Ghoul:re Novel', publisher: 'Viz', issueCount: 2, startYear: 2018 })

// 180 chapter files: 179 whole chapters plus the 31.5 extra.
const CHAPTERS = [...Array.from({ length: 179 }, (_, i) => i + 1), 31.5]

describe('series name matching', () => {
  it('ignores case, punctuation, macrons and ":re" spacing', () => {
    expect(nameMatches('Tōkyō Ghoul:re', 'Tokyo Ghoul:re')).toBe(true)
    expect(nameMatches('Tokyo Ghoul :re', 'Tokyo Ghoul:re')).toBe(true)
    expect(nameMatches('TOKYO GHOUL:RE', 'TokyoGhoulRe')).toBe(true)
    expect(nameMatches('Tokyo Ghoul', 'Tokyo Ghoul:re')).toBe(false)
    expect(nameMatches('Tokyo Ghoul:re Novel', 'Tokyo Ghoul:re')).toBe(false)
    expect(nameMatches('', 'Tokyo Ghoul:re')).toBe(false)
  })
})

describe('issue counts', () => {
  it('fits either the volume split or the whole-number chapter count', () => {
    expect(issueCountMatches(16, KNOWN_MAP, CHAPTERS)).toBe(true)
    expect(issueCountMatches(179, KNOWN_MAP, CHAPTERS)).toBe(true)
    expect(issueCountMatches(16, null, Array.from({ length: 16 }, (_, i) => i + 1))).toBe(true)
    expect(issueCountMatches(15, KNOWN_MAP, CHAPTERS)).toBe(false)
    expect(issueCountMatches(17, null, Array.from({ length: 16 }, (_, i) => i + 1))).toBe(false)
    expect(issueCountMatches(0, KNOWN_MAP, CHAPTERS)).toBe(false)
    expect(issueCountMatches(Number.NaN, KNOWN_MAP, CHAPTERS)).toBe(false)
  })

  it('counts only whole-number chapters', () => {
    expect(wholeChapterCount(CHAPTERS)).toBe(179)
    expect(wholeChapterCount([1, 2, 2.5, 3, 3.5])).toBe(3)
  })
})

describe('volume split confidence', () => {
  it('trusts the built-in map even for a partly copied folder', () => {
    expect(chooseVolumeSplit(KNOWN_MAP, null, [1, 2])).toEqual({ volumeMap: KNOWN_MAP, source: 'known' })
  })

  it('prefers the built-in map over a Wikipedia split', () => {
    const wiki = [11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 14]
    expect(chooseVolumeSplit(KNOWN_MAP, wiki, CHAPTERS)).toEqual({ volumeMap: KNOWN_MAP, source: 'known' })
  })

  it('trusts Wikipedia only when its chapter total matches the folder', () => {
    expect(chooseVolumeSplit(null, KNOWN_MAP, CHAPTERS)).toEqual({ volumeMap: KNOWN_MAP, source: 'wikipedia' })
    // The fractional 31.5 does not count, so 179 whole chapters match the 179 chapters in the split.
    expect(chooseVolumeSplit(null, KNOWN_MAP, CHAPTERS)?.source).toBe('wikipedia')
    const short = KNOWN_MAP.map((size, i) => (i === 15 ? size - 1 : size))
    expect(chooseVolumeSplit(null, short, CHAPTERS)).toBeNull()
    expect(chooseVolumeSplit(null, KNOWN_MAP, [1, 2])).toBeNull()
    expect(chooseVolumeSplit(null, null, CHAPTERS)).toBeNull()
    expect(chooseVolumeSplit(null, KNOWN_MAP, [])).toBeNull()
  })

  it('falls back to MangaDex only when the built-in and Wikipedia splits do not apply', () => {
    const mangaDex = [6, 6, 6]
    expect(chooseVolumeSplit(null, null, CHAPTERS, mangaDex)).toEqual({ volumeMap: mangaDex, source: 'mangadex' })
    expect(chooseVolumeSplit(KNOWN_MAP, null, CHAPTERS, mangaDex)?.source).toBe('known')
    expect(chooseVolumeSplit(null, KNOWN_MAP, CHAPTERS, mangaDex)?.source).toBe('wikipedia')
    const short = KNOWN_MAP.map((size, i) => (i === 15 ? size - 1 : size))
    expect(chooseVolumeSplit(null, short, CHAPTERS, mangaDex)).toEqual({ volumeMap: mangaDex, source: 'mangadex' })
    expect(chooseVolumeSplit(null, null, CHAPTERS, [])).toBeNull()
  })

  it('takes a longer list for volumes that go by number only when it carries the name of the work', () => {
    const longer = [...KNOWN_MAP, 10]
    expect(chooseVolumeSplit(null, longer, CHAPTERS, null, true, true)?.source).toBe('wikipedia')
    expect(chooseVolumeSplit(null, longer, CHAPTERS, null, true)).toBeNull()
    expect(chooseVolumeSplit(null, longer, CHAPTERS, null, false, true)).toBeNull()
  })

  it('never replaces a split the reader edited or an existing different split', () => {
    expect(mayReplaceVolumeSplit({ volumeMap: null }, { volumeMap: [6, 6, 6], source: 'mangadex' })).toBe(true)
    expect(mayReplaceVolumeSplit({ volumeMap: [], volumeMapSource: 'manual' }, { volumeMap: [6], source: 'mangadex' })).toBe(false)
    expect(mayReplaceVolumeSplit({ volumeMap: [5, 5], volumeMapSource: 'manual' }, { volumeMap: [5, 5], source: 'mangadex' })).toBe(false)
    expect(mayReplaceVolumeSplit({ volumeMap: KNOWN_MAP, volumeMapSource: 'wikipedia' }, { volumeMap: [6, 6, 6], source: 'mangadex' })).toBe(false)
    // Re-applying the same split is harmless and keeps the recorded source accurate.
    expect(mayReplaceVolumeSplit({ volumeMap: KNOWN_MAP, volumeMapSource: 'known' }, { volumeMap: KNOWN_MAP, source: 'known' })).toBe(true)
    expect(mayReplaceVolumeSplit({ volumeMap: null }, null)).toBe(false)
  })
})

describe('automatic online decision', () => {
  it('is confident for Tokyo Ghoul:re and prefers the original Shueisha edition', () => {
    const decision = decideOnlineInfo({
      title: 'Tokyo Ghoul:re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: CHAPTERS,
      candidates: [VIZ, SHUEISHA, GLENAT, WRONG_SERIES, JACK, NOVEL],
      knownMap: KNOWN_MAP
    })
    expect(decision.candidate?.publisher).toBe('Shueisha')
    expect(decision.candidate?.id).toBe(89123)
    expect(decision.candidateConfident).toBe(true)
    expect(decision.volumeMap).toEqual(KNOWN_MAP)
    expect(decision.splitSource).toBe('known')
    expect(decision.splitConfident).toBe(true)
  })

  it('matches through the folder name even when the title differs', () => {
    const decision = decideOnlineInfo({
      title: 'Re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: [1, 2],
      candidates: [VIZ],
      knownMap: KNOWN_MAP
    })
    expect(decision.candidate?.id).toBe(VIZ.id)
    expect(decision.candidateConfident).toBe(true)
  })

  it('never claims a wrong series', () => {
    const decision = decideOnlineInfo({
      title: 'Tokyo Ghoul:re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: CHAPTERS,
      candidates: [WRONG_SERIES, JACK, NOVEL]
    })
    expect(decision.candidate).toBeNull()
    expect(decision.candidateConfident).toBe(false)
    expect(decision.splitConfident).toBe(false)
    expect(decision.volumeMap).toBeNull()
  })

  it('rejects a matching name with an inconsistent issue count', () => {
    const mismatched = candidate({ id: 4242, name: 'Tokyo Ghoul:re', publisher: 'Viz', issueCount: 14, startYear: 2017 })
    const decision = decideOnlineInfo({
      title: 'Tokyo Ghoul:re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: CHAPTERS,
      candidates: [mismatched],
      wikiSplit: KNOWN_MAP
    })
    expect(decision.candidate?.id).toBe(mismatched.id)
    expect(decision.candidateConfident).toBe(false)
    // The Wikipedia split still matches the folder and may be applied.
    expect(decision.splitConfident).toBe(true)
    expect(decision.volumeMap).toEqual(KNOWN_MAP)
  })

  it('accepts a chapter-per-issue candidate without any split', () => {
    const sixteenChapters = Array.from({ length: 16 }, (_, i) => i + 1)
    const decision = decideOnlineInfo({
      title: 'Tokyo Ghoul:re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: sixteenChapters,
      candidates: [candidate({ id: 1, name: 'Tokyo Ghoul:re', issueCount: 16 })]
    })
    expect(decision.candidateConfident).toBe(true)
    expect(decision.splitConfident).toBe(false)
    expect(decision.volumeMap).toBeNull()
  })

  it('applies a confident Wikipedia split without a ComicVine key', () => {
    const decision = decideOnlineInfo({
      title: 'Tokyo Ghoul:re',
      folderName: 'TokyoGhoulRe',
      chapterNumbers: CHAPTERS,
      candidates: [],
      wikiSplit: KNOWN_MAP
    })
    expect(decision.candidate).toBeNull()
    expect(decision.candidateConfident).toBe(false)
    expect(decision.splitConfident).toBe(true)
    expect(decision.splitSource).toBe('wikipedia')
    expect(decision.volumeMap).toEqual(KNOWN_MAP)
  })

  it('uses the MangaDex split when Wikipedia has nothing', () => {
    const decision = decideOnlineInfo({
      title: 'Choujin X',
      folderName: 'Choujin X',
      chapterNumbers: CHAPTERS,
      candidates: [],
      mangaDexSplit: [6, 6, 6]
    })
    expect(decision.splitConfident).toBe(true)
    expect(decision.splitSource).toBe('mangadex')
    expect(decision.volumeMap).toEqual([6, 6, 6])
  })

  it('is not confident with no online result at all', () => {
    const decision = decideOnlineInfo({
      title: 'Some Unknown Manga',
      folderName: 'Some Unknown Manga',
      chapterNumbers: [1, 2],
      candidates: []
    })
    expect(decision).toEqual({
      candidate: null,
      candidateConfident: false,
      volumeMap: null,
      splitSource: null,
      splitConfident: false
    })
  })
})
