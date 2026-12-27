import { describe, expect, it } from 'vitest'
import { firstReading } from '../src/renderer/src/state/first-reading'

describe('a value read once and followed by events', () => {
  it('keeps the event when the first answer comes afterwards', () => {
    const seen: string[] = []
    const reading = firstReading<string>((value) => seen.push(value))
    reading.heard('new')
    reading.answered('old')
    expect(seen).toEqual(['new'])
  })
  it('uses the first answer while no event came, and later events on top of it', () => {
    const seen: string[] = []
    const reading = firstReading<string>((value) => seen.push(value))
    expect(reading.answered('first')).toBe(true)
    reading.heard('next')
    expect(seen).toEqual(['first', 'next'])
  })
  it('drops a read whose answer comes after an event, and a read that a later one overtook', () => {
    const seen: string[] = []
    const reading = firstReading<string>((value) => seen.push(value))
    const before = reading.asking()
    reading.heard('event')
    expect(before('old')).toBe(false)
    const first = reading.asking()
    const second = reading.asking()
    expect(second('newer')).toBe(true)
    expect(first('older')).toBe(false)
    expect(seen).toEqual(['event', 'newer'])
  })
  it('applies nothing once the screen is gone', () => {
    const seen: string[] = []
    const reading = firstReading<string>((value) => seen.push(value))
    reading.stop()
    expect(reading.stopped).toBe(true)
    expect(reading.answered('late')).toBe(false)
    reading.heard('event')
    expect(seen).toEqual([])
  })
})
