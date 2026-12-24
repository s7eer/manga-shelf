import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOVEL_PART, type NovelTranslation } from '../src/shared/novel'
import { textHash } from '../src/shared/text-hash'
import { layOut } from '../src/renderer/src/novel/laid'
import { respell, respelled } from '../src/renderer/src/novel/respell'
import { RATES, Speaker, voiceName, voicesFor, type Mouth, type Script, type SpeakerStatus, type Spoken, type Voice } from '../src/renderer/src/novel/speaker'

const voice = (name: string, lang: string, localService = true): Voice => ({ name, lang, voiceURI: name, localService })
const NAAYF = voice('Microsoft Naayf - Arabic (Saudi Arabia)', 'ar-SA')

/** Two chapters of three sentences each. The second may be on its way. */
function make({ arrived = true, voices = [NAAYF] as Voice[], silent = false } = {}) {
  const said: { text: string; rate: number }[] = []
  let current: { end(): void } | null = null
  const mouth: Mouth = {
    say: (text, _voice, rate, on) => { said.push({ text, rate }); current = on; if (!silent) on.start() },
    hush: () => { current = null }
  }
  const world = { arrived, voices, now: 0, asked: 0 }
  const sentence = (key: string, n: number): Spoken => ({ key, n, start: 0, end: 5 })
  const script: Script = {
    beside: ({ key, n }, step) => {
      if (n + step >= 1 && n + step <= 3) return sentence(key, n + step)
      if (step > 0 && key === '1') { if (world.arrived) return sentence('2', 1); world.asked++; return 'wait' }
      return step < 0 && key === '2' ? sentence('1', 3) : null
    },
    first: (key) => (key !== '2' || world.arrived ? sentence(key, 1) : 'wait'),
    text: ({ key, n }) => `${key}.${n}`,
    lang: () => 'ar',
    voice: (lang) => voicesFor(lang, world.voices)[0] ?? null
  }
  const told: SpeakerStatus[] = []
  const speaker = new Speaker(mouth, script, (status) => told.push(status), () => world.now)
  /** The voice reaches the end of what it is saying. */
  const end = () => { const now = current; current = null; now?.end() }
  return { speaker, said, end, told, world, texts: () => said.map(({ text }) => text), last: () => told[told.length - 1], start: () => speaker.play(sentence('1', 1)) }
}

describe('reading aloud', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('goes from sentence to sentence, on into the next chapter, and ends with the book', () => {
    const { start, end, texts, last } = make()
    start()
    for (let i = 0; i < 6; i++) end()
    expect(texts()).toEqual(['1.1', '1.2', '1.3', '2.1', '2.2', '2.3'])
    expect(last()).toMatchObject({ state: 'off', at: null })
  })
  it('pauses in a sentence and goes on with the same one', () => {
    const { speaker, start, end, texts, last } = make()
    start()
    end()
    speaker.toggle()
    expect(last().state).toBe('paused')
    // What the voice still reports after it was hushed counts for nothing.
    end()
    expect(texts()).toEqual(['1.1', '1.2'])
    speaker.toggle()
    expect(texts()).toEqual(['1.1', '1.2', '1.2'])
  })
  it('goes a sentence back and on, and only moves while it is paused', () => {
    const { speaker, start, texts, last } = make()
    start()
    speaker.step(1)
    speaker.step(1)
    speaker.step(-1)
    expect(texts()).toEqual(['1.1', '1.2', '1.3', '1.2'])
    speaker.pause()
    speaker.step(-1)
    speaker.step(-1)
    expect(last()).toMatchObject({ state: 'paused', at: { key: '1', n: 1 } })
    expect(texts()).toHaveLength(4)
  })
  it('waits for a chapter that is on its way', () => {
    const { speaker, start, end, texts, last, world } = make({ arrived: false })
    start()
    end(); end(); end()
    expect(last().state).toBe('waiting')
    expect(world.asked).toBeGreaterThan(0)
    speaker.poke()
    expect(texts()).toHaveLength(3)
    world.arrived = true
    speaker.poke()
    expect(texts().at(-1)).toBe('2.1')
  })
  it('goes to the chapter it is sent to, and waits for that one and no other', () => {
    const { speaker, start, end, texts, last, world } = make({ arrived: false })
    start()
    speaker.go('2')
    expect(last().state).toBe('waiting')
    // What it was saying is cut off, and the chapter it left is over.
    end()
    speaker.poke()
    expect(texts()).toEqual(['1.1'])
    world.arrived = true
    speaker.poke()
    end()
    expect(texts()).toEqual(['1.1', '2.1', '2.2'])
    speaker.go('1')
    expect(texts().at(-1)).toBe('1.1')
    expect(last().state).toBe('playing')
  })
  it('only moves to another chapter while it is paused, and going on begins there', () => {
    const { speaker, start, texts, last, world } = make()
    start()
    speaker.pause()
    speaker.go('2')
    expect(last()).toMatchObject({ state: 'paused', at: { key: '2', n: 1 } })
    speaker.go('1')
    world.arrived = false
    speaker.go('2')
    expect(last()).toMatchObject({ state: 'paused', at: { key: '1' } })
    speaker.toggle()
    expect(last().state).toBe('waiting')
    speaker.toggle()
    world.arrived = true
    speaker.poke()
    expect(last()).toMatchObject({ state: 'paused', at: { key: '2', n: 1 } })
    expect(texts()).toEqual(['1.1'])
    speaker.toggle()
    expect(texts()).toEqual(['1.1', '2.1'])
    speaker.stop()
    speaker.go('1')
    expect(last().state).toBe('off')
  })
  it('says that there is no voice, and goes on once there is one', () => {
    const { speaker, start, texts, last, world } = make({ voices: [voice('Microsoft Zira - English (United States)', 'en-US')] })
    start()
    expect(last()).toMatchObject({ state: 'paused', trouble: { reason: 'no-voice', lang: 'ar' } })
    expect(texts()).toEqual([])
    world.voices = [NAAYF]
    speaker.poke()
    expect(texts()).toEqual(['1.1'])
    expect(last()).toMatchObject({ state: 'playing', trouble: null })
  })
  it('stops when Windows ends a sentence that never began, instead of racing through the book', () => {
    const { start, end, texts, last } = make({ silent: true })
    start()
    end()
    expect(texts()).toEqual(['1.1'])
    expect(last()).toMatchObject({ state: 'paused', trouble: { reason: 'silent' } })
  })
  it('goes on by itself when the end of a sentence is lost', () => {
    const { start, texts } = make()
    start()
    vi.advanceTimersByTime(60_000)
    expect(texts().length).toBeGreaterThan(1)
  })
  it('sleeps after some minutes, at the end of a sentence', () => {
    const { speaker, start, end, texts, last, world } = make()
    start()
    speaker.setSleep(15)
    world.now = 14 * 60_000
    end()
    expect(last().state).toBe('playing')
    world.now = 15 * 60_000
    end()
    expect(last()).toMatchObject({ state: 'paused', slept: true, at: { n: 3 } })
    speaker.toggle()
    end()
    expect(texts().slice(-2)).toEqual(['1.3', '2.1'])
    expect(last().slept).toBe(false)
  })
  it('sleeps at the end of the chapter, also when the next one is not there yet', () => {
    const { speaker, start, end, texts, last, world } = make({ arrived: false })
    start()
    speaker.setSleep('chapter')
    end(); end()
    expect(last().state).toBe('playing')
    end()
    expect(last()).toMatchObject({ state: 'paused', slept: true })
    world.arrived = true
    speaker.toggle()
    expect(texts().at(-1)).toBe('2.1')
  })
  it('takes a new speed from the sentence it is in, as it sounds and not as Windows counts', () => {
    const { speaker, start, said } = make()
    start()
    speaker.setSpeed(2)
    expect(said).toEqual([{ text: '1.1', rate: 1 }, { text: '1.1', rate: RATES[2] }])
    speaker.setSpeed(2)
    expect(said).toHaveLength(2)
  })
  it('finds the voices for a language, the natural ones first, and calls them by their names', () => {
    const all = [voice('Microsoft Hoda - Arabic (Egypt)', 'ar_EG', false), NAAYF, voice('Microsoft Zira Desktop - English (United States)', 'en-US'), voice('Microsoft Hamed Online (Natural) - Arabic (Saudi Arabia)', 'ar-SA', false)]
    expect(voicesFor('ar', all).map(voiceName)).toEqual(['Hamed', 'Naayf', 'Hoda'])
    expect(voicesFor('en', all).map(voiceName)).toEqual(['Zira'])
    expect(voicesFor('arz', all)).toEqual([])
    expect(voiceName({ name: 'eSpeak Arabic' })).toBe('eSpeak Arabic')
  })
})

describe('a name that was corrected', () => {
  it('is corrected with what Arabic writes onto it, and nowhere inside another word', () => {
    expect(respell('قال سالم لليان: سالم، وسالم، بسالم! لسالم؟ «سالم»', 'سالم', 'سليم')).toBe('قال سليم لليان: سليم، وسليم، بسليم! لسليم؟ «سليم»')
    expect(respell('المسالم وسالمة', 'سالم', 'سليم')).toBe('المسالم وسالمة')
    expect(respell('نص', 'س', 'ص')).toBe('نص')
    expect(respell('أ+ب ثم أ+ب', 'أ+ب', 'ج')).toBe('ج ثم ج')
  })
  it('is corrected behind "to the" as well, which is written as one word', () => {
    const said = 'همست للدفتر، وللدفتر أذن. قال الدفتر: بالدفتر تُحفظ الديون.'
    expect(respell(said, 'الدفتر', 'السجل')).toBe('همست للسجل، وللسجل أذن. قال السجل: بالسجل تُحفظ الديون.')
    expect(respell(said, 'الدفتر', 'ليدجر')).toBe('همست لليدجر، ولليدجر أذن. قال ليدجر: بليدجر تُحفظ الديون.')
    // A person whose name only begins like it: this is another one, Layan.
    expect(respell('أعطاه لليان.', 'اليان', 'إليان', true)).toBe('أعطاه لليان.')
  })
  it('stays corrected however often the chapter is looked at, and can be corrected again', () => {
    const kept: NovelTranslation = { version: 1, count: 2, paragraphs: { 1: 'قال سالم.', 2: 'لا أحد.' }, names: { Salem: 'سالم' } }
    const once = respelled(kept, [{ name: 'Salem', arabic: 'سليم' }, { name: 'Layan', arabic: 'ليان' }])
    expect(once).toEqual({ ...kept, paragraphs: { 1: 'قال سليم.', 2: 'لا أحد.' }, names: { Salem: 'سليم' } })
    expect(respelled(once, [{ name: 'Salem', arabic: 'سليم' }])).toEqual(once)
    expect(respelled(once, [{ name: 'Salem', arabic: 'سلمان' }]).paragraphs[1]).toBe('قال سلمان.')
  })
})

describe('a kept translation and the text of today', async () => {
  const { match, before, after, sent, withItalics } = await import('../src/renderer/src/novel/arabic-text')
  const kept = (texts: string[], more: Partial<NovelTranslation> = {}): NovelTranslation => ({
    version: 1, count: texts.length - 1, paragraphs: Object.fromEntries(texts.map((text, n) => [n, `ع ${text}`])), marks: Object.fromEntries(texts.map((text, n) => [n, textHash(text)])), ...more
  })
  it('finds every paragraph by its words, when some were added, changed or taken out', () => {
    expect(match(kept(['Name', 'One.', 'Two.', 'Three.']), ['Name', 'Zero.', 'One.', 'Two, changed.', 'Three.'])).toEqual({ 0: 'ع Name', 2: 'ع One.', 4: 'ع Three.' })
  })
  it('without marks trusts only the same number of paragraphs', () => {
    expect(match(kept(['Name', 'One.'], { marks: undefined }), ['Name', 'One.'])).toEqual({ 0: 'ع Name', 1: 'ع One.' })
    expect(match(kept(['Name', 'One.'], { marks: undefined }), ['Name', 'One.', 'Two.'])).toEqual({})
  })
  it('sends the Arabic just before a part along, without a gap', () => {
    const lines = { 0: 'الاسم', 1: 'أ', 3: 'ج', 4: 'د' }
    expect(before(lines, 5)).toEqual(['ج', 'د'])
    expect(before(lines, 2)).toEqual(['أ'])
    expect(before(lines, 1)).toEqual([])
    expect(before(Object.fromEntries(Array.from({ length: 20 }, (_, n) => [n, String(n)])), 20)).toHaveLength(6)
  })
  it('sends what comes after a part along, as far as it is needed', () => {
    const texts = ['Name', 'One.', '', 'Three.', 'x'.repeat(NOVEL_PART.after), 'Five.']
    expect(after(texts, 0)).toBe(`One.\nThree.\n${'x'.repeat(NOVEL_PART.after)}`.slice(0, NOVEL_PART.after))
    expect(after(texts, 4)).toBe('Five.')
    expect(after(texts, 5)).toBe('')
  })
  it('marks the words in italics, which Arabic does not have, but not a whole paragraph', () => {
    expect(withItalics('Status, I thought.', [[0, 6, 'i']])).toBe('<i>Status</i>, I thought.')
    expect(withItalics('Not now, not here.', [[4, 7, 'i'], [4, 7, 'b'], [13, 17, 'i']])).toBe('Not <i>now</i>, not <i>here</i>.')
    // Bold only, a comma, and a thought that is the whole paragraph: there the look says it.
    expect(withItalics('Not now, not here.', [[0, 3, 'b'], [7, 8, 'i']])).toBe('Not now, not here.')
    expect(withItalics('Why did he say that?', [[0, 20, 'i']])).toBe('Why did he say that?')
    // One inside the other, as some books write them.
    expect(withItalics('Not now, not here.', [[0, 7, 'i'], [4, 7, 'i']])).toBe('<i>Not now</i>, not here.')
    expect(withItalics('a '.repeat(9999) + 'bc', [[0, 1, 'i']])).toHaveLength(20_000)
    const laid = layOut({ title: 'x', lang: 'en', dir: 'ltr', blocks: [{ k: 'h', t: 'Rain' }, { k: 'p', t: 'Oh no, she thought.', m: [[0, 5, 'i']] }, { k: 'img', src: 'x' }, { k: 'break' }, { k: 'quote', t: 'Not now.', m: [[4, 7, 'i']] }] }, 'Chapter 1')
    expect(sent(laid)).toEqual(['', 'Rain', '<i>Oh no</i>, she thought.', 'Not <i>now</i>.'])
  })
})
