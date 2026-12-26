/** How large a page is drawn, in dots of the screen: exactly as its box, or at a width and as high as that makes it. */
export interface Dots {
  width: number
  height?: number
}

/** A page too long for one bitmap is drawn in pieces of about the same height, counted from the top. */
export interface PagePiece {
  index: number
  of: number
}

/** The first row of a piece of a page `height` rows high, and the first row of the piece below it. */
export const rowsOf = (height: number, { index, of }: PagePiece): [from: number, to: number] =>
  [Math.round(height * index / of), Math.round(height * (index + 1) / of)]

/**
 * A picture more than twice as large as its box is drawn at twice the size of the box, and that is halved. pdf.js halves it
 * first and shrinks it by the rest then, and so does the browser: where the rest is little, that blurs the lines and puts
 * clouds into screentones. One that is up to twice as large is best drawn straight away, without smoothing beforehand.
 */
export const isHalved = (timesLarger: number): boolean => timesLarger > 2
