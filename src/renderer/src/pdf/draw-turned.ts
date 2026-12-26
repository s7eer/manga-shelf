import { isAcross, turnBoxBack, type Turn } from '../../../shared/turned-pages'

type Picture = HTMLCanvasElement | HTMLImageElement | ImageBitmap
interface Size { width: number; height: number }
type Place = readonly [left: number, top: number, width: number, height: number]

/** One quarter after the other to the right, without the rounding that a sine would bring. */
const ROUND = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]] as const

export const pictureSize = (picture: Picture): Size =>
  (picture instanceof HTMLImageElement ? { width: picture.naturalWidth, height: picture.naturalHeight } : { width: picture.width, height: picture.height })

/**
 * Draws a picture as its file has it, turned. `from` is a part of the picture as it is seen, in its own pixels, and `to` the place on the canvas.
 * This is the only place where a picture is turned on a canvas; the ones the window shows by themselves are turned by the page (styles/turned.css).
 */
export function drawTurned(context: CanvasRenderingContext2D, picture: Picture, turn: Turn, from: Place, to: Place): void {
  const [x, y, across, down] = to
  if (!turn) { context.drawImage(picture, ...from, x, y, across, down); return }
  const { width, height } = pictureSize(picture)
  const seen = isAcross(turn) ? { width: height, height: width } : { width, height }
  const [l, t, r, b] = turnBoxBack([from[0] / seen.width, from[1] / seen.height, (from[0] + from[2]) / seen.width, (from[1] + from[3]) / seen.height], turn)
  const [w, h] = isAcross(turn) ? [down, across] : [across, down], [a, e, c, d] = ROUND[turn]
  context.save()
  context.transform(a, e, c, d, x + across / 2, y + down / 2)
  context.drawImage(picture, l * width, t * height, (r - l) * width, (b - t) * height, -w / 2, -h / 2, w, h)
  context.restore()
}

/** The whole picture into this place. */
export function drawWhole(context: CanvasRenderingContext2D, picture: Picture, turn: Turn, to: Place): void {
  const { width, height } = pictureSize(picture)
  drawTurned(context, picture, turn, isAcross(turn) ? [0, 0, height, width] : [0, 0, width, height], to)
}
