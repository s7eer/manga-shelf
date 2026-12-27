import type { Box, TranslateTile } from '../../../shared/translate'
import { turnBox, type Turn } from '../../../shared/turned-pages'
import { openPage, type PageReader } from './page-image'
import { pieceRound } from './pages'

/** The piece of a page round one bubble, for a translator that is to look at it once more. */

/** The longest side of the picture that is sent, and the shortest that small lettering can be read in. */
const LONGEST = 1100
const LEAST = 700
/** The page is opened at its own size, up to this: finer than for a whole page. */
const FINEST = 3200
const FINEST_STRIP = 1600

/** `box` is the place in the file. The piece, and `place`, are of the page as it is seen, which was turned by `turn` then. */
export async function cutPiece(reader: PageReader, number: number, box: Box): Promise<{ place: Box; turn: Turn; tile: TranslateTile }> {
  const page = await openPage(reader, number, FINEST, FINEST_STRIP), { turn } = page
  try {
    const wanted = pieceRound(turnBox(box, turn), page.width, page.height)
    const [l, t, r, b] = [Math.floor(wanted[0] * page.width), Math.floor(wanted[1] * page.height), Math.ceil(wanted[2] * page.width), Math.ceil(wanted[3] * page.height)]
    const band = page.part(t, b - t), longest = Math.max(r - l, b - t), scale = Math.min(LONGEST / longest, Math.max(1, LEAST / longest))
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round((r - l) * scale))
    out.height = Math.max(1, Math.round((b - t) * scale))
    const ctx = out.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(band, l, 0, r - l, b - t, 0, 0, out.width, out.height)
    band.width = 0
    const { width, height } = out, blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/jpeg', 0.92))
    out.width = 0
    if (!blob) throw new Error('The page could not be prepared for translation.')
    return { place: [l / page.width, t / page.height, r / page.width, b / page.height], turn, tile: { width, height, jpeg: new Uint8Array(await blob.arrayBuffer()) } }
  } finally {
    page.close()
  }
}
