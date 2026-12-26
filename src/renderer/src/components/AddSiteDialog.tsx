/**
 * Paste a site's address; the app works out how to read it and shows each step. The address of a list of sites, or a file with
 * one, lays that list open. The same dialog gives a site its new address when it moved, and saves one's own sites as a file.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ListProblem } from '../../../shared/list-look'
import type { SiteInfo, SiteProblem, SiteStep, SiteStepState } from '../../../shared/sites'
import { KeptLists } from '../sites/KeptLists'
import { listProblem } from '../sites/list-words'
import { ListedSites } from '../sites/ListedSites'
import { SaveSites } from '../sites/SaveSites'
import { forgetSiteCheck, startSiteCheck, stopSiteCheck, useSiteCheck } from '../state/site-check'
import { closeList, forgetOpening, openList, useKeptLists, useOpenList } from '../state/site-lists'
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

/** A list that is kept, and the site it has news about. */
export interface ListToOpen {
  address: string
  row: string
}

interface ContentProps {
  onClose(): void
  /** The site whose address changes; absent = add a new one. */
  moving?: SiteInfo | null
  /** Its new address, where that is known: it is checked at once. */
  address?: string | null
  list?: ListToOpen | null
  /** What is wrong with a file that was opened as a list. */
  wrong?: { problem: ListProblem; line?: number }
  /** One's own sites are to go into a file. */
  saving?: boolean
  onAdded(site: SiteInfo): void
  /** These were taken out of a list: new ones, or some that are here and are read otherwise from now on. */
  onTaken(sites: readonly string[]): void
  /** This one, that only works of the library know, gets another address. */
  onMove(site: SiteInfo): void
}

export function AddSiteDialog({ open, ...props }: ContentProps & { open: boolean }) {
  return <Modal open={open} onClose={props.onClose} labelledBy="add-site-title" id="add-site-dialog"><Content {...props} /></Modal>
}

function Content({ onClose, moving = null, address = null, list = null, wrong, saving = false, onAdded, onTaken, onMove }: ContentProps) {
  const lies = useOpenList(), look = moving || saving ? null : lies
  // What was looked at and not taken is not shown again; what is still being taken over is.
  useEffect(() => () => { forgetOpening(); closeList() }, [])
  const title = moving ? `New address for ${moving.name}` : saving ? 'Save my sites' : !look ? 'Add a site' : look.look.place ? 'Sites in a list' : 'The sites of your works'
  return (
    <>
      <DialogHead id="add-site-title" title={title} onClose={onClose} />
      {saving ? <SaveSites onSaved={onClose} />
        : look ? (
          <ListedSites
            list={look} onTaken={(sites) => { if (sites.length) onTaken(sites); onClose() }}
            onElsewhere={({ id, name, host }, byList) => { closeList(); if (look.taken.length) onTaken(look.taken); if (!byList) onMove({ id, name, baseUrl: `https://${host}`, language: 'en' }) }}
          />
        )
          : <AddSiteForm moving={moving} known={address} list={list} wrong={wrong} onClose={onClose} onAdded={onAdded} />}
    </>
  )
}

function AddSiteForm({ moving, known, list, wrong, onClose, onAdded }: Pick<ContentProps, 'wrong' | 'onClose' | 'onAdded'> & { moving: SiteInfo | null; known: string | null; list: ListToOpen | null }) {
  const { steps, checking, result, broken, address: checked } = useSiteCheck(moving?.id ?? null)
  const [address, setAddress] = useState(checked || known || '')
  const kept = useKeptLists()
  /** What is on its way: a list that is kept, or whatever lies at the address or in the file. And what is wrong with it. */
  const [opening, setOpening] = useState<'kept' | 'any' | null>(list && 'kept')
  const [trouble, setTrouble] = useState(wrong ? listProblem(wrong.problem, wrong.line) : '')
  const [name, setName] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const error = unsaved ? 'The site could not be saved. Try again.' : broken ? 'The check could not be finished. Try again.' : ''
  const [removed, setRemoved] = useState<SiteInfo[]>([])
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    void window.mangaShelf.removedSites().then((list) => { if (alive.current) setRemoved(list) }).catch(() => undefined)
    // What was found and not taken is not shown again; a check that still runs is.
    return () => { alive.current = false; forgetSiteCheck() }
  }, [])
  useEffect(() => { if (known && !checking && !result) void startSiteCheck(moving?.id ?? null, known) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const found = result?.site?.name
  useEffect(() => { if (found) setName(moving?.name ?? found) }, [found, moving?.name])

  /** False when it looks as if a site lies there. `at`: none = the person chooses a file. */
  const lookForList = async (what: 'kept' | 'any', at?: string, row?: string): Promise<boolean> => {
    setTrouble('')
    setOpening(what)
    const found = await openList(at, row ? [row] : []).catch(() => ({ problem: 'file' as const, line: undefined }))
    if (!alive.current) return true
    setOpening(null)
    if (typeof found === 'object' && found) setTrouble(listProblem(found.problem, found.line))
    return found !== 'site'
  }
  const check = async (event: FormEvent) => {
    event.preventDefault()
    if (!address.trim() || checking || opening) return
    if (moving || !await lookForList('any', address)) void startSiteCheck(moving?.id ?? null, address)
  }
  const openKept = async (at: string, row?: string): Promise<void> => { if (!await lookForList('kept', at, row) && alive.current) setTrouble(listProblem('missing')) }
  useEffect(() => { if (list) void openKept(list.address, list.row) }, []) // eslint-disable-line react-hooks/exhaustive-deps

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
        {result.works.length > 0 && <div className="site-covers" aria-hidden="true">{result.works.slice(0, 4).map(({ title, cover }) => <img key={title} src={cover} alt="" />)}</div>}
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

  const started = checking || Object.keys(steps).length > 0, busy = checking || opening !== null
  return (
    <form onSubmit={(event) => void check(event)}>
      {moving && <p className="dialog-note">What you follow there stays.</p>}
      <label className="add-label">{moving ? 'Address' : 'Address of a site, or of a list of sites'}
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} dir="ltr" autoFocus data-first-focus placeholder="https://" value={address}
          disabled={busy} data-testid="site-address" onChange={(event) => { setAddress(event.target.value); setTrouble('') }} />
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
      {opening === 'kept' && <p className="review-status" role="status"><span className="spinner" aria-hidden="true" />Opening the list&#8230;</p>}
      {result?.problem && !opening && !trouble && <p className="dialog-error" role="alert" data-testid="site-problem">{PROBLEMS[result.problem]}</p>}
      {trouble && <p className="dialog-error" role="alert" data-testid="list-problem">{trouble}</p>}
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <div className="site-actions">
        <button type="submit" className="button" disabled={busy || !address.trim()} data-testid="site-check">{busy ? 'Checking…' : 'Check'}</button>
        {busy && <button type="button" className="reader-control" data-testid="site-stop" onClick={() => { forgetOpening(); setOpening(null); if (checking) stopSiteCheck() }}>Stop</button>}
        {!moving && !busy && <button type="button" className="reader-control" data-testid="open-list-file" onClick={() => void lookForList('any')}>Open a file&#8230;</button>}
        {(result?.problem === 'human-check' || result?.problem === 'refused') && (
          <a className="reader-control" href={/^https?:/i.test(address) ? address : `https://${address}`} target="_blank" rel="noreferrer">Open in browser</a>
        )}
      </div>
      {!moving && !checking && <KeptLists lists={kept} disabled={opening !== null} onOpen={(at) => void openKept(at)} />}
      {!moving && removed.length > 0 && !checking && (
        <div className="site-hidden">
          <p className="dialog-note">Sites you removed</p>
          {removed.map((site) => (
            <button key={site.id} type="button" className="reader-control small" onClick={() => { void window.mangaShelf.restoreSite(site.id).then(() => { onAdded(site); onClose() }) }}>
              <bdi>{site.name}</bdi>
            </button>
          ))}
        </div>
      )}
    </form>
  )
}
