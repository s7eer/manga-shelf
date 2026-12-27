/** What is in a list of sites, before anything of it counts: one ticks what one wants, and sees how it goes with each. */
import { useEffect, useId, useRef, useState } from 'react'
import { presentError } from '../../../shared/errors'
import type { ListedRow, TakingState } from '../../../shared/list-look'
import { choose, closeList, takeChosen, useKeptLists, watchList, type OpenList } from '../state/site-lists'
import { dayOf } from '../settings/words'
import { actWords, doneWords, endWords, groupOf, isWell, placeWords } from './list-words'

const TITLES = { other: 'About sites you have', new: 'Sites you do not have', here: 'Already yours' } as const
/** More rows of what one has already stand behind one line. */
const FEW = 3

interface Props {
  list: OpenList
  /** These are here now, or otherwise than before. */
  onTaken(sites: readonly string[]): void
  /** Of the sites of one's own works: this one gave nothing where it was, and may have another address by now. `byList`: it answered, but nobody found out how it is read, and a list can say that. */
  onElsewhere(row: ListedRow, byList: boolean): void
}

export function ListedSites({ list, onTaken, onElsewhere }: Props) {
  const { look, chosen, phase, states, taken, error } = list
  const kept = useKeptLists(), isKept = kept.some(({ address }) => address === look.address)
  const [trouble, setTrouble] = useState('')
  const head = useRef<HTMLParagraphElement>(null)
  useEffect(watchList, [])
  // What was pressed to come here is gone.
  useEffect(() => { head.current?.focus({ preventScroll: true }) }, [look.turn])
  // Whoever has looked at a list that is kept knows what it says.
  useEffect(() => () => { if (look.address) void window.mangaShelf.sawSiteList(look.address).catch(() => undefined) }, [look.address])

  const isOver = phase === 'done', isGood = isOver && taken.length > 0 && isWell(list)
  const leave = (): void => { closeList(); onTaken(taken) }
  useEffect(() => { if (isGood) leave() }, [isGood]) // eslint-disable-line react-hooks/exhaustive-deps
  // The button that was pressed is off meanwhile, and another one stands there afterwards.
  const end = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (phase === 'taking') head.current?.focus({ preventScroll: true }); else if (isOver) end.current?.focus({ preventScroll: true }) }, [phase, isOver])

  const keep = async (on: boolean): Promise<void> => {
    setTrouble('')
    try { await window.mangaShelf.keepSiteList(look.address!, on) } catch (cause) { setTrouble(presentError(cause).message) }
  }
  const groups = (['other', 'new', 'here'] as const).map((group) => ({ group, rows: look.rows.filter((row) => groupOf(row) === group) })).filter(({ rows }) => rows.length)
  const done = Object.values(states).filter((state) => state !== 'running').length
  const count = `${look.rows.length} ${look.rows.length === 1 ? 'site' : 'sites'}`
  return (
    <form className="listed" data-testid="listed-sites" data-phase={phase} onSubmit={(event) => { event.preventDefault(); if (isOver) leave(); else void takeChosen() }}>
      <p className="listed-from" ref={head} tabIndex={-1} data-testid="listed-from">
        {look.name && <b><bdi>{look.name}</bdi></b>}{look.place && <bdi>{look.place}</bdi>}<span>{count}</span>{look.made && <bdi>{look.made}</bdi>}
      </p>
      {look.since !== undefined && <p className="dialog-note listed-note">Its address gives no site list just now. This is what it said on {dayOf(look.since)}.</p>}
      <div className="listed-rows">
        {groups.map(({ group, rows }) => (
          <Group key={group} title={TITLES[group]} rows={rows} list={list} canChoose={group !== 'here'} onElsewhere={look.place ? undefined : onElsewhere} />
        ))}
        {!look.rows.length && <p className="dialog-note">The site list has no sites Manga Shelf can use.</p>}
        {look.skipped.length > 0 && (
          <details className="listed-more" data-testid="listed-skipped">
            <summary>{look.skipped.length === 1 ? '1 item in it cannot be used' : `${look.skipped.length} items cannot be used`}</summary>
            <ul>{look.skipped.map((why) => <li key={why} dir="auto">{why}</li>)}</ul>
          </details>
        )}
      </div>
      {look.address && (
        <label className="set-row listed-keep">
          <span className="set-words"><span className="set-name">Keep this site list</span><span className="set-text">Looked at once a day.</span></span>
          <input type="checkbox" role="switch" className="switch" checked={isKept} data-testid="keep-list" onChange={(event) => void keep(event.target.checked)} />
        </label>
      )}
      <p className="listed-done" role="status" data-testid="listed-done">{isOver ? doneWords(look.rows, states) : ''}</p>
      {(error || trouble) && <p className="dialog-error" role="alert">{error || trouble}</p>}
      <div className="site-actions">
        {isOver
          ? <button key="end" type="submit" className="button" ref={end} data-testid="listed-leave">Done</button>
          : <button key="take" type="submit" className="button" disabled={phase === 'taking' || !chosen.size} data-testid="listed-take">
            {phase === 'taking' ? `Looking, ${done} of ${chosen.size}` : actWords(look.rows.filter(({ id }) => chosen.has(id)))}
          </button>}
        {phase === 'taking'
          ? <button type="button" className="reader-control" data-testid="listed-stop" onClick={() => window.mangaShelf.stopListedSites()}>Stop</button>
          : !isOver && <button type="button" className="reader-control" data-testid="listed-back" onClick={closeList}>Back</button>}
      </div>
    </form>
  )
}

function Group({ title, rows, list: { chosen, states, places, phase }, canChoose, onElsewhere }: { title: string; rows: readonly ListedRow[]; list: OpenList; canChoose: boolean; onElsewhere?: Props['onElsewhere'] }) {
  const label = useId(), isAll = rows.every(({ id }) => chosen.has(id))
  const list = <ul>{rows.map((row) => <Row key={row.id} row={row} isChosen={chosen.has(row.id)} state={states[row.id]} at={places[row.id]} phase={phase} canChoose={canChoose} onElsewhere={onElsewhere} />)}</ul>
  if (!canChoose && rows.length > FEW) return <details className="listed-more" data-testid="listed-here"><summary>{rows.length} are already yours</summary>{list}</details>
  return (
    <section role="group" aria-labelledby={label}>
      <GroupHead id={label} title={title} all={canChoose && phase === 'choosing' && rows.length > 1 ? { count: rows.length, isAll, onAll: (on) => choose(rows.map(({ id }) => id), on) } : undefined} />
      {list}
    </section>
  )
}

/** What the rows under it are, and all of them at once. */
export function GroupHead({ id, title, all }: { id: string; title: string; all?: { count: number; isAll: boolean; onAll(on: boolean): void } }) {
  return (
    <div className="listed-head">
      <h3 id={id}>{title}</h3>
      {all && <button type="button" className="link-button" data-testid="listed-all" onClick={() => all.onAll(!all.isAll)}>{all.isAll ? 'None' : `All ${all.count}`}</button>}
    </div>
  )
}

const MARKS: Partial<Record<TakingState, string>> = { running: 'is-running', taken: 'is-ok' }
/** It answered, and its pages did not say how it is read. */
const UNREADABLE: readonly TakingState[] = ['no-works', 'no-chapters', 'no-pages']

interface RowProps { row: ListedRow; isChosen: boolean; state: TakingState | undefined; at: string | undefined; phase: OpenList['phase']; canChoose: boolean; onElsewhere?: Props['onElsewhere'] }
function Row({ row, isChosen, state, at, phase, canChoose, onElsewhere }: RowProps) {
  const { id, name, fresh } = row, isStill = phase !== 'choosing', isWrong = !!state && state !== 'running' && state !== 'taken', byList = !!state && UNREADABLE.includes(state), place = placeWords(row, at)
  const words = (
    <>
      <span className="listed-words"><b><bdi>{name}</bdi>{fresh && <i className="mark is-new">New</i>}</b>{place && <small><bdi>{place}</bdi></small>}</span>
      {canChoose && (
        <span className={`listed-end${isWrong ? ' is-wrong' : ''}`}>
          {phase === 'done' && isChosen && !state ? 'Not looked at' : endWords(row, state)}
          {onElsewhere && isWrong && phase === 'done' && <button type="button" className="link-button" data-testid="listed-elsewhere" onClick={() => onElsewhere(row, byList)}>{byList ? 'Open a site list…' : 'Another address…'}</button>}
        </span>
      )}
    </>
  )
  if (!canChoose) return <li className="listed-site" data-testid="listed-site" data-site={id}><span className="listed-mark is-yours" aria-hidden="true">✓</span>{words}</li>
  return (
    <li data-testid="listed-site" data-site={id} data-state={state ?? ''}>
      <label className="listed-site">
        {isStill && isChosen
          ? <span className={`listed-mark site-step ${state ? MARKS[state] ?? 'is-failed' : 'is-waiting'}`}><span className="site-step-mark" aria-hidden="true">{state === 'taken' ? '✓' : state && state !== 'running' ? '✕' : ''}</span></span>
          : <span className="listed-mark"><input type="checkbox" checked={isChosen} disabled={isStill} onChange={(event) => choose([id], event.target.checked)} /></span>}
        {words}
      </label>
    </li>
  )
}
