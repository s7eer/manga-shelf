/** "More like this": good works that the readers of this one also liked, as one row of strips. A press looks for one on every site. */
import { useMemo } from 'react'
import { isGoodAlike, type AniListAlike } from '../../../shared/anilist'
import { nameKey } from '../../../shared/title-key'
import type { Series } from '../../../shared/types'
import { namesOf } from '../library/work-facts'
import { workRoute } from '../library/work-route'
import { useNav } from '../state/nav'
import { webImageSrc } from '../state/sources'
import { LeanStrip } from '../strips/LeanStrip'
import type { Room, Slot } from '../strips/strip-rows'

/** Fewer than this are no row. */
const LEAST = 3
const WIDE = 150

export function LikeThis({ alike, library, room }: { alike: readonly AniListAlike[]; library: readonly Series[]; room: Room }) {
  const { navigate } = useNav()
  const good = useMemo(() => alike.filter(isGoodAlike), [alike])
  /** Works that are here already open here. */
  const mine = useMemo(() => {
    if (good.length < LEAST) return new Map<string, Series>()
    const wanted = new Map(good.map(({ id, title }) => [nameKey(title), String(id)]))
    return new Map(library.flatMap((series) => { const key = namesOf(series).map(nameKey).find((name) => wanted.has(name)); return key ? [[wanted.get(key)!, series] as const] : [] }))
  }, [good, library])
  const slots = useMemo(() => good.slice(0, Math.max(LEAST, Math.round(room.wide / WIDE))).map(({ id, title, coverUrl }): Slot => ({
    kind: 'work', key: `alike ${id}`, work: { key: `alike ${id}`, name: title, cover: coverUrl && webImageSrc(coverUrl, 480), lines: mine.has(String(id)) ? [{ text: 'In your library' }] : [] }
  })), [good, mine, room.wide])
  if (good.length < LEAST) return null
  return (
    <section className="site-work-alike" aria-labelledby="site-work-alike-title" data-testid="more-like-this">
      <h2 id="site-work-alike-title">More like this</h2>
      <LeanStrip slots={slots} room={room} label="More like this" onOpen={({ key, name }) => {
        const known = mine.get(key.slice(6))
        navigate(known ? workRoute(known) : { name: 'sources', find: name }, { focusKey: key })
      }} />
    </section>
  )
}
