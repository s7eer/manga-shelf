/** Reading moves the place, looking does not: what the library keeps while somebody wanders through a work, and what leads back. */
import { describe, expect, it } from 'vitest'
import type { Chapter, Progress } from '../src/shared/types'
import { wayBack } from '../src/shared/way-back'
import { Whereabouts, type Manner } from '../src/shared/whereabouts'

const SECOND = 1000
const MINUTE = 60 * SECOND

const chapterOf = (n: number, pageCount: number | undefined, more: Partial<Chapter> = {}): Chapter =>
  ({ key: String(n), number: n, label: `Chapter ${n}`, file: `Chapter ${n}`, kind: 'images', variants: [], ...(pageCount ? { pageCount } : {}), ...more })
const work = (count: number, pages: number | undefined = 20, more: Partial<Chapter> = {}) =>
  ({ title: 'A Work', chapters: Array.from({ length: count }, (_, index) => chapterOf(index + 1, pages, more)) })
const upTo = (n: number): string[] => Array.from({ length: n }, (_, index) => String(index + 1))
const place = (chapterKey: string | number, page: number, more: Partial<Progress> = {}): Progress => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: 1, ...more })

/** One sitting in front of a reader. `kept` is what the library knew before. */
function sitting(kept: Progress | undefined, { of = work(900), read = [] as string[], manner = 'turned' as Manner } = {}) {
  const done = new Set(read)
  const where = new Whereabouts(kept, () => ({ work: of, read: done }), manner)
  let now = 5_000_000
  let at = { chapterKey: '', page: 0 }
  const tell = (chapter: string | number, page: number, share?: number) => {
    at = { chapterKey: String(chapter), page }
    where.at({ ...at, variant: null, ...(share === undefined ? {} : { share }) }, now)
  }
  const pagesOf = (key: string) => of.chapters.find((chapter) => chapter.key === key)?.pageCount ?? 20
  const self = {
    where, done,
    wait: (ms: number) => { now += ms },
    /** To another chapter, or another page of this one: from a list, with a key, with the slider. */
    jump: (chapter: string | number, page = 2) => { where.jump(String(chapter)); tell(chapter, page) },
    /** Something is on the screen that was not jumped to. */
    tell,
    /** Turn on, spread by spread, as a person who reads: `seconds` for each. On past the last page is the next chapter. */
    turns: (count: number, seconds = 10) => {
      for (let i = 0; i < count; i++) {
        now += seconds * SECOND
        const last = pagesOf(at.chapterKey)
        if (at.page === last && at.chapterKey === of.chapters.at(-1)!.key) return
        if (at.page < last) tell(at.chapterKey, Math.min(last, at.page + 2))
        else tell(Number(at.chapterKey) + 1, 2)
        if (at.page === last) { done.add(at.chapterKey); where.finished(at.chapterKey) }
      }
    },
    back: (count: number) => { for (let i = 0; i < count; i++) { now += SECOND; if (at.page > 2) tell(at.chapterKey, at.page - 2); else tell(Number(at.chapterKey) - 1, pagesOf(String(Number(at.chapterKey) - 1))) } },
    /** Scroll on by windows, `ms` for each, in steps of a tenth. */
    scroll: (windows: number, ms: number) => { for (let i = 0; i < windows * 10; i++) { now += ms / 10; where.scrolled(0.1, now) } },
    shown: () => at,
    kept: () => { const { chapterKey, page } = where.kept!; return `${chapterKey}/${page}` },
    /** What the button in the bar says; null when there is none. */
    button: () => { const to = where.offer; return to && (wayBack(of, to, done, { chapterKey: at.chapterKey, manner: where.manner })?.words ?? null) },
    /** The other place, as the library keeps it. */
    other: () => { const spot = where.kept!.other; return spot ? `${spot.chapterKey}/${spot.page}` : null }
  }
  return self
}

describe('a look into an old chapter', () => {
  const at818 = (more: Partial<Progress> = {}) => sitting(place(818, 4, more), { read: upTo(817) })

  it('leaves the place where it is, and offers the way back', () => {
    const { where, jump, turns, kept, button, other } = at818()
    jump(3)
    expect(kept()).toBe('818/4')
    expect(button()).toBe('Back to chapter 818, page 4')
    turns(3)
    expect(kept()).toBe('818/4')
    expect(where.kept).toEqual({ chapterKey: '818', page: 4, variant: null })
    expect(other()).toBeNull()
  })

  it('is over when one goes back: nothing is left of it', () => {
    const { jump, turns, kept, button } = at818()
    jump(818, 4)
    turns(2)
    expect(kept()).toBe('818/8')
    jump(3)
    turns(2)
    jump(818, 8)
    expect(kept()).toBe('818/8')
    expect(button()).toBeNull()
    turns(1)
    expect(kept()).toBe('818/10')
  })

  it('goes on from chapter to chapter, and the way still leads to where reading stopped', () => {
    const { jump, turns, kept, button } = at818()
    for (const chapter of [3, 57, 900, 2]) { jump(chapter); turns(2) }
    expect(kept()).toBe('818/4')
    expect(button()).toBe('Back to chapter 818, page 4')
  })

  it('becomes reading after a minute in one go: the place goes along, and the one that was left stays known', () => {
    const { jump, turns, kept, button, other } = at818()
    jump(3)
    turns(5)
    expect(kept()).toBe('818/4')
    turns(1)
    expect(kept()).toBe('3/14')
    expect(other()).toBe('818/4')
    expect(button()).toBe('Back to chapter 818, page 4')
    // Through this chapter and the next ones it stays on offer.
    turns(40)
    expect(kept()).toBe('7/14')
    expect(other()).toBe('818/4')
    expect(button()).toBe('Back to chapter 818, page 4')
  })

  it('is no reading when pages are leafed through, however many', () => {
    const { jump, turns, kept } = at818()
    jump(3)
    turns(200, 0.4)
    expect(kept()).toBe('818/4')
    turns(5)
    expect(kept()).toBe('818/4')
    turns(2)
    expect(kept()).not.toBe('818/4')
  })

  it('is no reading when a page is left open for an hour', () => {
    const { jump, wait, turns, kept } = at818()
    jump(3)
    wait(60 * MINUTE)
    turns(1)
    expect(kept()).toBe('818/4')
  })

  it('counts anew after every jump', () => {
    const { jump, turns, kept } = at818()
    jump(3)
    for (const page of [4, 14, 6, 18]) { turns(1, 25); jump(3, page) }
    expect(kept()).toBe('818/4')
  })

  it('turning back does not count, and does not begin anew', () => {
    const { jump, turns, back, kept } = at818()
    jump(3)
    turns(4)
    back(1)
    expect(kept()).toBe('818/4')
    turns(2)
    expect(kept()).toBe('3/12')
  })
})

describe('the place that was left', () => {
  it('is there again in the next sitting, on every page of the older chapters', () => {
    const { jump, kept, button } = sitting(place(3, 14, { other: { chapterKey: '818', page: 4, variant: null } }), { read: upTo(817) })
    jump(3, 14)
    expect(kept()).toBe('3/14')
    expect(button()).toBe('Back to chapter 818, page 4')
  })

  it('is gone back to with one press; what was only looked into is offered for a minute, in case the press was a mistake', () => {
    const { jump, turns, kept, button, other } = sitting(place(818, 4), { read: upTo(817) })
    jump(818, 4)
    jump(3)
    turns(7)
    expect(other()).toBe('818/4')
    jump(818, 4)
    expect(kept()).toBe('818/4')
    expect(other()).toBeNull()
    expect(button()).toBe('Back to chapter 3, page 16')
    turns(5)
    expect(button()).toBe('Back to chapter 3, page 16')
    turns(1)
    expect(kept()).toBe('818/16')
    expect(button()).toBeNull()
  })

  it('is gone back to from what was read again on other days: that stays until the next chapter begins', () => {
    const { jump, turns, kept, button, other } = sitting(place(3, 14, { other: { chapterKey: '818', page: 4, variant: null } }), { read: upTo(817) })
    jump(818, 4)
    expect(kept()).toBe('818/4')
    expect(other()).toBe('3/14')
    turns(8)
    expect(button()).toBe('Back to chapter 3, page 14')
    turns(1)
    expect(kept()).toBe('819/2')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
  })

  it('a new chapter after it is read, and then the older ones go on where they were left', () => {
    // Everything up to 900 is read, and somebody reads again from the start, when 901 comes out.
    const { jump, turns, kept, button, other } = sitting(place(3, 14, { other: { chapterKey: '900', page: 20, variant: null } }), { of: work(901), read: upTo(900) })
    jump(3, 14)
    expect(button()).toBe('Back to chapter 901')
    jump(901)
    expect(kept()).toBe('901/2')
    turns(9)
    expect(kept()).toBe('901/20')
    expect(button()).toBe('Back to chapter 3, page 14')
    // Whoever closes the app here finds it again.
    expect(other()).toBe('3/14')
    jump(3, 14)
    expect(kept()).toBe('3/14')
    expect(other()).toBe('901/20')
    turns(12)
    expect(kept()).toBe('4/18')
    expect(other()).toBe('901/20')
  })

  it('is kept as well when somebody comes back from more than a chapter of reading again', () => {
    const { jump, turns, kept, button, other } = sitting(place(818, 4), { read: upTo(817) })
    jump(818, 4)
    jump(3)
    turns(12)
    expect(kept()).toBe('4/6')
    jump(818, 4)
    turns(7)
    expect(kept()).toBe('818/18')
    expect(other()).toBe('4/6')
    expect(button()).toBe('Back to chapter 4, page 6')
    turns(2)
    expect(kept()).toBe('819/2')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
  })

  it('whose chapter is gone from the work leads nowhere, and is not forgotten', () => {
    const shorter = { title: 'A Work', chapters: work(60).chapters.filter(({ key }) => key !== '48') }
    const { jump, button, other } = sitting(place(3, 14, { other: { chapterKey: '48', page: 4, variant: null } }), { of: shorter, read: upTo(47) })
    jump(3, 14)
    expect(button()).toBeNull()
    expect(other()).toBe('48/4')
    expect(wayBack(shorter, { chapterKey: '48', page: 4, variant: null }, new Set(upTo(47)))).toBeNull()
  })

  it('is reached by reading: then there is nothing to go back to', () => {
    const { jump, turns, kept, button, other } = sitting(place(816, 14, { other: { chapterKey: '818', page: 4, variant: null } }), { read: upTo(817) })
    jump(816, 14)
    turns(13)
    expect(kept()).toBe('817/20')
    expect(other()).toBe('818/4')
    turns(1)
    expect(kept()).toBe('818/2')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
  })

  it('stays the furthest one when reading goes on in a third place', () => {
    const { jump, turns, kept, other, button } = sitting(place(3, 14, { other: { chapterKey: '818', page: 4, variant: null } }), { read: upTo(817) })
    jump(3, 14)
    jump(10)
    // First of all this is a look from chapter 3.
    expect(kept()).toBe('3/14')
    expect(other()).toBe('818/4')
    expect(button()).toBe('Back to chapter 3, page 14')
    turns(7)
    expect(kept()).toBe('10/16')
    expect(other()).toBe('818/4')
    expect(button()).toBe('Back to chapter 818, page 4')
  })

  it('goes on with the next chapter once its own was finished', () => {
    const { where, jump, turns, kept, button } = sitting(place(818, 20), { read: upTo(818) })
    jump(3)
    expect(button()).toBe('Back to chapter 819')
    turns(7)
    expect(kept()).toBe('3/16')
    // The next chapter came from its own row, not over the button: that is where the way led.
    jump(819)
    expect(where.kept).toEqual({ chapterKey: '819', page: 2, variant: null })
  })

  it('with nothing left to read there is no way back', () => {
    const { jump, button } = sitting(place(900, 20), { read: upTo(900) })
    jump(3)
    expect(button()).toBeNull()
  })
})

describe('skipping ahead', () => {
  it('is a look as well: a chapter pressed by mistake costs nothing', () => {
    const { jump, turns, kept, button } = sitting(place(84, 6), { read: upTo(83) })
    jump(818)
    turns(2)
    expect(kept()).toBe('84/6')
    expect(button()).toBe('Back to chapter 84, page 6')
  })

  it('moves the place when it is read on there; the one that was left is kept until the next chapter begins', () => {
    const { jump, turns, kept, button, other } = sitting(place(84, 6), { read: upTo(83) })
    jump(818)
    turns(6)
    expect(kept()).toBe('818/14')
    expect(other()).toBe('84/6')
    expect(button()).toBe('Back to chapter 84, page 6')
    turns(4)
    expect(kept()).toBe('819/2')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
    // From here on this is where they really are.
    jump(3)
    turns(7)
    expect(kept()).toBe('3/16')
    expect(other()).toBe('819/2')
  })

  it('for more than a minute, and closed there: the place is not lost the next day either', () => {
    const { jump, turns, kept, button, other } = sitting(place(830, 16, { other: { chapterKey: '818', page: 4, variant: null } }), { read: upTo(817) })
    jump(830, 16)
    expect(button()).toBe('Back to chapter 818, page 4')
    jump(818, 4)
    expect(kept()).toBe('818/4')
    // A place that was only skipped to is offered while somebody may still want it, and is nothing for tomorrow.
    expect(button()).toBe('Back to chapter 830, page 16')
    expect(other()).toBeNull()
    turns(9)
    expect(kept()).toBe('819/2')
    expect(button()).toBeNull()
  })

  it('from one chapter to another keeps the place from before the first of them', () => {
    const { jump, turns, kept, button, other } = sitting(place(818, 4), { read: upTo(817) })
    jump(818, 4)
    for (const chapter of [830, 840, 5]) {
      jump(chapter)
      turns(7)
      expect(kept()).toBe(`${chapter}/16`)
      expect(other()).toBe('818/4')
      expect(button()).toBe('Back to chapter 818, page 4')
    }
    // Also when nothing says which chapters were read.
    const unmarked = sitting(place(3, 14, { other: { chapterKey: '818', page: 4, variant: null } }))
    unmarked.jump(3, 14)
    unmarked.turns(12)
    expect(unmarked.kept()).toBe('4/18')
    unmarked.jump(830)
    unmarked.turns(7)
    expect(unmarked.other()).toBe('818/4')
  })

  it('and in the next days it is still known which of the two is the real one', () => {
    const third = (before: Progress, read: string[]) => { const { jump, turns, other } = sitting(before, { read }); jump(500); turns(7); return other() }
    // Skipped to 830; and 901 was read in the middle of reading again.
    expect(third(place(830, 16, { other: { chapterKey: '818', page: 4, variant: null } }), upTo(817))).toBe('818/4')
    expect(third(place(890, 8, { other: { chapterKey: '3', page: 14, variant: null } }), upTo(889))).toBe('890/8')
  })

  it('over the rest of a chapter leaves a way back too', () => {
    const { jump, kept, button } = sitting(place(12, 6), { read: upTo(11) })
    jump(12, 6)
    jump(13)
    expect(kept()).toBe('12/6')
    expect(button()).toBe('Back to chapter 12, page 6')
  })
})

describe('going on', () => {
  it('from the end of a chapter into the next one moves the place at once', () => {
    const { jump, turns, kept, button } = sitting(place(12, 18), { read: upTo(11) })
    jump(12, 18)
    turns(1)
    expect(kept()).toBe('12/20')
    turns(1)
    expect(kept()).toBe('13/2')
    expect(button()).toBeNull()
  })

  it('with the next chapter in a new sitting, from any list', () => {
    const { jump, kept, button } = sitting(place(12, 20), { read: upTo(12) })
    jump(13)
    expect(kept()).toBe('13/2')
    expect(button()).toBeNull()
  })

  it('with N from anywhere in a chapter that was read before', () => {
    const { jump, kept } = sitting(place(3, 8), { read: upTo(800) })
    jump(3, 8)
    jump(4)
    expect(kept()).toBe('4/2')
  })

  it('with N over the last pages takes the place along at once: they are often a note of the translators', () => {
    const { jump, turns, kept, button, other } = sitting(place(12, 16), { read: upTo(11) })
    jump(12, 16)
    jump(13)
    expect(kept()).toBe('13/2')
    // For a moment they can be gone back to, and tomorrow nobody needs them.
    expect(button()).toBe('Back to chapter 12, page 16')
    expect(other()).toBeNull()
    turns(6)
    expect(kept()).toBe('13/14')
    expect(button()).toBeNull()
    turns(4)
    expect(kept()).toBe('14/2')
    // The same the next day, from the page of the work.
    const next = sitting(place(12, 16), { read: upTo(11) })
    next.jump(13)
    expect(next.kept()).toBe('13/2')
  })

  it('with N over them by mistake: the page is found again', () => {
    const { where, jump, turns, kept, button, other } = sitting(place(12, 16), { read: upTo(11) })
    jump(12, 16)
    jump(13)
    turns(1)
    expect(where.openAt('12')).toMatchObject({ chapterKey: '12', page: 16 })
    jump(12, 16)
    expect(kept()).toBe('12/16')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
    turns(3)
    expect(kept()).toBe('13/2')
  })

  it('with N over the last pages of each chapter, quickly, keeps up', () => {
    const { jump, turns, kept, button, other } = sitting(place(12, 16), { read: upTo(11) })
    jump(12, 16)
    for (const chapter of [13, 14, 15, 16]) {
      jump(chapter)
      expect(kept()).toBe(`${chapter}/2`)
      turns(7, 4)
      expect(kept()).toBe(`${chapter}/16`)
      expect(button()).toBe(`Back to chapter ${chapter - 1}, page 16`)
      expect(other()).toBeNull()
    }
    // In less than a minute to its end, and on.
    jump(17)
    turns(10, 4)
    expect(kept()).toBe('18/2')
    expect(button()).toBeNull()
  })

  it('with N, and N, and N is looking for something: the place stays in the first of them', () => {
    const { where, jump, turns, kept, button } = sitting(place(12, 16), { read: upTo(11) })
    jump(12, 16)
    for (const chapter of [13, 14, 15]) jump(chapter)
    expect(kept()).toBe('13/2')
    expect(button()).toBe('Back to chapter 13, page 2')
    turns(1)
    jump(3)
    expect(kept()).toBe('13/2')
    // From anywhere else the next chapter is still the next one.
    const about = sitting(place(12, 16), { read: upTo(11) })
    about.jump(12, 16)
    about.jump(30)
    about.jump(13)
    expect(about.kept()).toBe('13/2')
    // And whoever goes back at once has not been there.
    expect(where.openAt('13')).toMatchObject({ page: 2 })
  })

  it('with N before the end, chapter after chapter, is reading in one go', () => {
    const { jump, turns, kept, button, other } = sitting(place(12, 8), { read: upTo(11) })
    jump(12, 8)
    jump(13)
    turns(5, 8)
    expect(kept()).toBe('12/8')
    jump(14)
    turns(3, 8)
    expect(kept()).toBe('14/8')
    expect(other()).toBe('12/8')
    expect(button()).toBe('Back to chapter 12, page 8')
    // Not when it goes anywhere else.
    const about = sitting(place(12, 8), { read: upTo(11) })
    about.jump(12, 8)
    for (const chapter of [13, 30, 14, 40]) { about.jump(chapter); about.turns(5, 8) }
    expect(about.kept()).toBe('12/8')
  })

  it('after a chapter whose file is gone goes on with the one that is there', () => {
    const { chapters } = work(900)
    const of = { title: 'A Work', chapters: chapters.filter(({ key }) => key !== '818' && key !== '819'), away: chapters.filter(({ key }) => key === '818' || key === '819') }
    const looking = sitting(place(818, 20), { of, read: upTo(819) })
    looking.jump(3)
    expect(looking.kept()).toBe('818/20')
    expect(looking.button()).toBe('Back to chapter 820')
    const going = sitting(place(818, 20), { of, read: upTo(819) })
    going.jump(820)
    expect(going.kept()).toBe('820/2')
  })
})

describe('back over the first page', () => {
  it('into the chapter before is a look, however it was gone to', () => {
    const { jump, back, turns, kept, button } = sitting(place(12, 2), { read: upTo(11) })
    jump(12, 2)
    back(1)
    expect(kept()).toBe('12/2')
    // One turn away: the button would say what the next press of the arrow does.
    expect(button()).toBeNull()
    back(4)
    expect(button()).toBe('Back to chapter 12, page 2')
    turns(4, 3)
    turns(1, 3)
    expect(kept()).toBe('12/2')
    expect(button()).toBeNull()
    turns(1)
    expect(kept()).toBe('12/4')
  })

  it('P by mistake, and N: everything is as it was', () => {
    const { where, jump, kept } = sitting(place(12, 16), { read: upTo(11) })
    jump(12, 16)
    jump(11)
    expect(kept()).toBe('12/16')
    expect(where.openAt('12')).toMatchObject({ chapterKey: '12', page: 16 })
    expect(where.openAt('11')).toBeNull()
    expect(where.openAt('13')).toBeNull()
    jump(12, where.openAt('12')!.page)
    expect(kept()).toBe('12/16')
  })

  it('a chapter that was finished opens at its beginning when it is chosen again', () => {
    const { where, jump } = sitting(place(12, 20), { read: upTo(12) })
    jump(12, 20)
    jump(3)
    expect(where.openAt('12')).toBeNull()
  })
})

describe('jumps inside the chapter', () => {
  it('take the place along at once, and lead back', () => {
    const { jump, kept, button, other } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 16)
    expect(kept()).toBe('12/16')
    expect(button()).toBe('Back to page 4')
    // What lies behind is worth a way back now, and nothing tomorrow.
    expect(other()).toBeNull()
    jump(12, 4)
    expect(kept()).toBe('12/4')
    expect(button()).toBeNull()
  })

  it('from jump to jump lead back to where reading stopped', () => {
    const { jump, button } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    for (const page of [16, 10, 20, 12]) jump(12, page)
    expect(button()).toBe('Back to page 4')
  })

  it('of a spread or two are no jumps', () => {
    const { jump, kept, button } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 8)
    expect(kept()).toBe('12/8')
    expect(button()).toBeNull()
  })

  it('back to the first page keep the page they came from until it is reached', () => {
    const { jump, turns, kept, button, other } = sitting(place(12, 14), { read: upTo(11) })
    jump(12, 14)
    jump(12, 2)
    expect(kept()).toBe('12/2')
    expect(other()).toBe('12/14')
    turns(3)
    expect(button()).toBe('Back to page 14')
    turns(1)
    expect(kept()).toBe('12/10')
    expect(button()).toBeNull()
    expect(other()).toBeNull()
  })

  it('back to the first page, and the next day to the page they came from: the first one is known for a minute', () => {
    const { jump, turns, button, other } = sitting(place(12, 2, { other: { chapterKey: '12', page: 34, variant: null } }), { of: work(20, 60), read: upTo(11) })
    jump(12, 34)
    expect(button()).toBe('Back to page 2')
    expect(other()).toBeNull()
    turns(7)
    expect(button()).toBeNull()
  })

  it('forward are forgotten once it is read on there', () => {
    const { jump, turns, button } = sitting(place(12, 2), { of: work(20, 40), read: upTo(11) })
    jump(12, 2)
    jump(12, 20)
    turns(5)
    expect(button()).toBe('Back to page 2')
    turns(1)
    expect(button()).toBeNull()
  })

  it('are where somebody is once they have read on there, wherever they go next', () => {
    const at12 = () => { const one = sitting(place(12, 4), { read: upTo(11) }); one.jump(12, 4); one.jump(12, 12); return one }
    const looks = at12()
    looks.turns(3, 8)
    looks.jump(3)
    expect(looks.kept()).toBe('12/18')
    expect(looks.button()).toBe('Back to chapter 12, page 18')
    const goesOn = at12()
    goesOn.turns(3, 8)
    goesOn.jump(13)
    expect(goesOn.kept()).toBe('13/2')
    // Nothing was read there: it was only looked for something.
    const about = at12()
    about.turns(1)
    about.jump(3)
    expect(about.kept()).toBe('12/4')
  })

  it('to its last pages, and N: the next one is no look', () => {
    const { jump, kept } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 18)
    jump(13)
    expect(kept()).toBe('13/2')
  })

  it('to its end finish the chapter, and the next one is no look', () => {
    const { where, jump, turns, kept, button } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 20)
    expect(button()).toBe('Back to page 4')
    // A strip and a novel say so again each time the page moves there.
    for (let again = 0; again < 3; again++) {
      where.finished('12')
      expect(kept()).toBe('12/20')
      expect(button()).toBe('Back to page 4')
    }
    turns(1)
    expect(kept()).toBe('13/2')
    expect(button()).toBeNull()
  })

  it('to its end, and N: nothing leads back to the chapter that is open', () => {
    const { where, done, jump, kept, button, other } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 20)
    done.add('12')
    where.finished('12')
    jump(13)
    expect(kept()).toBe('13/2')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
    // The same for the words alone, wherever such a place comes from.
    const finished = { chapterKey: '12', page: 20, variant: null }
    expect(wayBack(work(900), finished, done, { chapterKey: '13', manner: 'turned' })).toBeNull()
    expect(wayBack(work(900), finished, done, { chapterKey: '3', manner: 'turned' })?.words).toBe('Back to chapter 13')
  })

  it('to its end by mistake, and back: nobody has read there, so nothing leads there', () => {
    const { where, done, jump, turns, kept, button, other } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    jump(12, 20)
    done.add('12')
    where.finished('12')
    jump(12, 4)
    expect(kept()).toBe('12/4')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
    turns(1)
    jump(3)
    expect(kept()).toBe('12/6')
  })

  it('far away in one file, such as a whole volume, are looks', () => {
    const volumes = { of: work(30, 200), read: upTo(11) }
    const { where, jump, turns, kept, button } = sitting(place(12, 180), volumes)
    jump(12, 180)
    jump(12, 20)
    expect(kept()).toBe('12/180')
    expect(button()).toBe('Back to page 180')
    turns(6)
    expect(kept()).toBe('12/32')
    expect(where.kept!.other).toEqual({ chapterKey: '12', page: 180, variant: null })
    // The end of the file is its end, however one got there.
    const ended = sitting(place(12, 20), volumes)
    ended.jump(12, 20)
    ended.jump(12, 200)
    ended.where.finished('12')
    expect(ended.kept()).toBe('12/200')
  })
})

describe('a work that was only opened', () => {
  it('has a place at once, and gives it up to the next chapter that is opened', () => {
    const { where, jump, turns, kept, button } = sitting(undefined)
    jump(1)
    expect(where.kept).toEqual({ chapterKey: '1', page: 2, variant: null, glance: true })
    for (const chapter of [57, 60, 58]) { turns(1); jump(chapter); expect(kept()).toBe(`${chapter}/2`); expect(button()).toBeNull() }
    turns(6)
    expect(where.kept).toEqual({ chapterKey: '58', page: 14, variant: null })
    jump(3)
    expect(kept()).toBe('58/14')
    expect(button()).toBe('Back to chapter 58, page 14')
  })

  it('also in the next sitting', () => {
    const { where, jump } = sitting(place(1, 2, { glance: true }))
    jump(57)
    expect(where.kept).toEqual({ chapterKey: '57', page: 2, variant: null, glance: true })
  })

  it('unless it was come back to, or read to its end', () => {
    const again = sitting(place(1, 2, { glance: true }))
    again.jump(1, 2)
    again.jump(57)
    expect(again.kept()).toBe('1/2')
    const ended = sitting(undefined, { of: work(20, 6) })
    ended.jump(1)
    ended.turns(2, 2)
    ended.jump(9)
    expect(ended.where.kept).toEqual({ chapterKey: '1', page: 6, variant: null })
  })
})

describe('a strip', () => {
  const long = work(200, 4)
  const strip = { of: long, manner: 'strip' as const, read: upTo(47) }

  it('moves with every scroll, and holds its place for a look', () => {
    const { where, jump, tell, scroll } = sitting(place(48, 2, { share: 0.4 }), strip)
    where.jump('48'); tell(48, 2, 0.4)
    scroll(5, 2000); tell(48, 2, 0.8)
    expect(where.kept).toEqual({ chapterKey: '48', page: 2, share: 0.8, variant: null })
    jump(3, 1)
    scroll(20, 1500); tell(3, 2, 0.5)
    expect(where.kept).toEqual({ chapterKey: '48', page: 2, share: 0.8, variant: null })
    expect(where.offer).toMatchObject({ chapterKey: '48' })
  })

  it('counts a minute of scrolling as it is read, and nothing that rushes by', () => {
    const quick = sitting(place(48, 2, { share: 0.4 }), strip)
    quick.jump(3, 1)
    quick.scroll(400, 200)
    quick.tell(5, 1, 0.5)
    expect(quick.kept()).toBe('48/2')
    const read = sitting(place(48, 2, { share: 0.4 }), strip)
    read.jump(3, 1)
    read.scroll(41, 1500)
    read.tell(3, 4, 0.2)
    expect(read.kept()).toBe('3/4')
    expect(read.other()).toBe('48/2')
  })

  it('says how far down it was, not a page', () => {
    const { where, jump, tell, button } = sitting(place(48, 2, { share: 0.4 }), strip)
    where.jump('48'); tell(48, 2, 0.4)
    where.jump(); tell(48, 4, 0.5)
    expect(button()).toBe('Back to 35%')
    jump(3, 1)
    expect(button()).toBe('Back to chapter 48, 35%')
  })

  it('at the beginning of its chapter says only which one', () => {
    const { where, tell, button } = sitting(place(48, 1), strip)
    where.jump('48'); tell(48, 1, 0)
    where.jump(); tell(48, 3, 0.5)
    expect(button()).toBe('Back to where you were')
    where.jump('3'); tell(3, 1, 0)
    expect(button()).toBe('Back to chapter 48')
  })

  it('goes on with N over its last tenth', () => {
    const { where, tell, kept, button } = sitting(place(48, 4, { share: 0.7 }), strip)
    where.jump('48'); tell(48, 4, 0.7)
    where.jump('49'); tell(49, 1, 0)
    expect(kept()).toBe('49/1')
    expect(button()).toBe('Back to chapter 48, 93%')
    where.jump('48'); tell(48, 4, 0.7)
    expect(kept()).toBe('48/4')
    expect(button()).toBeNull()
  })

  it('gone to its end with the slider, and N: nothing leads back to the chapter that is open', () => {
    const { where, done, tell, kept, button, other } = sitting(place(48, 1, { share: 0.4 }), strip)
    where.jump('48'); tell(48, 1, 0.4)
    where.jump(); tell(48, 4, 0.5)
    done.add('48')
    where.finished('48')
    // The end has been seen, and it moves a little further.
    tell(48, 4, 0.9)
    where.jump('49'); tell(49, 1, 0)
    expect(kept()).toBe('49/1')
    expect(other()).toBeNull()
    expect(button()).toBeNull()
  })

  it('one long picture has places in it as well', () => {
    const { where, tell, kept, button } = sitting(place(48, 1, { share: 0.1 }), { of: work(60, 1), manner: 'strip' })
    where.jump('48'); tell(48, 1, 0.1)
    where.jump(); tell(48, 1, 0.8)
    expect(kept()).toBe('48/1')
    expect(where.kept!.share).toBe(0.8)
    expect(button()).toBe('Back to 10%')
  })

  it('that opened under the one being read is gone on with, also without a stop at the border', () => {
    const { where, tell, kept, button } = sitting(place(48, 1, { share: 0.1 }), { of: work(60, 1), manner: 'strip' })
    where.jump('48'); tell(48, 1, 0.1)
    // Held down for a whole chapter: the last word was from its beginning.
    tell(49, 1, 0)
    expect(kept()).toBe('49/1')
    expect(button()).toBeNull()
  })
})

describe('a novel', () => {
  const novel = { of: work(100, 150, { kind: 'text' }), manner: 'text' as const, read: upTo(56) }

  it('takes two minutes, for a window of it takes one', () => {
    const { where, jump, scroll, tell, kept, other } = sitting(place(57, 60), novel)
    jump(3, 1)
    scroll(1, 70 * SECOND)
    tell(3, 9)
    expect(kept()).toBe('57/60')
    scroll(1, 70 * SECOND)
    tell(3, 18)
    expect(kept()).toBe('3/18')
    expect(other()).toBe('57/60')
    expect(where.offer).toMatchObject({ chapterKey: '57', page: 60 })
  })

  it('is searched through without moving the place', () => {
    const { jump, scroll, tell, kept } = sitting(place(57, 60), novel)
    jump(3, 1)
    scroll(80, 800)
    tell(3, 140)
    expect(kept()).toBe('57/60')
  })

  it('says a part, as its bar does', () => {
    const { jump, button } = sitting(place(57, 60), novel)
    jump(3, 1)
    expect(button()).toBe('Back to chapter 57, 40%')
  })

  it('names the volume where the chapters of each book begin at 1', () => {
    const books = { title: 'A Novel', chapters: [1, 2].flatMap((volume) => [1, 2, 3].map((n) => chapterOf(3 * volume - 3 + n, 100, { label: `Chapter ${n}`, file: `Lamp Keeper v0${volume}.epub#${n}`, kind: 'text' }))) }
    const { jump, button } = sitting(place(5, 50), { of: books, manner: 'text', read: upTo(4) })
    jump(1, 1)
    expect(button()).toBe('Back to volume 2, chapter 2, 50%')
  })
})

describe('small things', () => {
  it('a jump to a chapter that is still on its way does not take the old page for it', () => {
    const { where, tell, kept } = sitting(place(12, 4), { read: upTo(11) })
    where.jump('12'); tell(12, 4)
    where.jump('3')
    tell(12, 6)
    expect(kept()).toBe('12/6')
    tell(3, 2)
    expect(kept()).toBe('12/6')
  })

  it('opens at the saved page after a jump that did not open', () => {
    const { where, jump, kept } = sitting(place(12, 10), { read: upTo(11) })
    jump(12, 10)
    jump(3)
    where.jump('12')
    expect(where.openAt('12')).toMatchObject({ page: 10 })
    where.failed('12')
    expect(where.offer).toMatchObject({ chapterKey: '12', page: 10 })
    jump(12, where.openAt('12')?.page ?? 1)
    expect(kept()).toBe('12/10')
  })

  it('a chapter that does not open has a way back as well', () => {
    const { where, tell, button } = sitting(place(12, 14), { read: upTo(11) })
    where.jump('12')
    expect(where.offer).toBeNull()
    tell(12, 14)
    where.jump('3')
    expect(where.offer).toMatchObject({ chapterKey: '12', page: 14 })
    where.jump('12')
    expect(where.offer).toBeNull()
    tell(12, 14)
    expect(button()).toBeNull()
    // The next one after a chapter that was read to its end is no look, also when it does not open.
    const ended = sitting(place(12, 20), { read: upTo(12) })
    ended.jump(12, 20)
    ended.where.jump('13')
    expect(ended.where.offer).toBeNull()
  })

  it('over the last pages the way back is there from the press on, also when the next one does not open', () => {
    const { where, tell, kept } = sitting(place(12, 17), { read: upTo(11) })
    where.jump('12'); tell(12, 17)
    where.jump('13')
    expect(where.offer).toMatchObject({ chapterKey: '12', page: 17 })
    expect(kept()).toBe('12/17')
    tell(13, 2)
    expect(where.offer).toMatchObject({ chapterKey: '12', page: 17 })
    expect(kept()).toBe('13/2')
  })

  it('leads back to what was on the screen, when the next one does not open', () => {
    // Come over the last pages of the one before, or with the slider: the place has gone along, and the way back knows both.
    for (const [from, to, left] of [[place(12, 17), 13, '12'], [place(13, 2), 13, '13']] as const) {
      const { where, jump, turns } = sitting(from, { read: upTo(11) })
      jump(from.chapterKey, from.page)
      jump(to, 12)
      turns(1)
      expect(where.offer).toMatchObject({ chapterKey: left })
      where.jump('14')
      expect(where.offer).toMatchObject({ chapterKey: '13', page: 14 })
      expect(where.openAt('13')).toMatchObject({ page: 14 })
      jump(13, 14)
      expect(where.kept).toMatchObject({ chapterKey: '13', page: 14 })
      expect(where.offer).toMatchObject({ chapterKey: left })
    }
  })

  it('back into the chapter that was left a moment ago, before the other one was there', () => {
    const { where, tell } = sitting(place(12, 14), { read: upTo(11) })
    where.jump('12'); tell(12, 14)
    where.jump('3')
    expect(where.openAt('12')).toMatchObject({ chapterKey: '12', page: 14 })
    expect(where.openAt('3')).toBeNull()
    where.jump('12'); tell(12, 14)
    expect(where.openAt('12')).toBeNull()
    expect(where.offer).toBeNull()
  })

  it('an edition is a part of the place', () => {
    const { where, jump } = sitting(place(12, 4), { read: upTo(11) })
    jump(12, 4)
    where.at({ chapterKey: '12', page: 4, variant: 'color' }, 9_000_000)
    expect(where.kept).toEqual({ chapterKey: '12', page: 4, variant: 'color' })
    jump(3)
    expect(where.offer).toMatchObject({ chapterKey: '12', page: 4, variant: 'color' })
  })

  it('nothing is told before a page was shown', () => {
    const { where } = sitting(place(12, 4))
    expect(where.offer).toBeNull()
    expect(where.kept).toEqual({ chapterKey: '12', page: 4, variant: null })
    expect(sitting(undefined).where.kept).toBeNull()
  })
})

/** Ten thousand steps of somebody who presses everything: whatever happens, the way back leads to where he really was. */
describe('whatever is pressed', () => {
  const COUNT = 60
  const random = (seed: number) => () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648 }
  const at = ({ chapterKey, page }: { chapterKey: string; page: number }) => `${chapterKey}/${page}`
  const far = ({ chapterKey, page }: { chapterKey: string; page: number }) => Number(chapterKey) * 1000 + page

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('no place where somebody read is lost (%i)', (seed) => {
    const next = random(seed)
    const pick = (from: number, to: number) => from + Math.floor(next() * (to - from + 1))
    const { where, jump, turns, back, kept, button, shown } = sitting(place(20, 6), { of: work(COUNT), read: upTo(19) })
    let looks = 0
    let presses = 0
    let others = 0
    jump(20, 6)
    for (let step = 0; step < 1250; step++) {
      const before = where.kept!
      const offered = where.offer
      const what = next()
      if (what < 0.35) {
        // A short look somewhere else. The place is where it was; from a page that was only peeked at it goes back to where he read.
        const target = pick(1, COUNT)
        const near = [before, before.other, offered].flatMap((spot) => (spot ? [-1, 0, 1].map((by) => Number(spot.chapterKey) + by) : []))
        jump(target, pick(1, 10) * 2)
        turns(pick(0, 3), pick(2, 12))
        if (!before.glance && !near.includes(target)) {
          looks++
          const really = [at(before), offered && at(offered)]
          // Or he came to the place he had left before that one: then this one is the way back.
          if (!really.includes(kept())) { others++; expect(really).toContain(where.kept!.other ? at(where.kept!.other) : where.offer && at(where.offer)) }
          else expect(where.offer && at(where.offer)).toBe(kept())
        }
      } else if (what < 0.75) turns(pick(1, 12), pick(1, 20))
      else if (what < 0.9) { if (Number(shown().chapterKey) > 2) back(pick(1, 4)) }
      else if (offered && button()) {
        const inside = where.openAt(offered.chapterKey) ?? (offered.chapterKey === shown().chapterKey ? offered : null)
        if (inside) {
          presses++
          jump(inside.chapterKey, inside.page)
          expect(kept()).toBe(at(inside))
        }
      }
      const now = where.kept!
      if (now.other) expect(Math.abs(far(now.other) - far(now))).toBeGreaterThan(4)
      // What is on the screen is the place, or there is a way back to it.
      const to = where.offer
      if (!to) expect(Math.abs(far(now) - far(shown()))).toBeLessThan(1000)
    }
    expect(looks).toBeGreaterThan(100)
    expect(others).toBeLessThan(looks / 10)
    expect(presses).toBeGreaterThan(20)
  })
})
