/** Sites before the first one: a field for its address, and five drawings that light up step by step and take colour from the works of the site that was found. */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SiteInfo } from '../../../shared/sites'
import { cssVars } from '../components/common'
import { FIVE } from '../drawn/ink'
import { Slice } from '../drawn/Slice'
import { forgetSiteCheck, startSiteCheck, stopSiteCheck, useSiteCheck } from '../state/site-check'
import { forgetOpening, openList, useKeptLists } from '../state/site-lists'
import { listProblem, missingSiteWords, removedSiteWords } from './list-words'
import { SITE_PROBLEM_WORDS } from './site-problem-words'
import { useMissingSites } from './missing'
import { chapterOf, EMPTY, factsOf, LONGEST, nameLines, standing, STEPS } from './first-site-words'
import type { SiteDialogs } from './SiteDialogs'

/** `find`: a name that somebody wanted to look for on their sites. The page that comes with the first one does that. */
export function FirstSite({ dialogs: { add, openFile, openMissing, added }, find }: { dialogs: SiteDialogs; find?: string }) {
  const { steps, checking, result, broken, address: checked } = useSiteCheck(null)
  const [address, setAddress] = useState(checked), [looking, setLooking] = useState(false), [trouble, setTrouble] = useState('')
  const lists = useKeptLists(), missing = useMissingSites(), field = useRef<HTMLInputElement>(null), alive = useRef(true)
  const [removed, setRemoved] = useState<SiteInfo[]>([])
  // One that somebody removed is among those, and comes back as it was.
  const lost = missing.filter(({ id }) => !removed.some((site) => site.id === id))
  // What was found and not taken is not shown again; a check that still runs is.
  useEffect(() => {
    alive.current = true
    void window.mangaShelf.removedSites().then((sites) => { if (alive.current) setRemoved(sites) }).catch(() => undefined)
    return () => { alive.current = false; forgetSiteCheck() }
  }, [])

  // The field was off meanwhile: whoever typed the address corrects it there.
  const problem = result?.problem
  useEffect(() => { if (problem) field.current?.focus() }, [problem])

  const site = result?.ok ? result.site : undefined, busy = checking || looking
  const at = busy || result?.problem ? standing(looking ? {} : steps, looking ? undefined : result?.problem) : null
  const name = site && nameLines(site.name), lines = name ? name.lines : at ? at.says : EMPTY

  const check = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!address.trim()) { field.current?.focus(); return }
    forgetSiteCheck(address)
    setTrouble('')
    setLooking(true)
    // A list of sites can lie there: then that one is laid open.
    const found = await openList(address).catch(() => 'site' as const)
    if (!alive.current) return
    setLooking(false)
    if (found === 'site') void startSiteCheck(null, address)
    else if (found === 'open') add()
    else if (found) setTrouble(listProblem(found.problem, found.line))
  }
  const stop = () => { forgetOpening(); setLooking(false); if (checking) stopSiteCheck(); window.setTimeout(() => field.current?.focus()) }
  const another = () => { forgetSiteCheck(address); window.setTimeout(() => { field.current?.focus(); field.current?.select() }) }
  const accept = async () => {
    try { added(await window.mangaShelf.addSite(site!.name)) } catch { setTrouble('The site could not be saved. Try again.') }
  }
  const bringBack = async (site: SiteInfo) => {
    try { await window.mangaShelf.restoreSite(site.id); added(site) } catch { setTrouble('The site could not be saved. Try again.') }
  }
  const type = (text: string) => {
    setAddress(text)
    setTrouble('')
    // Whoever takes the address away again begins anew.
    if (!text) forgetSiteCheck()
  }
  return (
    <div className={`first-page first-site${at ? ' is-steps' : ''}${site ? ' is-found' : ''}`} data-testid="first-site" data-state={site ? 'found' : busy ? 'checking' : result?.problem ?? 'empty'}>
      <div className="first-words">
        <h1 id="sources-title" aria-live="polite" dir={site ? 'auto' : undefined} style={cssVars({ '--wide': LONGEST / (name?.size ?? 1) })}>{lines.map((line, index) => <span key={index}>{line}{index < lines.length - 1 && ' '}</span>)}</h1>
        {site ? (
          <div className="first-actions">
            <button type="button" className="button" autoFocus data-testid="site-accept" onClick={() => void accept()}>Add this site</button>
            <button type="button" className="reader-control" data-testid="site-another" onClick={another}>Another address</button>
          </div>
        ) : (
          <form className="first-field" onSubmit={(event) => void check(event)}>
            <input ref={field} type="text" inputMode="url" autoComplete="off" spellCheck={false} dir={address ? 'ltr' : undefined} aria-label="Address of a site, or of a site list" placeholder="Address of a site" value={address} disabled={busy} data-testid="site-address" onChange={(event) => type(event.target.value)} />
            {/* Two buttons, and not one that turns into the other under the press: that would begin anew at once. */}
            {busy ? <button key="stop" type="button" className="reader-control" data-testid="site-stop" onClick={stop}>Stop</button> : <button key="add" type="submit" className="button" data-testid="site-check">Add</button>}
          </form>
        )}
        <div className="first-foot">
          {trouble || broken ? <p role="alert" data-testid="list-problem">{trouble || 'The check could not be finished. Try again.'}</p>
            : site ? <p data-testid="site-facts">{factsOf(result!)}</p>
              : busy ? null
                : (
                  <>
                    {result?.problem && <p role="alert" data-testid="site-problem">{SITE_PROBLEM_WORDS[result.problem]}</p>}
                    {result?.problem && result.problem !== 'bad-address' && (
                      <a className="reader-control" href={/^https?:/i.test(address) ? address : `https://${address}`} target="_blank" rel="noreferrer">Open in browser</a>
                    )}
                    {(!result?.problem || result.problem === 'bad-address') && (
                      <>
                        {find && <p className="first-find" data-testid="first-find">Then “<bdi>{find}</bdi>” is looked for there.</p>}
                        <button type="button" className="reader-control" data-testid="open-list" onClick={lists.length ? add : openFile}>Open a site list&#8230;</button>
                        {removed.length > 0 && <button type="button" className="reader-control" data-testid="removed-sites" onClick={() => (removed.length === 1 ? void bringBack(removed[0]) : add())}>{removedSiteWords(removed.map(({ name }) => name))}</button>}
                        {lost.length > 0 && <button type="button" className="reader-control" data-testid="missing-sites" onClick={() => openMissing()}>{missingSiteWords(missing.length)}</button>}
                      </>
                    )}
                  </>
                )}
        </div>
      </div>
      <div className="first-site-slices" aria-hidden={!site}>
        {FIVE.map(({ src, grows }, index) => {
          const work = site && result!.works[index]
          return (
            <Slice key={index} src={work?.cover ?? src} grows={grows} state={at?.slices[index]}>
              {at ? <span className="drawn-under">{STEPS[index].name}</span> : work && <span className="drawn-under" dir="auto"><bdi>{work.title}</bdi><small dir="auto">{chapterOf(work)}</small></span>}
            </Slice>
          )
        })}
      </div>
    </div>
  )
}
