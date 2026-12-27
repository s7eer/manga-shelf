/**
 * The rows of the list of chapters: a number, a name, and what is known of it at the end. That a site lacks some is one row,
 * and says who has them. The name of a chapter that lies ahead is covered until it is pointed at.
 */
import { memo, useRef, type KeyboardEvent, type RefObject } from 'react'
import type { SourceChapter, SourceDownloadJobState } from '../../../shared/sources'
import { AnimeLine } from '../anime/AnimeFlag'
import { cssVars } from '../components/common'
import type { MenuPlace } from '../components/PopMenu'
import { PlaceLeft } from '../reader/WayBackButton'
import { RedLine } from '../strips/RedLine'
import { useNear } from '../strips/useNear'
import { TranslatedMark } from '../translation-files/menu'
import { dayOfChapter, type ChapterRow, type GapRow, type ListRow } from './chapter-rows'

export type KeptState = SourceDownloadJobState['status'] | 'ready' | null

/** What the rows know beside the line of chapters itself. */
export interface RowFacts {
  now: number
  stateOf(chapter: SourceChapter): KeptState
  jobOf(chapter: SourceChapter): SourceDownloadJobState | undefined
  /** Its site does not answer: only what is here can be opened. */
  isSilent: boolean
  /** Reading goes on inside the next one. */
  isBegun: boolean
  /** "You are at 289" */
  placeWords: string
  /** The other place where somebody has read, "page 4": its chapter opens there. */
  left: { url: string; inside: string } | null
  /** The chapter that was asked for, by its place in the line. */
  asked: number | null
  /** Who has the chapters that are missing here. */
  elsewhere(row: GapRow): { key: string; name: string; go(): void }[]
  onOpen(chapter: SourceChapter): void
  onDownload(chapter: SourceChapter): void
  /** A right click: what else can be done with it. */
  onMore(chapter: SourceChapter, at: MenuPlace): void
}

export const focusKeyOf = (chapter: Pick<SourceChapter, 'url'>): string => `chapter ${chapter.url}`

/** So many rows are drawn together, once they come near the screen. A row has the height the stylesheet gives it. */
const BLOCK = 50
const ROW = 45, LINE = 30
/** A name as long as this may be cut off: then it can be read in full by pointing at it. */
const LONG_NAME = 36
const heightOf = (rows: readonly ListRow[]): number => rows.reduce((sum, { kind }) => sum + (kind === 'place' || kind === 'anime' ? LINE : ROW), 0)

/** Up and down go from row to row, as in any list. */
function onListKeys(event: KeyboardEvent<HTMLElement>): void {
  const at = document.activeElement?.closest<HTMLElement>('.source-chapter-open')
  if (!at || !['ArrowDown', 'ArrowUp'].includes(event.key) || event.ctrlKey || event.altKey) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.source-chapter-open')], next = rows[rows.indexOf(at) + (event.key === 'ArrowDown' ? 1 : -1)]
  if (!next) return
  event.preventDefault()
  next.focus()
}

export function ChapterRows({ rows, facts, drawn }: { rows: readonly ListRow[]; facts: RowFacts; drawn?: string | null }) {
  const blocks: ListRow[][] = []
  for (let at = 0; at < rows.length; at += BLOCK) blocks.push(rows.slice(at, at + BLOCK))
  return <div className="source-chapter-lists" onKeyDown={onListKeys}>{blocks.map((block, i) => <Block key={i} rows={block} facts={facts} once={blocks.length < 3 || block.some((row) => row.kind === 'chapter' && row.chapter.url === drawn)} />)}</div>
}

function Block({ rows, facts, once }: { rows: readonly ListRow[]; facts: RowFacts; once: boolean }) {
  const ref = useRef<HTMLOListElement>(null), near = useNear(ref as RefObject<Element | null>, true)
  if (!near && !once) return <ol ref={ref} className="source-chapter-list" style={{ height: heightOf(rows) }} />
  return (
    <ol ref={ref} className="source-chapter-list">
      {rows.map((row) => {
        if (row.kind === 'place') return <RedLine key="place" across="li" words={facts.placeWords} />
        if (row.kind === 'volume') return <li key={`v ${row.index}`} className="source-chapter-volume"><bdi>{row.name}</bdi><small>{row.first === row.last ? row.first : `${row.first} to ${row.last}`}</small></li>
        if (row.kind === 'gap') return <Gap key={`g ${row.index}`} row={row} facts={facts} />
        if (row.kind === 'anime') return <AnimeLine key={`a ${row.mark.at}`} mark={row.mark} />
        const { chapter } = row, job = facts.jobOf(chapter)
        return (
          <Row
            key={chapter.url} row={row} state={facts.stateOf(chapter)} pagesDone={job?.pagesDone ?? 0} pagesTotal={job?.pagesTotal ?? null} error={job?.error ?? null}
            day={dayOfChapter(chapter, facts.now)} isSilent={facts.isSilent} isBegun={row.isNext && facts.isBegun} isAsked={facts.asked === row.index}
            left={facts.left?.url === chapter.url && !row.isNext ? facts.left.inside : null} onOpen={facts.onOpen} onDownload={facts.onDownload} onMore={facts.onMore}
          />
        )
      })}
    </ol>
  )
}

function Gap({ row, facts }: { row: GapRow; facts: RowFacts }) {
  const sites = facts.elsewhere(row), asked = facts.asked !== null && facts.asked >= row.index && facts.asked < row.to
  return (
    <li className={`source-chapter-gap${asked ? ' is-asked' : ''}`} data-testid="chapter-gap">
      <b>{row.first === row.last ? row.first : `${row.first} to ${row.last}`}</b>
      <span className="source-chapter-sites">{sites.length ? sites.map(({ key, name, go }) => <button key={key} type="button" className="link-button" onClick={go}><bdi>{name}</bdi></button>) : 'Not here'}</span>
    </li>
  )
}

interface RowProps extends Pick<RowFacts, 'isSilent' | 'onOpen' | 'onDownload' | 'onMore'> {
  row: ChapterRow
  state: KeptState
  pagesDone: number
  pagesTotal: number | null
  error: string | null
  day: string
  isBegun: boolean
  isAsked: boolean
  left: string | null
}

/** One chapter. There can be hundreds: only the ones that changed are drawn anew. */
const Row = memo(function Row({ row, state, pagesDone, pagesTotal, error, day, isSilent, isBegun, isAsked, left, onOpen, onDownload, onMore }: RowProps) {
  const { chapter, number, name, isRead, isNext, isCovered } = row, label = number ? `Chapter ${number}` : name ?? 'Chapter'
  const locked = chapter.locked === true && (state === null || state === 'error'), waits = isSilent && state !== 'done' && state !== 'ready'
  const words = left ? <PlaceLeft inside={left} /> : waits ? 'Waiting' : isRead ? <b className="chapter-check" aria-label="read">&#10003;</b> : state ? null : isNext ? (isBegun ? 'Resume' : 'Next') : locked ? null : day
  return (
    <li
      className={`source-chapter${isRead ? ' is-read' : ''}${isNext ? ' is-current' : ''}${isCovered ? ' is-covered' : ''}${waits ? ' is-waiting' : ''}${isAsked ? ' is-asked' : ''}${state ? ' is-kept' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault()
        // The menu key on the keyboard sends no place of its own.
        onMore(chapter, event.button === 2 ? { x: event.clientX, y: event.clientY } : { below: event.currentTarget.getBoundingClientRect() })
      }}
    >
      <button type="button" className={`source-chapter-open${number ? '' : ' is-named'}`} data-focus-key={focusKeyOf(chapter)} onClick={() => onOpen(chapter)}>
        {number && <><b aria-hidden="true">{number}</b><span className="sr-only">Chapter {number}</span></>}
        <span className="source-chapter-hold" aria-hidden={isCovered || undefined}>{name && <span className="source-chapter-name" dir="auto" title={!isCovered && name.length >= LONG_NAME ? name : undefined}>{name}</span>}</span>
      </button>
      <span className="source-chapter-end">
        <TranslatedMark id={chapter.url} />
        {locked ? <span className="source-chapter-dl is-locked" data-testid="chapter-locked">Locked</span>
          : <Keep label={label} state={state} pagesDone={pagesDone} pagesTotal={pagesTotal} error={error} onClick={() => onDownload(chapter)} />}
        {words && <small className="source-chapter-date" dir="auto">{words}</small>}
      </span>
    </li>
  )
})

/** The button that saves a chapter: under the mouse, and as long as it has something to say. */
function Keep({ label, state, pagesDone, pagesTotal, error, onClick }: { label: string; state: KeptState; pagesDone: number; pagesTotal: number | null; error: string | null; onClick(): void }) {
  const busy = state === 'queued' || state === 'running'
  const [text, title] = state === 'queued' ? ['Queued', 'Waiting in the download queue']
    : state === 'running' ? [pagesTotal ? `${pagesDone}/${pagesTotal}` : 'Starting', pagesTotal ? `Downloading, ${pagesDone} of ${pagesTotal} pages` : 'Downloading']
    : state === 'done' ? ['Saved', 'Saved on this computer. Press to download it again']
    : state === 'error' ? ['Try again', `The download failed${error ? `: ${error.replace(/\.$/, '')}` : ''}. Press to try again`]
    : state === 'ready' ? ['Ready', 'Opens without a connection. Press to save it for good']
    : ['↓', 'Download this chapter']
  return (
    <button
      type="button" className={`source-chapter-dl is-${state ?? 'idle'}`} data-testid="source-download" disabled={busy} title={title} aria-label={`${title}: ${label}`} onClick={onClick}
      style={state === 'running' ? cssVars({ '--dl-progress': `${pagesTotal ? Math.round(pagesDone / pagesTotal * 100) : 0}%` }) : undefined}
    >{text}</button>
  )
}

/** A list that has not come yet. */
export const BoneRows = ({ count }: { count: number }) => (
  <ol className="source-chapter-list" aria-hidden="true">{Array.from({ length: count }, (_, i) => <li key={i} className="source-chapter is-bone"><span className="bone" /><span className="bone" /></li>)}</ol>
)
