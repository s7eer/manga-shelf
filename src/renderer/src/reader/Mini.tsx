/** Small pictures as they stand on the screen: a page, or what lies in a stretch of a strip. */
import { cssVars } from '../components/common'
import { useMini, type Minis } from './minis'
import { piecesIn, type Piece, type Stretch } from './page-grid'
import type { StripChapter } from './strip-math'

/** One page. Until its picture is there, a dark sheet in its shape. */
export function MiniPage({ minis, page, shape }: { minis: Minis | null; page: number; shape: number }) {
  const mini = useMini(minis, page)
  return (
    <span className="mini" data-mini={mini ? page : undefined} style={cssVars({ '--ratio': mini ? mini.width / mini.height : shape })}>
      {mini && <img src={mini.url} alt="" draggable={false} decoding="sync" />}
    </span>
  )
}

function StripPiece({ minis, piece: { page, top, height, width } }: { minis: Minis | null; piece: Piece }) {
  const mini = useMini(minis, page)
  return mini ? <img src={mini.url} data-mini={page} alt="" draggable={false} decoding="sync" style={{ top: `${top * 100}%`, height: `${height * 100}%`, width: `${width * 100}%` }} /> : null
}

/** A stretch of a strip, across the pieces it is cut into. */
export function MiniStretch({ minis, chapter, stretch: { top, bottom } }: { minis: Minis | null; chapter: StripChapter; stretch: Stretch }) {
  const width = Math.max(...chapter.pages.map((page) => page.width))
  return (
    <span className="mini is-stretch" style={cssVars({ '--ratio': width / (bottom - top) })}>
      {piecesIn(chapter.pages, top, bottom).map((piece) => <StripPiece key={piece.page} minis={minis} piece={piece} />)}
    </span>
  )
}
