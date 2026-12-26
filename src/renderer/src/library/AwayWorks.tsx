import { useEffect, useState } from 'react'
import type { Series } from '../../../shared/types'
import { MoveQuestion } from '../components/MoveQuestion'
import { plural } from '../components/common'
import { underOtherLetter, whyAway, type Away } from './away'
import { useMoveWork } from './useMoveWork'

/** So many names are read; more are only counted. */
const NAMED = 3
/** A drive is plugged in while its line stands there, and Windows may give it another letter. */
const LOOK_AGAIN_MS = 10_000

const Names = ({ works }: { works: Series[] }) => (
  <>{works.slice(0, NAMED).map((series, index) => <span key={series.id}>{index > 0 && (index === works.length - 1 ? ' and ' : ', ')}<bdi>{series.title}</bdi></span>)}{works.length > NAMED && ` and ${works.length - NAMED} more`}</>
)

/** One drive that is not connected, with all its works. */
function AwayDrive({ name, works }: { name: string; works: Series[] }) {
  const [now, setNow] = useState<Awaited<ReturnType<typeof underOtherLetter>>>(null)
  const there = now?.works ?? works
  const move = useMoveWork(there[0])
  const ids = works.map(({ id }) => id).join()
  useEffect(() => {
    let open = true
    let timer = 0
    const look = async (): Promise<void> => {
      const found = await underOtherLetter(works)
      if (!open) return
      setNow(found)
      if (!found) timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS)
    }
    void look()
    return () => { open = false; window.clearTimeout(timer) }
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="missing-folder" role="status" data-testid="away-drive">
      <p className="missing-folder-text">
        <strong>{name} is not connected.</strong>{' '}
        {there.length === 1 ? <Names works={there} /> : plural(there.length, 'work')} {there.length === 1 ? 'is' : 'are'} on {now ? `${now.name} now` : 'it'}.
      </p>
      {move.asked ? <MoveQuestion series={there[0]} move={move} /> : now && (
        <div className="missing-folder-actions">
          <button type="button" className="reader-control small" data-testid="away-read-there" disabled={move.busy} onClick={() => void move.readFrom(now.place)}>{move.busy ? 'Scanning…' : `Read ${there.length === 1 ? 'it' : 'them'} from there`}</button>
          {move.error && <span className="dialog-error">{move.error}</span>}
        </div>
      )}
    </div>
  )
}

/** Works whose folder is gone though its drive is there. One is shown its folder; those that lay beside it come along. */
function GoneFolders({ works }: { works: Series[] }) {
  const move = useMoveWork(works[0])
  return (
    <div className="missing-folder" role="status" data-testid="gone-folders">
      <p className="missing-folder-text">
        <strong>{works.length === 1 ? 'A folder was not found:' : `${works.length} folders were not found:`}</strong> <Names works={works} />.
        {works.length > 1 && <> Show where <bdi>{works[0].title}</bdi> is, and the others are looked for beside it.</>}
      </p>
      {move.asked ? <MoveQuestion series={works[0]} move={move} /> : (
        <div className="missing-folder-actions">
          <button type="button" className="reader-control small" data-testid="gone-choose" aria-label={`Choose the folder for ${works[0].title}`} disabled={move.busy} onClick={() => void move.choose()}>{move.busy ? 'Scanning…' : 'Choose folder…'}</button>
          {move.error && <span className="dialog-error">{move.error}</span>}
        </div>
      )}
    </div>
  )
}

/** The answer from last time, so that coming back to Home moves nothing. */
let last: { ids: string; away: Away } | null = null

/** What of the library cannot be read now: one line for each reason, over the books, instead of a box under every one of them. */
export function AwayWorks({ works }: { works: Series[] }) {
  const ids = works.map(({ id }) => id).join()
  const [away, setAway] = useState(last?.ids === ids ? last.away : null)
  useEffect(() => {
    let open = true
    void whyAway(works).then((next) => { last = { ids, away: next }; if (open) setAway(next) })
    return () => { open = false }
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!away) return null
  return (
    <div className="away-works" data-testid="away-works">
      {away.drives.map((drive) => <AwayDrive key={drive.name} {...drive} />)}
      {away.gone.length > 0 && <GoneFolders key={away.gone[0].id} works={away.gone} />}
    </div>
  )
}
