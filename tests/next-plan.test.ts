/** "Translate the next chapter too": when the next chapter is begun, why not, and what the panel says of it. */
import { describe, expect, it } from 'vitest'
import { LIMIT_REST_MS, QUIET_MS, REOPENED_MS, nextLine, nextStep, type ChapterFacts, type LineFacts, type NextFacts } from '../src/renderer/src/translate/next-plan'

const chapter = (more: Partial<ChapterFacts> = {}): ChapterFacts => ({ already: false, isWhole: false, isStopped: false, ...more })
const whole = chapter({ isWhole: true })
/** Somebody reads a translated chapter, and the one after it has nothing yet. */
const reading: NextFacts = { isOn: true, isShown: true, open: whole, next: chapter(), openMs: QUIET_MS, restMs: Infinity, isBusy: false }
const step = (more: Partial<NextFacts>) => nextStep({ ...reading, ...more })

describe('the next chapter', () => {
  it('begins while a translated one is read', () => expect(nextStep(reading)).toEqual({ begin: 'next' }))
  it.each<[string, Partial<NextFacts>, string]>([
    ['the switch is off', { isOn: false }, 'off'],
    ['the open chapter is in the language of the reader as it is', { open: chapter({ already: true }) }, 'already'],
    ['the originals are shown', { isShown: false }, 'originals'],
    ['the open chapter is not translated to its end', { open: chapter() }, 'untranslated'],
    ['nobody knows yet which one is next', { next: undefined }, 'unknown'],
    ['there is none, or it is locked', { next: null }, 'last'],
    ['it is in the language of the reader as it is', { next: chapter({ already: true }) }, 'already'],
    ['it has its translation', { next: whole }, 'ready'],
    ['somebody pressed Stop in it', { next: chapter({ isStopped: true }) }, 'stopped'],
    ['it went wrong', { next: chapter({ unfinished: 'failed' }) }, 'failed'],
    ['only pages that cannot be read are missing', { next: chapter({ unfinished: 'partly' }) }, 'failed'],
    ['something else is being translated', { isBusy: true }, 'busy']
  ])('does not begin when %s', (_, more, why) => expect(step(more)).toEqual({ not: why }))
  it('waits for ten quiet seconds in the open one', () => {
    expect(step({ openMs: 0 })).toEqual({ not: 'quiet', again: QUIET_MS })
    expect(step({ openMs: QUIET_MS - 1 })).toEqual({ not: 'quiet', again: 1 })
    expect(QUIET_MS).toBe(10_000)
  })
  it('waits for an hour after a limit, whatever else is the case', () => {
    expect(step({ limitMs: 0, openMs: 0, isBusy: true })).toEqual({ not: 'limit', again: LIMIT_REST_MS })
    expect(step({ limitMs: LIMIT_REST_MS - 5 })).toEqual({ not: 'limit', again: 5 })
    expect(step({ limitMs: LIMIT_REST_MS })).toEqual({ begin: 'next' })
    expect(LIMIT_REST_MS).toBe(3_600_000)
  })
  it('goes on with one that had to step back, once nobody has asked for anything for ten seconds', () => {
    const next = chapter({ unfinished: 'paused' })
    expect(step({ next })).toEqual({ begin: 'next' })
    expect(step({ next, restMs: 1000 })).toEqual({ not: 'quiet', again: QUIET_MS - 1000 })
    expect(step({ restMs: 0 })).toEqual({ begin: 'next' })
  })
})

describe('a chapter that was begun ahead and is open now', () => {
  const open = (more: Partial<ChapterFacts>, rest: Partial<NextFacts> = {}) => step({ open: chapter(more), ...rest })
  it('goes on, also when it had gone wrong', () => {
    for (const unfinished of ['failed', 'paused', 'partly'] as const) expect(open({ unfinished })).toEqual({ begin: 'open' })
  })
  it('does not while somebody only passes through', () => expect(open({ unfinished: 'failed' }, { openMs: 500 })).toEqual({ not: 'quiet', again: REOPENED_MS - 500 }))
  it('does not after Stop, after a limit, or with the switch off', () => {
    expect(open({ unfinished: 'paused', isStopped: true })).toEqual({ not: 'stopped' })
    expect(open({ unfinished: 'paused' }, { limitMs: 1 })).toMatchObject({ not: 'limit' })
    expect(open({ unfinished: 'failed' }, { isOn: false })).toEqual({ not: 'off' })
  })
})

describe('the line under the switch', () => {
  const next = { label: 'Chapter 8', already: false, isWhole: false, isWorking: false, donePages: 0, pageCount: 0 }
  const line = (more: Partial<LineFacts> = {}) => nextLine({ isOn: true, translator: 'claude', limited: null, next, ...more })
  it('says whose plan it uses while it is off', () => {
    expect(line({ isOn: false })).toBe('Uses your Claude plan while you read.')
    expect(line({ isOn: false, translator: 'chatgpt', next: null, limited: 'claude' })).toBe('Uses your ChatGPT plan while you read.')
    expect(line({ isOn: false, translator: null })).toBe('')
  })
  it('says how far it is while it is on', () => {
    expect(line()).toBe('Starts when this chapter is translated.')
    expect(line({ next: undefined })).toBe('Starts when this chapter is translated.')
    expect(line({ next: { ...next, isWorking: true, pageCount: 20 } })).toBe('Chapter 8: 0 of 20 pages are ready.')
    expect(line({ next: { ...next, donePages: 12, pageCount: 20 } })).toBe('Chapter 8: 12 of 20 pages are ready.')
    expect(line({ next: { ...next, unfinished: 'partly', donePages: 18, pageCount: 20 } })).toBe('Chapter 8: 18 of 20 pages are ready.')
    expect(line({ next: { ...next, isWhole: true } })).toBe('Chapter 8 is ready.')
    expect(line({ next: { ...next, already: true } })).toBe('Chapter 8 is ready.')
    expect(line({ next: null })).toBe('This is the last chapter.')
  })
  it('says what went wrong', () => {
    expect(line({ limited: 'claude' })).toBe('Paused: your Claude usage limit is reached.')
    expect(line({ limited: 'chatgpt', next: { ...next, donePages: 12, pageCount: 20 } })).toBe('Paused: your ChatGPT usage limit is reached.')
    expect(line({ limited: 'claude', next: { ...next, isWhole: true } })).toBe('Chapter 8 is ready.')
    expect(line({ next: { ...next, unfinished: 'failed', donePages: 3, pageCount: 20 } })).toBe('Chapter 8 could not be translated. It is tried again when you open it.')
    expect(line({ next: { ...next, unfinished: 'failed', isWorking: true, donePages: 3, pageCount: 20 } })).toBe('Chapter 8: 3 of 20 pages are ready.')
  })
  it('keeps an Arabic name on its side', () => expect(line({ next: { ...next, label: 'الفصل 8', isWhole: true } })).toBe('\u2068الفصل 8\u2069 is ready.'))
})
