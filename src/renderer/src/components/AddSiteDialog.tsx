/**
 * Paste a site's address; the app works out how to read it and shows each step.
 * The same dialog gives a site its new address when it moved.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SiteInfo, SiteProblem, SiteStep, SiteStepState } from '../../../shared/sites'
import { forgetSiteCheck, startSiteCheck, stopSiteCheck, useSiteCheck } from '../state/site-check'
import { DialogHead, Modal } from './Dialogs'

const STEPS: Array<{ id: SiteStep; label: string }> = [
  { id: 'open', label: 'Site opened' },
  { id: 'works', label: 'Titles and covers' },
  { id: 'search', label: 'Search' },
  { id: 'chapters', label: 'Chapters' },
  { id: 'pages', label: 'Pages, or the text of a novel' }
]

const PROBLEMS: Record<SiteProblem, string> = {
  'bad-address': 'That doesn’t look like a site address. Paste it from your browser, like https://example.com.',
  'already-added': 'You already have this site.',
  unreachable: 'The site didn’t answer. Check the address, or try again later.',
  'human-check': 'This site only lets people in after a “prove you are human” check, so Manga Shelf can’t read it.',
  refused: 'This site turns programs like Manga Shelf away.',
  'explicit-site': 'This site is mostly sexually explicit works, so it can’t be added.',
  'no-works': 'Manga Shelf couldn’t find any manga on this site.',
  'no-chapters': 'Manga Shelf found the titles but not their chapters.',
  'no-pages': 'Manga Shelf couldn’t get the pages or the text of a chapter. They may be locked.'
}

const NOTES: Partial<Record<SiteStepState, string>> = { missing: 'Not available', failed: 'Failed' }

/** How the sample chapter's page width reads to a person. */
export function qualityLabel(width: number): string {
  return width >= 1400 ? 'Very sharp' : width >= 1000 ? 'Sharp' : width >= 650 ? 'Good' : 'Low'
}

interface Props {
  open: boolean
  onClose(): void
  /** The site whose address changes; absent = add a new one. */
  moving?: SiteInfo | null
  /** Its new address, where that is known: it is checked at once. */
  address?: string | null
  onAdded(site: SiteInfo): void
}

export function AddSiteDialog({ open, onClose, moving, address, onAdded }: Props) {
  const title = moving ? `New address for ${moving.name}` : 'Add a site'
  return (
    <Modal open={open} onClose={onClose} labelledBy="add-site-title" id="add-site-dialog">
      <DialogHead id="add-site-title" title={title} onClose={onClose} />
      <AddSiteForm moving={moving ?? null} known={address ?? null} onClose={onClose} onAdded={onAdded} />
    </Modal>
  )
}

function AddSiteForm({ moving, known, onClose, onAdded }: { moving: SiteInfo | null; known: string | null; onClose(): void; onAdded(site: SiteInfo): void }) {
  const { steps, checking, result, broken, address: checked } = useSiteCheck(moving?.id ?? null)
  const [address, setAddress] = useState(checked || known || '')
  const [name, setName] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const error = unsaved ? 'The site could not be saved. Try again.' : broken ? 'The check could not be finished. Try again.' : ''
  const [hidden, setHidden] = useState<SiteInfo[]>([])
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    void window.mangaShelf.hiddenSites().then((list) => { if (alive.current) setHidden(list) }).catch(() => undefined)
    // What was found and not taken is not shown again; a check that still runs is.
    return () => { alive.current = false; forgetSiteCheck() }
  }, [])
  useEffect(() => { if (known && !checking && !result) void startSiteCheck(moving?.id ?? null, known) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const found = result?.site?.name
  useEffect(() => { if (found) setName(moving?.name ?? found) }, [found, moving?.name])

  const check = (event: FormEvent) => {
    event.preventDefault()
    if (address.trim() && !checking) void startSiteCheck(moving?.id ?? null, address)
  }

  const accept = async () => {
    try {
      const site = moving ? await window.mangaShelf.moveSite(moving.id) : await window.mangaShelf.addSite(name)
      onAdded(site)
      onClose()
    } catch {
      setUnsaved(true)
    }
  }

  const ready = result?.ok && result.site
  if (ready) {
    const width = result.pageWidth ?? 0
    return (
      <div className="site-ready" data-testid="site-ready">
        <p className="dialog-note">
          {result.site!.recipe.search || result.site!.recipe.index
            ? `Search, chapters and ${result.novels ? 'their text' : 'pages'} all work.`
            : `Chapters and ${result.novels ? 'their text' : 'pages'} work. It has no search.`}
        </p>
        {result.covers.length > 0 && <div className="site-covers" aria-hidden="true">{result.covers.map((cover) => <img key={cover.slice(-40)} src={cover} alt="" />)}</div>}
        {result.novels
          ? <p className="site-quality" data-testid="site-novels">This is a site for <strong>novels</strong>.</p>
          : (
            <p className="site-quality" data-testid="site-quality">
              Page quality: <strong>{qualityLabel(width)}</strong>
            </p>
          )}
        {result.gaps && <p className="site-quality" data-testid="site-gaps">Some chapters are missing from its lists.</p>}
        {!moving && (
          <label className="add-label">Name
            <input type="text" maxLength={60} dir="auto" value={name} data-testid="site-name" onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        {result.partly && <p className="site-quality" data-testid="site-partly">Some of its chapters did not open.</p>}
        {error && <p className="dialog-error" role="alert">{error}</p>}
        <div className="site-actions">
          <button type="button" className="button" data-testid="site-accept" onClick={() => void accept()}>{moving ? 'Use this address' : 'Add site'}</button>
          <button type="button" className="reader-control" onClick={() => forgetSiteCheck(address)}>Back</button>
        </div>
      </div>
    )
  }

  const started = checking || Object.keys(steps).length > 0
  return (
    <form onSubmit={check}>
      {moving && <p className="dialog-note">What you follow there stays.</p>}
      <label className="add-label">Address
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} dir="ltr" autoFocus placeholder="https://" value={address}
          disabled={checking} data-testid="site-address" onChange={(event) => setAddress(event.target.value)} />
      </label>
      {started && (
        <ul className="site-steps" aria-live="polite" data-testid="site-steps">
          {STEPS.map(({ id, label }) => {
            const state = steps[id] ?? 'waiting'
            return (
              <li key={id} className={`site-step is-${state}`} data-step={id} data-state={state}>
                <span className="site-step-mark" aria-hidden="true">{state === 'ok' ? '✓' : state === 'failed' ? '✕' : state === 'missing' ? '–' : ''}</span>
                {label}
                {state !== 'waiting' && NOTES[state as SiteStepState] && <span className="site-step-note">{NOTES[state as SiteStepState]}</span>}
              </li>
            )
          })}
        </ul>
      )}
      {checking && <p className="dialog-note">Some sites take a minute.</p>}
      {result?.problem && <p className="dialog-error" role="alert" data-testid="site-problem">{PROBLEMS[result.problem]}</p>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="site-actions">
        <button type="submit" className="button" disabled={checking || !address.trim()} data-testid="site-check">{checking ? 'Checking…' : 'Check site'}</button>
        {checking && <button type="button" className="reader-control" data-testid="site-stop" onClick={stopSiteCheck}>Stop</button>}
        {(result?.problem === 'human-check' || result?.problem === 'refused') && (
          <a className="reader-control" href={/^https?:/i.test(address) ? address : `https://${address}`} target="_blank" rel="noreferrer">Open in browser</a>
        )}
      </div>
      {!moving && hidden.length > 0 && !checking && (
        <div className="site-hidden">
          <p className="dialog-note">Sites you removed</p>
          {hidden.map((site) => (
            <button key={site.id} type="button" className="reader-control small" onClick={() => { void window.mangaShelf.restoreSite(site.id).then(() => { onAdded(site); onClose() }) }}>
              <bdi>{site.name}</bdi>
            </button>
          ))}
        </div>
      )}
    </form>
  )
}
