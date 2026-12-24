import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { light, rangeIn } from './dom-text'
import { mouth, watchVoices } from './mouth'
import type { Speed } from './prefs'
import { sentencesOf } from './sentences'
import { Speaker, voicesFor, type Script, type Sleep, type SpeakerStatus, type Spoken, type Voice } from './speaker'
import type { Flow } from './useFlow'
import { setNovelPrefs, useNovelPrefs } from './usePrefs'

const SILENT: SpeakerStatus = { state: 'off', at: null, trouble: null, slept: false }

export interface VoiceControls extends SpeakerStatus {
  /** Reading aloud is on, also while it is paused. */
  on: boolean
  /** The voices for the language that is being read, best first, and the one in use. */
  voices: Voice[]
  voice: Voice | null
  sleep: Sleep
  /** Read from a paragraph on, or from the sentence with a certain letter of it. */
  start(key: string, n: number, letter?: number): void
  stop(): void
  toggle(): void
  step(step: 1 | -1): void
  /** On from the beginning of another chapter, as soon as it is there. */
  go(key: string): void
  setSpeed(speed: Speed): void
  setVoice(voice: Voice): void
  setSleep(sleep: Sleep): void
}

interface Options {
  flow: Flow
  /** What a paragraph says on the page, in the language that is shown (0 is the chapter's name). */
  textOf(key: string, n: number): string | null
  langOf(key: string, n: number): string
  /** Changes when a chapter or a part of a translation came. */
  version: string
}

/** Reading aloud: from sentence to sentence through the text on the page, and on into the next chapter. */
export function useVoice({ flow, textOf, langOf, version }: Options): VoiceControls {
  const prefs = useNovelPrefs()
  const [status, setStatus] = useState<SpeakerStatus>(SILENT)
  const [voices, setVoices] = useState<Voice[]>([])
  const [sleep, setSleep] = useState<Sleep>(null)
  const latest = useRef({ flow, textOf, langOf, voices, chosen: prefs.voices })
  latest.current = { flow, textOf, langOf, voices, chosen: prefs.voices }

  const pick = useCallback((lang: string): Voice | null => {
    const { voices: all, chosen } = latest.current
    const fit = voicesFor(lang, all)
    return fit.find((voice) => voice.voiceURI === chosen[lang]) ?? fit[0] ?? null
  }, [])

  const { speaker, sentences, from } = useMemo(() => {
    const inParagraph = (key: string, n: number): Spoken[] => {
      const text = latest.current.textOf(key, n)
      return text ? sentencesOf(text, latest.current.langOf(key, n)).map(([start, end]) => ({ key, n, start, end })) : []
    }
    /** The first sentence from paragraph n on, or going back the last one before it. */
    const nearest = (key: string, n: number, step: 1 | -1): Spoken | null => {
      const last = latest.current.flow.laidOf(key)?.paragraphs.length ?? -1
      for (let at = n; at >= 0 && at <= last; at += step) {
        const found = inParagraph(key, at)
        if (found.length) return step > 0 ? found[0] : found[found.length - 1]
      }
      return null
    }
    const script: Script = {
      beside(spoken, step) {
        const list = inParagraph(spoken.key, spoken.n)
        // The text may have changed under it (its translation arrived): the sentence at the same letter counts.
        const at = list.findIndex(({ end }) => end > spoken.start)
        const near = list[(at < 0 ? list.length : at) + step] ?? nearest(spoken.key, spoken.n + step, step)
        if (near) return near
        const { flow: now } = latest.current
        const chapter = now.beside(spoken.key, step)
        if (!chapter) return null
        const laid = now.laidOf(chapter.key)
        if (laid) return nearest(chapter.key, step > 0 ? 0 : laid.paragraphs.length, step)
        if (step < 0) { now.before(); return null }
        now.more()
        return 'wait'
      },
      first(key) {
        const laid = latest.current.flow.laidOf(key)
        return laid ? nearest(key, 0, 1) ?? script.beside({ key, n: laid.paragraphs.length, start: 0, end: 0 }, 1) : 'wait'
      },
      text: (spoken) => latest.current.textOf(spoken.key, spoken.n)?.slice(spoken.start, spoken.end) ?? '',
      lang: (spoken) => latest.current.langOf(spoken.key, spoken.n),
      voice: pick
    }
    return { speaker: new Speaker(mouth, script, setStatus), sentences: inParagraph, from: nearest }
  }, [pick])

  useEffect(() => watchVoices(setVoices), [])
  useEffect(() => { speaker.setSpeed(prefs.speed) }, [speaker, prefs.speed])
  // A chapter it waited for, or a voice that was added.
  useEffect(() => { speaker.poke() }, [speaker, version, voices])
  // The voice belongs to the window and not to this page: it has to be told to end.
  useEffect(() => {
    const end = (): void => { speaker.stop(); light('novel-spoken', []) }
    window.addEventListener('pagehide', end)
    return () => { window.removeEventListener('pagehide', end); end() }
  }, [speaker])
  // The timer has done its work, or reading aloud was ended.
  useEffect(() => { if (status.state === 'off' || status.slept) setSleep(null) }, [status.state, status.slept])

  const lang = status.trouble?.reason === 'no-voice' ? status.trouble.lang : status.at ? langOf(status.at.key, status.at.n) : 'en'
  return {
    ...status,
    on: status.state !== 'off',
    voices: voicesFor(lang, voices),
    voice: pick(lang),
    sleep,
    start(key, n, letter = 0) {
      const spoken = sentences(key, n).find(({ end }) => end > letter) ?? from(key, n, 1)
      if (spoken) speaker.play(spoken)
    },
    stop: () => speaker.stop(),
    toggle: () => speaker.toggle(),
    step: (step) => speaker.step(step),
    go: (key) => speaker.go(key),
    setSpeed: (speed) => setNovelPrefs({ speed }),
    setVoice(voice) {
      const chosen = { ...prefs.voices, [lang]: voice.voiceURI }
      setNovelPrefs({ voices: chosen })
      latest.current.chosen = chosen
      speaker.again()
    },
    setSleep(next) { speaker.setSleep(next); setSleep(next) }
  }
}

/** Lights the sentence being read. Gives its range back, to follow it. */
export function lightSpoken(spoken: Spoken | null, element: (key: string, n: number) => HTMLElement | null = () => null): Range | null {
  const paragraph = spoken && element(spoken.key, spoken.n)
  const range = paragraph ? rangeIn(paragraph, spoken.start, spoken.end) : null
  light('novel-spoken', [range])
  return range
}
