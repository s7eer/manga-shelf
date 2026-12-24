import { useCallback, useEffect, useRef, useState } from 'react'
import { TRANSLATORS, TRANSLATOR_NAMES, type TranslatorStatus } from '../../../shared/translate'
import { DEFAULT_TRANSLATE_PREFS, LETTERING_FONTS, LETTERING_SIZES, NOTES_MAX, type LetteringFont, type TranslatePrefs, type TranslateStyle } from '../../../shared/translate-prefs'
import { hasBackend } from '../state/library'
import { FACES } from '../translate/fit'
import { translationStore } from '../translate/store'
import { PROGRAMS, TranslatorSetup } from '../translate/TranslatorSetup'
import { LetteringPreview } from './LetteringPreview'
import { Choices, Item, SaveError, useSaving } from './parts'

const STYLES: Record<TranslateStyle, { name: string; text: string; sample: string }> = {
  balanced: { name: 'Balanced', text: 'Clear, lively Standard Arabic. The usual choice.', sample: 'ما الذي تخطط له؟!' },
  close: { name: 'Close to the original', text: 'Stays near the wording and keeps honorifics.', sample: 'ما الذي تخطط له يا باكو-سان؟!' },
  action: { name: 'Action', text: 'Short, punchy lines for fights and shonen.', sample: 'بمَ تفكر؟!' },
  drama: { name: 'Drama', text: 'Warm and expressive, for romance and slower stories.', sample: 'ما الذي يدور في ذهنك…؟' },
  saudi: { name: 'Saudi, everyday', text: 'Spoken Saudi Arabic instead of Standard Arabic.', sample: 'وش ناوي عليه؟!' }
}

const FONTS: Record<LetteringFont, { name: string; text: string }> = {
  baloo: { name: 'Baloo', text: 'Round and warm' },
  readex: { name: 'Readex', text: 'Wide and plain' },
  playpen: { name: 'Playpen', text: 'Handwritten' },
  vazirmatn: { name: 'Vazirmatn', text: 'Clean and even' },
  plex: { name: 'IBM Plex', text: 'Formal' }
}

const WISHES = ['Keep honorifics.', 'Soften swearing.', 'Leave attack names as they sound.', 'Keep lines very short.']

const says = ({ chosen, states }: TranslatorStatus): string => {
  const { program } = PROGRAMS[chosen]
  if (states[chosen] === 'ready') return `Ready. The Translate button in the reader uses your ${TRANSLATOR_NAMES[chosen]} plan.`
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
    if (hasBackend()) void window.mangaShelf.getTranslatePrefs().then(setPrefs).catch(() => setPrefs(DEFAULT_TRANSLATE_PREFS))
  }, [check])

  const change = (part: Partial<TranslatePrefs>): void => {
    if (!prefs) return
    const next = { ...prefs, ...part }
    setPrefs(next)
    if (part.font || part.size) translationStore.setLettering({ font: next.font, size: next.size })
    void save(async () => { await window.mangaShelf.setTranslatePrefs(part) })
  }

  const chosen = status?.chosen
  return (
    <div className="set-with-preview" data-testid="translate-settings">
      <div>
        <h2>Translation</h2>
        <p className="set-lead">Chapters are translated into Arabic through your own plan and count towards its usage. Translations stay on this computer; your manga files are never changed.</p>
        <SaveError error={error} />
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
            <span className="micro" data-testid="translator-state" role="status">{failed ? 'This could not be checked.' : status ? says(status) : 'Checking…'}</span>
          </div>
          {status && chosen && status.states[chosen] !== 'ready' && <TranslatorSetup translator={chosen} state={status.states[chosen]} />}
        </Item>
        <Item title="Style" text="How the lines should sound. Used for chapters you translate from now on. Novels are always in literary Arabic.">
          <Choices label="Style" disabled={!prefs} value={prefs?.style ?? null} onChoose={(style) => change({ style })}
            choices={(Object.keys(STYLES) as TranslateStyle[]).map((id) => ({
              id, name: STYLES[id].name, text: STYLES[id].text, testId: `style-${id}`,
              sample: <span className="set-sample" lang="ar" dir="rtl">{STYLES[id].sample}</span>
            }))} />
        </Item>
        <Item title="Your own instructions" text="Optional. Added to the style above, in Arabic or English.">
          <Notes value={prefs?.notes ?? ''} disabled={!prefs} onSave={(notes) => change({ notes })} />
        </Item>
        <Item title="Lettering" text="Changes every translated chapter right away, without using your plan.">
          <Choices label="Lettering" disabled={!prefs} value={prefs?.font ?? null} onChoose={(font) => change({ font })}
            choices={LETTERING_FONTS.map((id) => ({
              id, name: FONTS[id].name, text: FONTS[id].text, testId: `font-${id}`,
              sample: <span className="set-sample is-large" lang="ar" dir="rtl" style={{ fontFamily: `"${FACES[id].family}"`, fontWeight: FACES[id].weight }}>ما الذي تخطط له؟!</span>
            }))} />
        </Item>
        <Item title="Letter size" text="Long lines still shrink to fit their bubble." side={
          <div className="switcher" role="group" aria-label="Letter size">
            {LETTERING_SIZES.map((size) => (
              <button key={size} type="button" aria-pressed={prefs?.size === size} disabled={!prefs} data-testid={`size-${size}`} onClick={() => change({ size })}>
                {size[0].toUpperCase() + size.slice(1)}
              </button>
            ))}
          </div>
        } />
      </div>
      {prefs && <LetteringPreview font={prefs.font} size={prefs.size} />}
    </div>
  )
}

/** The reader's own wishes: typed, or picked from a few usual ones. Saved a moment after the last change. */
function Notes({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (notes: string) => void }) {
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

  const toggle = (wish: string): void => setText((now) => (now.includes(wish)
    ? now.replace(wish, '').replace(/ {2,}/g, ' ').trim()
    : `${now.trim()} ${wish}`.trim().slice(0, NOTES_MAX)))
  return (
    <>
      <textarea className="set-notes" dir="auto" rows={3} maxLength={NOTES_MAX} value={text} disabled={disabled} aria-label="Your own instructions"
        placeholder="For example: خلّ أسماء الهجمات باليابانية" data-testid="translate-notes" onChange={(event) => setText(event.target.value)} />
      <div className="set-wishes">
        {WISHES.map((wish) => (
          <button key={wish} type="button" className="set-wish" aria-pressed={text.includes(wish)} disabled={disabled} onClick={() => toggle(wish)}>{wish.slice(0, -1)}</button>
        ))}
      </div>
    </>
  )
}
