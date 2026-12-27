import type { MouseEvent, ReactNode } from 'react'
import { languageOf } from '../../../shared/languages/index'
import type { ReaderMode, UpscalerStatus } from '../../../shared/types'
import { Icon, type IconName } from '../components/icons'
import { EnhanceStatusChip } from '../components/EnhanceStatusChip'
import type { PagesButton } from './useChapterPages'
import type { EnhanceChip } from './useEnhance'
import { isSecondClick } from './useReaderChrome'
import { TranslateNote } from '../translate/TranslateNote'
import type { TranslationControls } from '../translate/useTranslation'

const MODES: { value: ReaderMode; label: string; icon: IconName }[] = [
  { value: 'spread', label: 'Double page', icon: 'spread' },
  { value: 'single', label: 'Single page', icon: 'single' },
  { value: 'vertical', label: 'Vertical scroll', icon: 'scroll' }
]

interface Props {
  rtl: boolean
  canNext: boolean
  canPrev: boolean
  onTurn(delta: 1 | -1): void
  mode: ReaderMode
  onMode(mode: ReaderMode): void
  counter: ReactNode
  /** The counter changes all the time in a strip: a screen reader is not told each time. */
  counting?: boolean
  /** A press on the counter shows all pages. Not while the chapter is on its way, or did not open. */
  pages: PagesButton | null
  scrubber: ReactNode
  chip: EnhanceChip | null
  enhanceOn: boolean
  enhanceStatus: UpscalerStatus | null
  onEnhance(): void
  /** DOM id of the Enhance button (the web reader keeps its own id). */
  enhanceId?: string
  translation: TranslationControls
  viewOpen: boolean
  onView(open: boolean): void
  /** The "Page view" options (ReaderTools), kept mounted and hidden while closed. */
  children: ReactNode
}

/** The bar floating over the foot of the page: turn, layout, place in the chapter with all its pages behind it, Enhance, page view. */
export function ReaderDock(props: Props) {
  const { rtl, translation } = props
  const downwards = props.mode === 'vertical'
  const enhanceReady = props.enhanceStatus?.available === true
  const enhanceNote = !props.enhanceStatus
    ? 'Checking Upscaling…'
    : enhanceReady
      ? 'Make pages sharper'
      : props.enhanceStatus.reason ?? 'Upscaling needs a compatible graphics card.'
  /** A strip goes on by a step for each click. */
  const turn = (delta: 1 | -1) => (event: MouseEvent) => { if (downwards || !isSecondClick(event)) props.onTurn(delta) }
  const next = (
    <button type="button" className="dock-button" id="next" title={downwards ? 'Scroll down' : 'Next page'} disabled={!props.canNext} onClick={turn(1)}>
      {rtl && <span aria-hidden="true">{downwards ? '↓' : '←'}</span>}<span className="dock-word"> Next </span>{!rtl && <span aria-hidden="true">{downwards ? '↓' : '→'}</span>}
    </button>
  )
  const previous = (
    <button type="button" className="dock-button" id="previous" title={downwards ? 'Scroll up' : 'Previous page'} disabled={!props.canPrev} onClick={turn(-1)}>
      {!rtl && <span aria-hidden="true">{downwards ? '↑' : '←'}</span>}<span className="dock-word"> Previous </span>{rtl && <span aria-hidden="true">{downwards ? '↑' : '→'}</span>}
    </button>
  )
  return (
    <div className="reader-bottom">
      {rtl ? next : previous}
      <div className="dock-group" role="group" aria-label="Layout">
        {MODES.map((mode) => (
          <button key={mode.value} type="button" className="dock-button" aria-pressed={props.mode === mode.value} title={mode.label} onClick={() => props.onMode(mode.value)}>
            <Icon name={mode.icon} /><span className="sr-only">{mode.label}</span>
          </button>
        ))}
      </div>
      <div className="reader-center">
        {props.scrubber}
        <p className="reader-counter" id="counter" aria-live={props.counting ? 'off' : 'polite'}>
          {props.pages
            ? <button type="button" className="counter-button" id="reader-pages" title={`${props.pages.name} (G)`} aria-haspopup="dialog" aria-controls="reader-all-pages" aria-expanded={props.pages.open} onClick={props.pages.onToggle}>
              <Icon name="pages" size={16} /><span data-longest={props.pages.longest}>{props.counter}</span>
            </button>
            : props.counter}
        </p>
        {props.chip && <EnhanceStatusChip chip={props.chip} />}
      </div>
      <button type="button" className="dock-button enhance-toggle" id={props.enhanceId ?? 'enhance-toggle'} aria-pressed={props.enhanceOn && enhanceReady}
        aria-describedby="enhance-toggle-note" disabled={!enhanceReady} title={enhanceNote} onClick={props.onEnhance}>
        <Icon name="spark" /><span className="sr-only">Upscale</span>
      </button>
      <span id="enhance-toggle-note" className="sr-only">{enhanceNote}</span>
      <button type="button" className={`dock-button translate-button${translation.working ? ' is-working' : ''}`} id="translate" aria-pressed={translation.visible}
        title={translation.working ? `Translating: ${translation.donePages} of ${translation.pageCount} pages` : translation.visible ? 'Show original' : translation.donePages ? 'Show the translation' : `Translate this chapter into ${languageOf(translation.language).name}`} onClick={translation.press}>
        <Icon name="translate" /><span className="sr-only">Translate</span>
      </button>
      <button type="button" className="dock-button" id="reader-view" aria-expanded={props.viewOpen} aria-controls="reader-tools" title="Page view" onClick={() => props.onView(!props.viewOpen)}>
        <Icon name="settings" /><span className="sr-only">Page view</span>
      </button>
      {rtl ? previous : next}
      {props.children}
      {!props.viewOpen && <TranslateNote translation={translation} />}
    </div>
  )
}
