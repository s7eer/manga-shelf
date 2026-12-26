/** The sheet of sites: every site as a leaning slice of its newest cover, by language. What is in colour is what the works come from. */
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { FeedSite } from '../../../shared/feed'
import type { SourceId, SourceInfo } from '../../../shared/sources'
import type { SiteInfo } from '../../../shared/sites'
import { cssVars } from '../components/common'
import type { MenuPlace } from '../components/PopMenu'
import { shortName } from './names'
import type { SiteArt } from './site-art'
import { chooseSites, EVERYTHING, sitesFor, type Choice } from './site-choice'
import { planSheet, type SheetPlan } from './sheet-plan'

const LANGUAGE: Record<SourceInfo['language'], string> = { ar: 'Arabic', en: 'English', multi: 'Both' }

export interface SheetCalls {
  onChoose(choice: Choice): void
  /** Ask a silent site again. */
  onAgain(site: SourceId): void
  onAdd(): void
  /** The options of a site somebody added. */
  onOptions(site: SiteInfo, at: MenuPlace): void
}
interface Props extends SheetCalls {
  id: string
  sites: readonly SourceInfo[]
  choice: Choice
  states: ReadonlyMap<SourceId, FeedSite>
  art: Record<string, SiteArt>
  /** The plate that opens it. */
  plate: RefObject<HTMLElement | null>
}

/** What stands on the slice of a site that did not answer: why, and what a press does. One that has closed says so whether it was asked or not. */
function troubleOf({ closed }: SourceInfo, state: FeedSite | undefined): [why: string, press?: string] | null {
  if (closed) return ['Closed']
  if (state?.state !== 'silent') return null
  return state.trouble?.movedTo ? ['Moved', 'See where'] : state.trouble?.shut ? ['Refused', 'See why'] : ['No answer', 'Try again']
}

/** A cover cut for a slice. A site without a picture keeps an empty one. */
export const SlicePicture = ({ art }: { art: SiteArt | undefined }) => art?.pictures[0] ? <img src={art.pictures[0]} alt="" draggable={false} style={{ objectPosition: `${art.look?.[0] ?? 50}% ${art.look?.[1] ?? 28}%` }} /> : null

/** Left and right go from slice to slice, up and down to the one that stands nearest in the next line. */
function moveAmongSlices(event: KeyboardEvent<HTMLElement>): void {
  const now = (event.target as Element).closest<HTMLElement>('.slice')
  if (!now || !/^Arrow/.test(event.key)) return
  const list = (selector: string, root: Element): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)], left = (one: Element): number => one.getBoundingClientRect().left
  const all = list('.slice', event.currentTarget), rows = list('.slices', event.currentTarget), row = rows[rows.indexOf(now.parentElement!) + (event.key === 'ArrowDown' ? 1 : -1)]
  const next = event.key === 'ArrowRight' ? all[all.indexOf(now) + 1] : event.key === 'ArrowLeft' ? all[all.indexOf(now) - 1]
    : row && list('.slice', row).sort((a, b) => Math.abs(left(a) - left(now)) - Math.abs(left(b) - left(now)))[0]
  event.preventDefault()
  next?.querySelector<HTMLElement>('.slice-on')?.focus()
}

export function SitesSheet({ id, sites, choice, states, art, plate, onChoose, onAgain, onAdd, onOptions }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<{ wide: number; high: number } | null>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const page = box.current?.closest('.sites')?.getBoundingClientRect(), from = plate.current?.getBoundingClientRect()
      if (page && from) setRoom({ wide: from.right - page.left - 8, high: window.innerHeight - from.bottom - 24 })
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [plate])
  const plan = useMemo<SheetPlan<SourceInfo> | null>(() => room && planSheet(sites, room), [sites, room])
  const from = sitesFor(sites, choice), on = new Set(from.map((site) => site.id)), whole = from.length === sites.length, isAll = !choice.sites && whole
  const press = (site: SourceInfo) => {
    const { state, trouble } = states.get(site.id) ?? {}, isElse = !!site.closed || !!trouble?.movedTo || !!trouble?.shut
    if (state === 'silent' && !isElse) return onAgain(site.id)
    // What is wrong with a site is said where it is shown alone.
    onChoose(chooseSites(sites, choice, [site.id], state === 'silent' || !!site.closed))
  }
  return (
    <div ref={box} id={id} className={`site-sheet${whole ? ' is-all' : ''}${plan?.low ? ' is-low' : ''}`} role="dialog" aria-label="Sites" data-testid="site-sheet" onKeyDown={moveAmongSlices}
      style={cssVars(plan ? { '--columns': plan.columns, '--tall': `${plan.tall}px`, '--most': `${room!.high}px` } : { visibility: 'hidden' })}>
      <button type="button" className="reader-control small sheet-all" data-testid="sites-all" aria-pressed={isAll} onClick={() => onChoose({ ...EVERYTHING, order: choice.order })}>All {sites.length}</button>
      <div className="sheet-rows">
        {plan?.rows.map((row, at) => (
          <div key={at} className="slices">
            {row.map(({ site, starts }) => {
              const state = states.get(site.id), silent = troubleOf(site, state), name = shortName(site.name), isOn = on.has(site.id), alone = isOn && from.length === 1
              // One that answers no more may have to go, or to get another address: that has to be found without choosing it first.
              const hasOptions = site.added && (alone || (whole && !!silent))
              const own = starts ? sites.filter(({ language }) => language === starts).map((one) => one.id) : []
              const options = (place: MenuPlace) => onOptions(site, place)
              return (
                <div key={site.id} className={`slice${isOn ? ' is-on' : ''}${silent ? ' is-silent' : ''}${alone ? ' is-alone' : ''}`} onContextMenu={site.added ? (event) => { event.preventDefault(); options({ x: event.clientX, y: event.clientY }) } : undefined}>
                  {starts && <button type="button" className="lean-over slice-language" aria-pressed={own.every((one) => on.has(one))} onClick={() => onChoose(chooseSites(sites, choice, own))}>{LANGUAGE[starts]}</button>}
                  <button type="button" className="slice-on" data-testid="site-slice" title={silent && state?.trouble ? `${site.name}: ${state.trouble.message}` : site.name} aria-pressed={isOn} aria-label={silent ? `${name}: ${silent.join('. ')}` : name} onClick={() => press(site)}>
                    <span className="slice-art"><SlicePicture art={art[site.id]} />{silent && <small><span>{silent[0]}</span>{silent[1] && <b>{silent[1]}</b>}</small>}</span>
                    <strong><bdi>{name}</bdi></strong>
                  </button>
                  {hasOptions
                    ? <button type="button" className={`slice-only${alone ? ' is-more' : ''}`} data-testid="site-menu" aria-haspopup="menu" aria-label={`Options of ${name}`} onClick={(event) => options({ below: event.currentTarget.getBoundingClientRect() })}>&#8226;&#8226;&#8226;</button>
                    : !whole && !alone && <button type="button" className="slice-only" data-testid="site-only" aria-label={`Only ${name}`} onClick={() => onChoose(chooseSites(sites, choice, [site.id], true))}>Only</button>}
                </div>
              )
            })}
            {at === plan.rows.length - 1 && (
              <div className="slice is-add"><button type="button" className="slice-on" data-testid="add-site" aria-label="Add a site" onClick={onAdd}><span className="slice-art" aria-hidden="true">+</span><strong>Add</strong></button></div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
