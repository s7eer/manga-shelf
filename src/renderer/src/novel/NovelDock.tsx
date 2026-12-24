import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../components/icons'
import { TranslateNote } from '../translate/TranslateNote'
import type { NovelArabicControls } from './useNovelArabic'

interface Props {
  rtl: boolean
  percent: number
  /** "6 min left". */
  left: string
  onSeek(percent: number): void
  previous: string | null
  next: string | null
  onChapter(step: 1 | -1): void
  onContents(): void
  finding: boolean
  onFind(): void
  speaking: boolean
  onVoice(): void
  /** While it is read aloud: the keys of the voice in place of the slider, and what it says in place of the time left. */
  voiceKeys: ReactNode
  voiceNote: ReactNode
  arabic: NovelArabicControls
  /** Which panel is open over the bar. */
  panel: 'look' | 'voice' | null
  onLook(): void
  children: ReactNode
}

/** The bar at the foot of a novel: chapters, find, the place in the chapter, reading aloud, Arabic, the look of the page. */
export function NovelDock(props: Props) {
  const { rtl, arabic, panel } = props
  const chapter = (step: 1 | -1) => {
    const label = step > 0 ? props.next : props.previous
    const name = step > 0 ? 'Next chapter' : 'Previous chapter'
    const left = (step > 0) === rtl
    return (
      <button type="button" className="dock-button" id={step > 0 ? 'next' : 'previous'} disabled={!label} title={label ? `${name}: ${label} (${step > 0 ? 'N' : 'P'})` : name} onClick={() => props.onChapter(step)}>
        <span aria-hidden="true">{left ? '←' : '→'}</span><span className="sr-only">{name}</span>
      </button>
    )
  }
  const translate = arabic.already ? 'This chapter is in Arabic already'
    : arabic.working ? `Translating: ${arabic.progress}` : arabic.visible && arabic.complete ? 'Show the original (T)'
    : arabic.complete ? 'Show the Arabic (T)' : arabic.donePages ? 'Go on translating this chapter (T)' : 'Translate this chapter into Arabic (T)'
  return (
    <div className="reader-bottom novel-dock">
      {chapter(rtl ? 1 : -1)}
      <button type="button" className="dock-button" id="novel-contents" title="Contents (C)" aria-haspopup="dialog" onClick={props.onContents}><Icon name="contents" /><span className="sr-only">Contents</span></button>
      <button type="button" className="dock-button" id="novel-find" title="Find in this chapter (Ctrl+F)" aria-pressed={props.finding} onClick={props.onFind}><Icon name="find" /><span className="sr-only">Find in this chapter</span></button>
      <div className="reader-center">
        {props.voiceKeys ?? <Seek percent={props.percent} rtl={rtl} onSeek={props.onSeek} />}
        <p className="reader-counter" id="counter"><b data-testid="novel-percent">{props.percent}%</b> <span data-testid="novel-left">{props.voiceNote ?? props.left}</span></p>
      </div>
      <button type="button" className="dock-button" id="novel-voice" aria-pressed={props.speaking} aria-expanded={panel === 'voice'} title={props.speaking ? 'Speed, voice and timer' : 'Read aloud (R)'} onClick={props.onVoice}><Icon name="voice" /><span className="sr-only">Read aloud</span></button>
      <button type="button" className={`dock-button translate-button${arabic.working ? ' is-working' : ''}`} id="translate" aria-pressed={arabic.visible} disabled={arabic.already} title={translate} onClick={arabic.press}>
        <Icon name="translate" /><span className="sr-only">Translate</span>
      </button>
      <button type="button" className="dock-button" id="reader-view" aria-expanded={panel === 'look'} aria-controls="reader-tools" title="Page view" onClick={props.onLook}><Icon name="settings" /><span className="sr-only">Page view</span></button>
      {chapter(rtl ? -1 : 1)}
      {props.children}
      {!panel && <TranslateNote translation={arabic} />}
    </div>
  )
}

/** The slider through the chapter. It moves the page when it is let go of, and by single steps with the keys. */
function Seek({ percent, rtl, onSeek }: { percent: number; rtl: boolean; onSeek(percent: number): void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const seek = useRef(onSeek)
  seek.current = onSeek
  useEffect(() => {
    const element = input.current
    if (!element) return
    // React hears "change" for every step of a drag; the browser's own comes at the end of it.
    const done = (): void => { setDraft(null); seek.current(element.valueAsNumber) }
    element.addEventListener('change', done)
    return () => element.removeEventListener('change', done)
  }, [])
  const dir = rtl ? 'rtl' : 'ltr'
  return (
    <div className={`page-scrubber${draft !== null ? ' is-dragging' : ''}`} dir={dir}>
      <span className="page-scrubber-label" aria-hidden={draft === null}>{draft ?? percent}%</span>
      <div className="page-scrubber-track">
        <input ref={input} type="range" className="page-scrubber-input" dir={dir} min={0} max={100} step={1} value={draft ?? percent} aria-label="Place in the chapter" aria-valuetext={`${draft ?? percent} percent`}
          onChange={(event) => setDraft(event.target.valueAsNumber)} />
      </div>
    </div>
  )
}
