/** One line over the works: what kind, in which language, from which sites. */
import { useEffect, useId, useRef, useState } from 'react'
import type { FeedSite } from '../../../shared/feed'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import { cssVars } from '../components/common'
import { MenuButton } from '../components/MenuButton'
import type { OfferFrom } from './list-offers'
import type { SiteArt } from './site-art'
import { chooseWord, KIND_CHOICES, LANGUAGE_CHOICES, sitesFor, siteWords, type Choice } from './site-choice'
import { SitesSheet, SlicePicture, type SheetCalls } from './SitesSheet'
import { waitsFor } from './useWall'

interface Props extends SheetCalls {
  sites: readonly SourceInfo[]
  choice: Choice
  states: ReadonlyMap<SourceId, FeedSite>
  art: Record<string, SiteArt>
  offline: boolean
  offers: ReadonlyMap<string, OfferFrom>
  /** So much waits in the lists that are kept. */
  news: number
}

/** The slices on the plate share its width, however many there are. */
const thin = (count: number): Record<string, string> => ({ '--count': String(Math.max(1, count)), '--apart': count > 24 ? '1px' : '2px' })

function Words<T extends string | null>({ label, all, value, onChoose }: { label: string; all: readonly { value: T; label: string }[]; value: T; onChoose(value: T): void }) {
  return (
    <div className="pick" role="group" aria-label={label}>
      {all.map((one) => <button key={one.label} type="button" aria-pressed={one.value === value} onClick={() => onChoose(one.value)}>{one.label}</button>)}
    </div>
  )
}

export function SitesBar({ sites, choice, states, art, offline, offers, news, onChoose, ...calls }: Props) {
  const [open, setOpen] = useState(false)
  const from = useRef<HTMLDivElement>(null), plate = useRef<HTMLButtonElement>(null), sheet = useId()
  const now = sitesFor(sites, choice), on = new Set(now.map((site) => site.id)), chosen = !!choice.sites
  const kind = (value: Choice['kind']) => onChoose(chooseWord(sites, choice, { kind: value })), language = (value: Choice['language']) => onChoose(chooseWord(sites, choice, { language: value }))

  /** Something else opens in place of the sheet, and leads back to its plate. */
  const leave = (then: () => void) => () => { setOpen(false); plate.current?.focus(); then() }
  useEffect(() => {
    if (!open) return
    const isInside = (target: EventTarget | null): boolean => target instanceof Element && (!!from.current?.contains(target) || !!target.closest('[popover], dialog'))
    const press = (event: PointerEvent) => { if (!isInside(event.target)) setOpen(false) }
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open], [popover]:popover-open')) return
      event.preventDefault()
      setOpen(false)
      plate.current?.focus()
    }
    // Leaving it with Tab closes it as well.
    const focus = (event: FocusEvent) => { if (event.target !== document.body && !isInside(event.target)) setOpen(false) }
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('keydown', key, true)
    document.addEventListener('focusin', focus)
    return () => { document.removeEventListener('pointerdown', press, true); document.removeEventListener('keydown', key, true); document.removeEventListener('focusin', focus) }
  }, [open])

  return (
    <div className="sites-bar" data-testid="sites-bar">
      <Words label="Kind" all={KIND_CHOICES} value={choice.kind} onChoose={kind} />
      <i className="pick-cut" aria-hidden="true" />
      <Words label="Language" all={LANGUAGE_CHOICES} value={choice.language} onChoose={language} />
      <div className="pick-small">
        <MenuButton label="Kind" testId="pick-kind" items={KIND_CHOICES.map((one) => ({ label: one.label, checked: one.value === choice.kind, run: () => kind(one.value) }))}>{KIND_CHOICES.find((one) => one.value === choice.kind)!.label}</MenuButton>
        <MenuButton label="Language" testId="pick-language" items={LANGUAGE_CHOICES.map((one) => ({ label: one.label, checked: one.value === choice.language, run: () => language(one.value) }))}>
          {choice.language ? LANGUAGE_CHOICES.find((one) => one.value === choice.language)!.label : 'Arabic, English'}
        </MenuButton>
      </div>
      <div className={`from${chosen ? ' has-choice' : ''}`} ref={from}>
        <button
          type="button" ref={plate} className="from-sites" data-testid="sites-plate" data-focus-key="sites-plate" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? sheet : undefined}
          aria-label={`Works from ${siteWords(now)}${news ? '. A list of sites has news' : ''}`} onClick={() => setOpen(!open)}
        >
          {news > 0 && <i className="from-news" aria-hidden="true" data-testid="list-news" />}
          <span className="thin" aria-hidden="true" style={cssVars(thin(sites.length))}>
            {sites.map(({ id }) => {
              const state = states.get(id)
              return <i key={id} className={state?.state === 'silent' && !offline ? 'is-silent' : state && waitsFor(state, Date.now()) ? 'is-waiting' : on.has(id) && !offline ? undefined : 'is-off'}><SlicePicture art={art[id]} /></i>
            })}
          </span>
          <b dir="auto">{sites.length ? siteWords(now) : ''}</b>
        </button>
        {chosen && <button type="button" className="from-all" data-testid="sites-reset" aria-label="All sites" onClick={() => onChoose({ ...choice, sites: null })}>&#215;</button>}
        {open && <SitesSheet id={sheet} plate={plate} {...{ sites, choice, states, art, offers, news, onChoose }} {...calls} onAdd={leave(calls.onAdd)} onSave={leave(calls.onSave)} onOpenFile={leave(calls.onOpenFile)} onOpenMissing={leave(calls.onOpenMissing)} />}
      </div>
    </div>
  )
}
