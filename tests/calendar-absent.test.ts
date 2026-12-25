/** Two houses print which works are missing from the issue on sale: what is read of that, and what the calendar says then. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { absentIn } from '../src/shared/calendar/absent'
import { readPage, type PageId } from '../src/shared/calendar/pages'
import { whenOf } from '../src/shared/calendar/when'
import type { CalendarWork, PagesFacts } from '../src/shared/calendar/work'

describe('the sentence on the page', () => {
  it('is believed when it holds nothing but names, reasons and the word for a break', () => {
    expect(absentIn('※『はじめの一歩』、『あひるの空』は作者体調不良のため、『ガチアクタ』は作者取材のため休載となります。ご了承ください。')).toEqual(['はじめの一歩', 'あひるの空', 'ガチアクタ'])
    expect(absentIn('※ 今月号の「怪人麗嬢」「君の「ギザ歯」が見てみたい。」は休載いたします。')).toEqual(['怪人麗嬢', '君の「ギザ歯」が見てみたい。'])
    expect(absentIn('※電子版では一部内容が異なる場合がございます。 ※『ガチアクタ』は休載です。')).toEqual(['ガチアクタ'])
  })
  it('is not believed when it says something else of a work', () => {
    for (const words of [
      '※『ブルーロック』は巻頭カラー、『ガチアクタ』は作者取材のため休載となります。', '※『ガチアクタ』は次号休載となります。', '※次号の『ガチアクタ』は休載となります。', '※『ガチアクタ』は休載明けの新章突入!',
      '※『ガチアクタ』の連載は次号から再開します。', '『ガチアクタ』は作者取材のため休載となります。', '※『ガチアクタは作者取材のため休載となります。', '※は休載となります。', '※『ガチアクタ』', ''
    ]) expect(absentIn(words), words).toEqual([])
  })
})

describe('what the calendar says of a work that is missing', () => {
  const read = (id: PageId, name = id) => readPage(id, readFileSync(resolve(__dirname, `fixtures/calendar/${name}.html`), 'utf8'), '2026-12-24')!.issues
  const pages: PagesFacts = { issues: { ...read('smaga'), ...read('joker') }, own: {} }
  const work = (id: number, native: string): CalendarWork => ({ id, title: native, romaji: null, native, names: [], country: 'JP', status: 'RELEASING', chapters: null, begins: '2020', cover: null, popularity: 1, page: '' })
  const [gachiakuta, blueLock, vanitas] = [work(144946, 'ガチアクタ'), work(106130, 'ブルーロック'), work(86568, 'ヴァニタスの手記')]
  const say = (one: CalendarWork, time: string, facts = pages): string => whenOf(one, facts, Date.parse(`${time}:00+03:00`), 'Asia/Riyadh').text

  it('names the issue it was not in beside the day of the next one', () => {
    expect(say(gachiakuta, '2026-12-24T19:00')).toBe('Tuesday 5 January, in Weekly Shonen Magazine, if it takes no break. It was not in the issue of 22 December')
    expect(say(vanitas, '2026-12-24T19:00')).toBe('Thursday 21 January, in Monthly Gangan Joker, if it takes no break. It was not in the issue of 21 December')
    expect(say(blueLock, '2026-12-24T19:00')).toBe('Tuesday 5 January, in Weekly Shonen Magazine, if it takes no break')
  })
  it('does not call it out on the day of that issue', () => {
    expect(say(blueLock, '2026-12-22T19:00')).toBe('Out today, in Weekly Shonen Magazine, if it took no break')
    expect(say(gachiakuta, '2026-12-22T19:00')).toBe('Tuesday 5 January, in Weekly Shonen Magazine, if it takes no break. It was not in the issue of 22 December')
  })
  it('says nothing of the issue after it, which that page did not know yet', () => {
    expect(say(gachiakuta, '2027-01-05T19:00')).toBe('Out today, in Weekly Shonen Magazine, if it took no break')
    expect(say(gachiakuta, '2027-01-06T19:00')).toBe(say(blueLock, '2027-01-06T19:00'))
    // Nor before that issue was there, nor where the page names no next one.
    expect(say(gachiakuta, '2026-12-22T17:00')).toBe('Today from 18:00, in Weekly Shonen Magazine, if it takes no break')
    expect(say(gachiakuta, '2026-12-24T19:00', { issues: { wsm: { ...pages.issues.wsm, next: undefined } }, own: {} })).not.toContain('not in the issue')
  })
})
