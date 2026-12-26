/** Home, the front page of the day: the book being read, the others and what came out, and the whole library below. */
import { FollowingStrip } from '../components/FollowingStrip'
import { Lead } from '../home/Lead'
import { cssVars } from '../components/common'
import { currentResume } from '../home/resume'
import { useHomeSize } from '../home/useHomeSize'
import { useNow } from '../home/useNow'
import { Wall } from '../home/Wall'
import { Welcome } from '../home/Welcome'
import { LibraryShelf } from '../library/LibraryShelf'
import { useLibrary } from '../state/library'
import { isShelved } from '../../../shared/web-series'

export function LibraryView({ onAdd }: { onAdd: () => void }) {
  const { library } = useLibrary()
  const resume = currentResume(library)
  const now = useNow()
  const [home, size] = useHomeSize(), isNew = !resume && !library.series.some(isShelved)
  return (
    <div className="home" ref={home} style={cssVars({ '--lead-h': `${size.lead.toFixed(1)}px` })}>
      {resume ? <><Lead resume={resume} now={now} size={size} /><Wall lead={resume.series} now={now} /></> : <Welcome onAdd={onAdd} isAlone={isNew} />}
      {!isNew && <LibraryShelf onAdd={onAdd} now={now} width={size.page} />}
      <FollowingStrip />
    </div>
  )
}
