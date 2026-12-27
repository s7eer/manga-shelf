import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { letterAt } from './dom-text'
import { movesText, type ColumnControls } from './useColumn'
import { lightSpoken, type VoiceControls } from './useVoice'

export interface ReadAloud {
  /** The person scrolled somewhere else: the page stays there until the voice is in view again. */
  away: boolean
  /** Go back to the sentence that is being read. */
  toSentence(): void
  /** The person is moving through the text by hand. */
  leave(): void
  /** The person went to another chapter: they want to hear that one. */
  toChapter(key: string): void
  step(step: 1 | -1): void
  /** From the paragraph on top, or stop. */
  toggle(): void
  /** From the sentence under a point of the window. False when there is none. */
  from(x: number, y: number): boolean
}

interface Options {
  voice: VoiceControls
  column: ColumnControls
  viewport: RefObject<HTMLDivElement | null>
  /** The chapter has a name that is not a paragraph of its own: it is read first. */
  named(key: string): boolean
  /** Changes when a chapter or a part of a translation came: their paragraphs are drawn anew. */
  version: string
  /** Which language is shown. */
  translation: boolean
}

/** The page and the voice: the sentence being read is lit, and the page goes along with it. */
export function useReadAloud({ voice, column, viewport, named, version, translation }: Options): ReadAloud {
  const [away, setAway] = useState(false)
  const { at, on, state } = voice
  const silent = voice.trouble?.reason === 'no-voice'

  const lit = useCallback((): Range | null => {
    const page = column.column()
    return lightSpoken(at, (key, n) => (n === 0 ? page?.article(key)?.querySelector<HTMLElement>('.novel-title') : page?.element(key, n)) ?? null)
  }, [column, at])

  const follow = useCallback((force: boolean): void => {
    const root = viewport.current
    let range = lit()
    // Without a voice nothing is read, so the page stays where it is.
    if (!at || !root || silent) return
    if (!range) {
      // Its paragraph is not on the page: the person is far away, or asks to be brought there.
      if (!force) { setAway(true); return }
      column.jump({ key: at.key, n: Math.max(1, at.n), part: 0, gap: 0 }, root.clientHeight * 0.3)
      range = lit()
      setAway(false)
      return
    }
    const box = range.getBoundingClientRect()
    const height = root.clientHeight
    if (away && !force && (box.bottom < 0 || box.top > height)) return
    setAway(false)
    if (box.top < height * 0.1 || box.bottom > height * 0.72) column.by(box.top - height * 0.3, true)
  }, [viewport, lit, at, away, column, silent])

  useEffect(() => { follow(false) }, [at?.key, at?.n, at?.start, at?.end]) // eslint-disable-line react-hooks/exhaustive-deps
  // Paragraphs that were drawn anew, or came back onto the page, have to be lit anew.
  useEffect(() => { if (at) lit() }, [version, column.drawnOf]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const root = viewport.current
    const reader = root?.parentElement
    if (!root || !reader || !on) return
    const leave = (): void => setAway(true)
    const onWheel = (event: WheelEvent): void => { if (movesText(event)) leave() }
    reader.addEventListener('wheel', onWheel, { passive: true })
    root.addEventListener('touchmove', leave, { passive: true })
    return () => { reader.removeEventListener('wheel', onWheel); root.removeEventListener('touchmove', leave) }
  }, [viewport, on])
  // The other language: the voice goes on with the same paragraph in it.
  const shown = useRef(translation)
  useEffect(() => {
    if (shown.current === translation) return
    shown.current = translation
    if (at && state === 'playing') voice.start(at.key, at.n)
  }, [translation]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    away: on && away,
    toSentence: () => follow(true),
    leave: () => setAway(true),
    toChapter(key) {
      if (!on) return
      setAway(false)
      // What went wrong with the voice was about the text they left.
      if (voice.trouble) voice.stop()
      else voice.go(key)
    },
    step(step) { setAway(false); voice.step(step) },
    toggle() {
      if (on) { voice.stop(); return }
      const place = column.place()
      setAway(false)
      voice.start(place.key, place.start && named(place.key) ? 0 : place.n)
    },
    from(x, y) {
      const found = letterAt(x, y)
      const key = found?.paragraph.closest<HTMLElement>('[data-chapter]')?.dataset.chapter
      if (!found || !key) return false
      setAway(false)
      voice.start(key, Number(found.paragraph.dataset.n), found.letter)
      return true
    }
  }
}
