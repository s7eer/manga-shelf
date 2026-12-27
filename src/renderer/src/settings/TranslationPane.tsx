import { useCallback, useEffect, useRef, useState } from 'react'
import { LANGUAGES, languageOf, type LanguageId } from '../../../shared/languages/index'
import { TRANSLATORS, TRANSLATOR_NAMES, type TranslatorStatus } from '../../../shared/translate'
import { DEFAULT_TRANSLATE_PREFS, LETTERING_SIZES, NOTES_MAX, type LetteringFont, type TranslatePrefs } from '../../../shared/translate-prefs'
import { firstReading } from '../state/first-reading'
import { beforeLastSave } from '../state/last-words'
import { hasBackend } from '../state/library'
import { faceOf } from '../translate/fit'
import { translationStore } from '../translate/store'
import { PROGRAMS, TranslatorSetup } from '../translate/TranslatorSetup'
import { wishFor } from '../translation-files/wishes'
import { LetteringPreview } from './LetteringPreview'
import { Choices, Item, SaveError, useSaving } from './parts'

const FONTS: Record<LetteringFont, string> = { baloo: 'Baloo', readex: 'Readex', playpen: 'Playpen', vazirmatn: 'Vazirmatn', plex: 'IBM Plex' }

const WISHES = ['Keep honorifics.', 'Soften swearing.', 'Leave attack names as they sound.', 'Keep lines very short.']

const says = ({ chosen, states }: TranslatorStatus): string => {
  const { program } = PROGRAMS[chosen]
  if (states[chosen] === 'ready') return 'Ready.'
  return states[chosen] === 'signed-out' ? `${program} is installed but not signed in.` : `${program} is not installed on this computer.`
}
const SHORT = { ready: 'Ready', 'signed-out': 'Not signed in', 'not-installed': 'Not installed' } as const

/** Who translates, how the lines sound, and how they are lettered, with a page that shows it. */
export function TranslationPane() {
  const [status, setStatus] = useState<TranslatorStatus | null>(null)
  const [failed, setFailed] = useState(false)
  const [prefs, setPrefs] = useState<TranslatePrefs | null>(null)
  const { error, save } = useSaving()

  const check = useCallback(() => {
    if (!hasBackend()) return
    setStatus(null)
    setFailed(false)
    void window.mangaShelf.getTranslatorStatus().then(setStatus).catch(() => setFailed(true))
  }, [])
  useEffect(() => {
    check()
    if (!hasBackend()) return
    const reading = firstReading<TranslatePrefs>((prefs) => setPrefs(prefs))
    void window.mangaShelf.getTranslatePrefs().then((prefs) => { reading.answered(prefs) }).catch(() => { reading.answered(DEFAULT_TRANSLATE_PREFS) })
    const stop = window.mangaShelf.onTranslatePrefsChanged((prefs) => { reading.heard(prefs) })
    return () => { reading.stop(); stop() }
  }, [check])

  const change = (part: Partial<TranslatePrefs>): void => {
    if (!prefs) return
    const next = { ...prefs, ...part }
    setPrefs(next)
    if (part.font || part.size) translationStore.setLettering({ font: next.font, size: next.size, language: next.language })
    void save(async () => { await window.mangaShelf.setTranslatePrefs(part) })
  }

  /** Every language has its own style, lettering and wishes. */
  const into = (language: LanguageId): void => {
    if (language !== prefs?.language) void save(async () => { setPrefs(await window.mangaShelf.setTranslatePrefs({ language })) })
  }

  const chosen = status?.chosen
  const row = languageOf(prefs?.language)
  return (
    <div className="set-with-preview" data-testid="translate-settings">
      <div>
        <h2>Translation</h2>
        <p className="set-lead">Translating uses your own Claude or ChatGPT plan.</p>
        <SaveError error={error} />
        <Item title="Translate into" text="What is already translated stays, in each language.">
          <Choices label="Translate into" columns={2} disabled={!prefs} value={prefs?.language ?? null} onChoose={into}
            choices={LANGUAGES.map(({ id, name, ownName, direction, letteringSample, usualFont }) => ({
              id, name, testId: `language-${id}`, ...(ownName === name ? {} : { text: ownName }),
              sample: <span className="set-sample" lang={id} dir={direction} style={{ fontFamily: `"${faceOf(usualFont, id).family}"`, fontWeight: faceOf(usualFont, id).weight }}>{letteringSample}</span>
            }))} />
        </Item>
        <Item title="Translate with">
          <Choices label="Translate with" columns={2} disabled={!status} value={chosen ?? null}
            choices={TRANSLATORS.map((id) => ({
              id, name: TRANSLATOR_NAMES[id], text: status ? SHORT[status.states[id]] : 'Checking…', testId: `translator-${id}`, state: status?.states[id]
            }))}
            onChoose={(id) => void save(async () => {
              await window.mangaShelf.chooseTranslator(id)
              setStatus((now) => now && { ...now, chosen: id })
            })} />
          <div className="set-check">
            <button type="button" className="reader-control small" disabled={(!status && !failed) || !hasBackend()} onClick={check}>Check again</button>
            {/* What was found stands on its plate. */}
            <span className={status ? 'sr-only' : 'micro'} data-testid="translator-state" role="status">{failed ? 'Could not check the translator. Try again.' : status ? says(status) : 'Checking…'}</span>
          </div>
          {status && chosen && status.states[chosen] !== 'ready' && <TranslatorSetup translator={chosen} state={status.states[chosen]} />}
        </Item>
        <Item title="Translation file" side={<button type="button" className="reader-control small" data-testid="settings-open-translation" onClick={() => wishFor({})}>Open translation&#8230;</button>} />
        <Item title="Style" text="For chapters you translate from now on.">
          <Choices label="Style" disabled={!prefs} value={prefs?.style ?? null} onChoose={(style) => change({ style })}
            choices={row.styles.map(({ id, name, sample }) => ({
              id, name, testId: `style-${id}`,
              sample: <span className="set-sample" lang={row.id} dir={row.direction}>{sample}</span>
            }))} />
        </Item>
        <Item title="Your own instructions" text={`In ${row.name}${row.id === 'ar' ? ' or English' : ' or Arabic'}.`}>
          <Notes language={row.id} value={prefs?.notes ?? ''} disabled={!prefs} onSave={(notes) => change({ notes })} />
        </Item>
        <Item title="Lettering">
          <Choices label="Lettering" disabled={!prefs} value={prefs?.font ?? null} onChoose={(font) => change({ font })}
            choices={row.fonts.map((id) => ({
              id, name: FONTS[id], testId: `font-${id}`,
              sample: <span className="set-sample is-large" lang={row.id} dir={row.direction} style={{ fontFamily: `"${faceOf(id, row.id).family}"`, fontWeight: faceOf(id, row.id).weight }}>{row.letteringSample}</span>
            }))} />
        </Item>
        <Item title="Letter size" side={
          <div className="switcher" role="group" aria-label="Letter size">
            {LETTERING_SIZES.map((size) => (
              <button key={size} type="button" aria-pressed={prefs?.size === size} disabled={!prefs} data-testid={`size-${size}`} onClick={() => change({ size })}>
                {size[0].toUpperCase() + size.slice(1)}
              </button>
            ))}
          </div>
        } />
      </div>
      {prefs && <LetteringPreview font={prefs.font} size={prefs.size} language={prefs.language} />}
    </div>
  )
}

/** The reader's own wishes: typed, or picked from a few usual ones. Saved a moment after the last change. */
function Notes({ language, value, disabled, onSave }: { language: LanguageId; value: string; disabled: boolean; onSave: (notes: string) => void }) {
  const [text, setText] = useState(value)
  const saved = useRef(value)
  const latest = useRef({ text, onSave })
  latest.current = { text, onSave }
  const flush = useCallback(() => {
    if (latest.current.text === saved.current) return
    saved.current = latest.current.text
    latest.current.onSave(latest.current.text)
  }, [])
  // The saved text arrives a moment after the page opens.
  useEffect(() => {
    if (value === saved.current) return
    saved.current = value
    setText(value)
  }, [value])
  useEffect(() => {
    const timer = window.setTimeout(flush, 600)
    return () => window.clearTimeout(timer)
  }, [text, flush])
  useEffect(() => flush, [flush])
  // The window can be closed before that moment is over.
  useEffect(() => beforeLastSave(flush), [flush])

  const toggle = (wish: string): void => setText((now) => (now.includes(wish)
    ? now.replace(wish, '').replace(/ {2,}/g, ' ').trim()
    : `${now.trim()} ${wish}`.trim().slice(0, NOTES_MAX)))
  return (
    <>
      <textarea className="set-notes" dir="auto" rows={3} maxLength={NOTES_MAX} value={text} disabled={disabled} aria-label="Your own instructions"
        placeholder={language === 'ar' ? 'For example: خلّ أسماء الهجمات باليابانية' : 'For example: Keep attack names as they sound.'} data-testid="translate-notes" onChange={(event) => setText(event.target.value)} />
      <div className="set-wishes">
        {WISHES.map((wish) => (
          <button key={wish} type="button" className="set-wish" aria-pressed={text.includes(wish)} disabled={disabled} onClick={() => toggle(wish)}>{wish.slice(0, -1)}</button>
        ))}
      </div>
    </>
  )
}
