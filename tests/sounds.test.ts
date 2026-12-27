import { describe, expect, it } from 'vitest'
import { preparePage } from '../src/renderer/src/translate/bubbles'
import type { Rect } from '../src/renderer/src/translate/cutout'
import { pageUnit } from '../src/renderer/src/translate/fit'
import { isLeftAlone, isSound, reachOf } from '../src/renderer/src/translate/sounds'
import { BLACK, DrawnPage, WHITE } from './drawn-page'

const UNIT = pageUnit(600, 800)

describe('a sound', () => {
  it.each(['طَق', 'هاه!', 'بانغ', 'آآآآه', 'شششش', 'خشخش', 'غاباه', 'كررك!!'])('can be "%s"', (text) => { expect(isSound(text)).toBe(true) })
  it.each(['نعم!', 'لا!', 'أنا', 'شكرًا!', 'مهلًا', 'انتظر!', 'الحفرة', 'قصيدة', 'ساكاموتو!', 'انتظروا', 'ماذا؟', 'هاه…', 'تشك تشك', '!', ''])('is not "%s"', (text) => { expect(isSound(text)).toBe(false) })

  it.each(['Boom!', 'KRSH', 'Shhh', 'Aaaah', 'Hahaha', 'Koff', 'Knock'])('can be "%s" in English', (text) => { expect(isSound(text, 'en')).toBe(true) })
  it.each(['Stop!', 'Run!', 'No!', 'Yes', 'Good', 'Dad', 'Sakamoto!', 'Boom?', 'Koff…', 'Knock knock', 'Nana', '!', ''])('is not "%s" in English', (text) => { expect(isSound(text, 'en')).toBe(false) })

  const box: Rect = [100, 100, 150, 200], found = { block: [2, 2, 52, 102] as Rect, list: [box, box, box], isPartial: false, overDrawing: false }
  it('stays as it was drawn when some of its letters cannot be told from the outline, and a line of the story does not', () => {
    expect(isLeftAlone('طَق', found, box)).toBe(false)
    expect(isLeftAlone('طَق', { ...found, isPartial: true }, box)).toBe(true)
    expect(isLeftAlone('نعم!', { ...found, isPartial: true }, box)).toBe(false)
    expect(['Boom', 'Stop!'].map((text) => isLeftAlone(text, { ...found, isPartial: true }, box, 'en'))).toEqual([true, false])
  })
  it('stays when its bubble was taken for letters: they fill far more than the box', () => {
    const far = { ...found, block: [0, 0, 90, 150] as Rect }
    expect(['طَق', '!!!', 'هيا بنا'].map((text) => isLeftAlone(text, far, box))).toEqual([true, true, false])
    expect(isLeftAlone('طَق', { ...far, list: [] }, box)).toBe(false)
  })
  it('stays on a drawing when only a part of its letters was found', () => {
    const part = { ...found, block: [2, 2, 32, 102] as Rect }
    expect([isLeftAlone('طَق', { ...part, overDrawing: true }, box), isLeftAlone('طَق', part, box), isLeftAlone('نعم!', { ...part, overDrawing: true }, box)]).toEqual([true, false, false])
  })
  it('has its word near its old letters where the paper is open, and other lines have all of it', () => {
    expect(reachOf('طَق', { ...found, tall: 40 }, 1)).toBe(15)
    expect([reachOf('طَق', { ...found, tall: 14 }, 1), reachOf('نعم!', { ...found, tall: 40 }, 1)]).toEqual([Infinity, Infinity])
  })
})

describe('the bubble of a sound with gaps in its outline', () => {
  /** A bent line two pixels thick round a middle, with three gaps in it. */
  const arcs = (page: DrawnPage, [cx, cy]: [number, number], wide: number, tall: number): DrawnPage => page.paint([cx - wide - 3, cy - tall - 3, cx + wide + 3, cy + tall + 3], (px, py) => {
    const x = px - cx, y = py - cy, off = Math.abs((x / wide) ** 2 + (y / tall) ** 2 - 1) / (2 * Math.hypot(x / wide ** 2, y / tall ** 2))
    return off < 1 && Math.abs(Math.sin(Math.atan2(y / tall, x / wide) * 1.5 + 0.4)) > 0.12 ? BLACK : null
  })
  it('stays, and the word stands in it', () => {
    // Open white paper all round, and a drawing further off.
    const page = arcs(new DrawnPage().paint([0, 0, 600, 800], () => WHITE).hatching([420, 120, 560, 260], 3), [250, 400], 62, 96), empty = page.copy()
    const written = page.words(['HO', 'DO', 'FO'], 250, 400, { dot: 5 }), [place] = preparePage(page, [page.line('طَق', written)], UNIT), { room } = place
    expect(place.stays).toBe(false)
    expect(page.unlike(empty)).toBe(0)
    let farthest = 0
    for (let at = 0; at < room.free.length; at++) if (room.free[at]) farthest = Math.max(farthest, Math.abs(room.x + at % room.width - 250), Math.abs(room.y + ((at / room.width) | 0) - 400))
    expect(farthest).toBeLessThan(110)
  })
})
