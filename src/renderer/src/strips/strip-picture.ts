/**
 * Where a picture lies in a leaning strip. It fills the strip and goes on behind the number under it, and what may be a
 * face stands where the strip shows it. In px from the left foot of the strip and from its head. Pure, no React.
 */
import { clamp } from '../home/day-page'
import { aimsOf, facesOf, LEAN, partOf, type Seen } from '../home/framing'

export interface Box { left: number; top: number; wide: number; high: number }
/** `below`: how far the picture goes on under the strip. */
export interface StripShape { wide: number; high: number; below: number }

/** How far a strip of this height reaches to the right at its head. */
export const slipOf = (high: number): number => high * LEAN
/** Eyes stand a little above the middle. */
const EYES = 0.4

/** How much of what may be a face the strip shows, by how much is believed of each. `at`: where its foot begins. */
function shownOf(faces: Seen['faces'] & {}, { left, top, wide: full, high: tall }: Box, { wide, high }: StripShape, at = 0): number {
  let all = 0
  for (const { x, y, half, sure } of faces) {
    const from = at + slipOf(high) * (1 - (top + y / 100 * tall) / high), reach = half / 100 * full
    const part = partOf(left, full, x / 100, reach, from, from + wide) * partOf(top, tall, y / 100, reach, 0, high)
    // Half a face is less than half as good.
    all += sure * (part > 0.99 ? 1 : 0.8 * part * part)
  }
  return all
}

/** The picture as large as the strip needs it, and set so that as much as possible of its faces can be seen. */
export function pictureInStrip(seen: Seen, shape: StripShape): Box {
  const { wide, high, below } = shape, slip = slipOf(high), all = high + below
  const full = Math.max((wide + slip) / (seen.part ?? 1), all * seen.ratio), tall = full / seen.ratio, faces = facesOf(seen)
  let found: { box: Box; worth: number } | null = null
  for (const { x, y } of aimsOf(faces)) {
    const top = clamp(all - tall, high * EYES - y / 100 * tall, 0)
    // The middle of the strip at the height the face came to stand at.
    const middle = wide / 2 + slip * (1 - clamp(0, (top + y / 100 * tall) / high, 1))
    const box = { left: clamp(wide + slip - full, middle - x / 100 * full, 0), top, wide: full, high: tall }
    const worth = shownOf(faces, box, shape)
    if (!found || worth > found.worth + 0.001) found = { box, worth }
  }
  return found!.box
}

/**
 * The picture of a ruler. It lies where there are chapters: `runs` are their stretches at the foot of the ruler, px from its beginning.
 * Its faces come to stand in them, first of all in the longest one, and are not cut off at the head.
 */
export function pictureInRuler(seen: Seen, runs: readonly (readonly [from: number, to: number])[], high: number): Box {
  const slip = slipOf(high), faces = facesOf(seen), start = runs[0][0], end = runs.at(-1)![1] + slip
  const [from, to] = [...runs].sort((a, b) => b[1] - b[0] - a[1] + a[0])[0]
  // A little higher than the bar, so that there is a choice of what to show.
  const full = Math.max(end - start, high * 1.12 * seen.ratio), tall = full / seen.ratio
  let found: { box: Box; worth: number } | null = null
  for (const { x, y } of aimsOf(faces)) {
    const box = { left: clamp(end - full, (from + to) / 2 + slip * 0.55 - x / 100 * full, start), top: clamp(high - tall, high * 0.45 - y / 100 * tall, 0), wide: full, high: tall }
    const worth = Math.max(...runs.map(([a, b]) => shownOf(faces, box, { wide: b - a, high, below: 0 }, a) * (a === from ? 1 : 0.6)))
    if (!found || worth > found.worth + 0.001) found = { box, worth }
  }
  return found!.box
}

/** How far a strip can open to each side when it is pointed at: only over what the picture still has there. */
const OPENS = 96
export const opensOf = ({ left, wide: full }: Box, { wide, high }: StripShape): { left: number; right: number } =>
  ({ left: clamp(0, -left, OPENS), right: clamp(0, full - slipOf(high) - wide + left, OPENS) })

/** The picture behind a number that stands alone: as wide as the number, its likeliest face in the middle of it. */
export function pictureBehind(seen: Seen, wide: number, high: number): Box {
  const full = Math.max(wide, high * seen.ratio), tall = full / seen.ratio, { x, y } = facesOf(seen)[0]
  return { left: clamp(wide - full, wide / 2 - x / 100 * full, 0), top: clamp(high - tall, high / 2 - y / 100 * tall, 0), wide: full, high: tall }
}
