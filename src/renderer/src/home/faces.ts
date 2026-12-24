/**
 * Where the faces are in a drawn picture. No model: a window of every size goes over a small copy of it, a few plain
 * measures say how much what it holds looks like a face, and all windows vote. What comes out is not one answer but a few
 * places, each with how much is believed of it, so that whoever sets something on the picture can weigh them.
 *
 * The weights of the measures were fitted to 323 pictures of AniList (194 wide ones, 129 covers) in which the faces had been
 * marked by eye. How well it does on others stands in docs/design-system.md, "Home". Pure, no React.
 */
export interface Face {
  /** Its middle, in hundredths of the picture from the left and the top. */
  x: number
  y: number
  /** Half of what belongs to it, hair and a little air, in hundredths of the picture's width. */
  half: number
  /** How much is believed of it, 0 to 1; all of them together are 1 at most. */
  sure: number
}

/** The dots a picture is looked at in, whatever its shape: enough for eyes, few enough for a slow PC. */
const DOTS = 32_000
export function smallSize(ratio: number): { width: number; height: number } {
  const width = Math.max(8, Math.round(Math.sqrt(DOTS * ratio)))
  return { width, height: Math.max(8, Math.round(width / ratio)) }
}

/* ---------- what is known of every dot ---------- */

/** Sums from the corner over every map, side by side, so that any window is four look-ups. */
const LIGHT = 0, SQUARE = 1, LINES = 2, SKIN = 3, RARE = 4, GATHERED = 5, ACROSS = 6, DOWN = 7, BOTH = 8, MAPS = 9
const between = (value: number, low: number, high: number): number => (value < low ? low : value > high ? high : value)
/** 1 inside, 0 outside, and a soft edge as wide as `edge`: a shade or a tint does not decide it. */
const within = (value: number, low: number, high: number, edge: number): number => between(Math.min((value - low) / edge, (high - value) / edge) + 1, 0, 1)
/** Skin as it is drawn: light, warm, never strong in colour. */
const skinOf = (r: number, g: number, b: number): number => within(Math.max(r, g, b), 150, 256, 50) * within(r - g, 10, 78, 9) * within(g - b, 0, 62, 12)

/** Steps of each colour: 12 x 12 x 12 kinds of colour. */
const STEPS = 12
const kindOf = (r: number, g: number, b: number): number => ((r * STEPS >> 8) * STEPS + (g * STEPS >> 8)) * STEPS + (b * STEPS >> 8)
/** How seldom each dot's colour is, and how close together it lies. The ground of a picture is common, or spread all over it; who stands in front of it is neither. */
function colours(data: Uint8ClampedArray, width: number, dots: number): { rare: Float32Array; gathered: Float32Array } {
  const fine = new Float32Array(4096), many = new Float32Array(STEPS ** 3), at = new Float32Array(STEPS ** 3), square = new Float32Array(STEPS ** 3)
  for (let i = 0, p = 0; i < dots; i++, p += 4) {
    const kind = kindOf(data[p], data[p + 1], data[p + 2]), x = (i % width) / width
    fine[(data[p] >> 4) << 8 | (data[p + 1] >> 4) << 4 | data[p + 2] >> 4]++
    many[kind]++; at[kind] += x; square[kind] += x * x
  }
  // Colours next to each other are one: a sky in many blues.
  for (const map of [many, at, square]) for (const step of [1, STEPS, STEPS * STEPS]) {
    const was = map.slice()
    for (let k = 0; k < map.length; k++) { const place = Math.floor(k / step) % STEPS; map[k] = was[k] + (place ? was[k - step] : 0) + (place < STEPS - 1 ? was[k + step] : 0) }
  }
  const rare = new Float32Array(dots), gathered = new Float32Array(dots)
  for (let i = 0, p = 0; i < dots; i++, p += 4) {
    const kind = kindOf(data[p], data[p + 1], data[p + 2]), count = many[kind]
    rare[i] = 1 - Math.min(1, fine[(data[p] >> 4) << 8 | (data[p + 1] >> 4) << 4 | data[p + 2] >> 4] / dots * 12)
    gathered[i] = 1 - Math.min(1, Math.sqrt(Math.max(0, square[kind] / count - (at[kind] / count) ** 2)) / 0.3)
  }
  return { rare, gathered }
}

/** The light of every dot, 0 to 1, stretched so that the darkest and the lightest part of this picture are black and white. */
function lights(data: Uint8ClampedArray, dots: number): Float32Array {
  const light = new Float32Array(dots), count = new Uint32Array(256)
  for (let i = 0, p = 0; i < dots; i++, p += 4) { light[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]; count[light[i] | 0]++ }
  let low = 0, high = 255
  for (let sum = count[0]; low < 255 && sum < dots * 0.04; sum += count[++low]);
  for (let sum = count[255]; high > 0 && sum < dots * 0.04; sum += count[--high]);
  const span = Math.max(60, high - low)
  for (let i = 0; i < dots; i++) light[i] = between((light[i] - low) / span, 0, 1)
  return light
}

function sumsOf(data: Uint8ClampedArray, width: number, height: number): Float64Array {
  const light = lights(data, width * height), { rare, gathered } = colours(data, width, width * height)
  const sums = new Float64Array((width + 1) * (height + 1) * MAPS), row = new Float64Array(MAPS), line = (width + 1) * MAPS
  for (let y = 0; y < height; y++) {
    row.fill(0)
    const up = y ? width : 0, down = y < height - 1 ? width : 0
    for (let x = 0; x < width; x++) {
      const i = y * width + x, p = i * 4, own = light[i], right = x < width - 1 ? 1 : 0, left = x ? 1 : 0
      // Lines, and which way they run: across and down apart from each other, and both at once.
      const across = right && left ? (light[i + 1] - light[i - 1]) / 2 : 0, along = up && down ? (light[i + width] - light[i - width]) / 2 : 0
      row[LIGHT] += own
      row[SQUARE] += own * own
      row[LINES] += Math.min(0.6, Math.abs(own - light[i + right]) + Math.abs(own - light[i + down]))
      row[SKIN] += skinOf(data[p], data[p + 1], data[p + 2])
      row[RARE] += rare[i]
      row[GATHERED] += gathered[i]
      row[ACROSS] += across * across
      row[DOWN] += along * along
      row[BOTH] += across * along
      const to = ((y + 1) * (width + 1) + x + 1) * MAPS
      for (let map = 0; map < MAPS; map++) sums[to + map] = sums[to - line + map] + row[map]
    }
  }
  return sums
}

/* ---------- what is known of every window ---------- */

/** Heights of a face, next to the height of a wide picture or to six tenths of the width of an upright one. */
const SIZES = [0.21, 0.29, 0.42, 0.57, 0.77, 1.05]
export const MEASURES = ['rare', 'gathered', 'skin', 'eyes', 'eyes in skin', 'lines on the cheeks', 'mouth', 'hair above', 'neck below', 'size', 'cut off', 'aside', 'low', 'cover aside', 'cover low', 'beside it', 'eyes and beside', 'lines and beside', 'lines by size', 'size again', 'skin of the neck'] as const

/** Every window over the picture, with its measures. x, y and size are in dots. */
export function windowsOf(data: Uint8ClampedArray, width: number, height: number, each: (measures: Float64Array, x: number, y: number, size: number) => void): void {
  const sums = sumsOf(data, width, height), upright = width < height, unit = Math.min(height, width * 0.6)
  const found = new Float64Array(MEASURES.length)
  // The corners of one part of the face, looked up once for all maps that are asked about it.
  let a = 0, b = 0, c = 0, d = 0, area = 1
  const line = width + 1
  const part = (x: number, y: number, size: number, x0: number, y0: number, x1: number, y1: number): void => {
    const left = between(Math.round(x + x0 * size), 0, width - 1), top = between(Math.round(y + y0 * size), 0, height - 1)
    const right = between(Math.round(x + x1 * size), left + 1, width), foot = between(Math.round(y + y1 * size), top + 1, height)
    a = (top * line + left) * MAPS; b = (top * line + right) * MAPS; c = (foot * line + left) * MAPS; d = (foot * line + right) * MAPS
    area = (right - left) * (foot - top)
  }
  const mean = (map: number): number => (sums[d + map] - sums[b + map] - sums[c + map] + sums[a + map]) / area
  /** Lines that run every way, as in an eye. Strands of hair and folds of cloth run one way only, and count for nothing. */
  const everyWay = (): number => {
    const across = mean(ACROSS), down = mean(DOWN), both = mean(BOTH)
    return Math.sqrt(Math.max(0, (across + down) / 2 - Math.sqrt(((across - down) / 2) ** 2 + both * both)))
  }
  for (const share of SIZES) {
    if (share > 1 && !upright) continue
    const size = share * unit, step = Math.max(1.5, size / 7)
    for (let y = step / 2; y < height; y += step) for (let x = step / 2; x < width; x += step) {
      part(x, y, size, -0.36, -0.35, 0.36, 0.45)
      found[0] = mean(RARE)
      found[1] = mean(GATHERED)
      found[2] = mean(SKIN)
      part(x, y, size, -0.6, -0.8, 0.6, 0.6)
      const all = mean(LIGHT), unlike = Math.sqrt(Math.max(0, mean(SQUARE) - all * all)) + 0.05
      part(x, y, size, -0.38, -0.24, -0.04, 0.1)
      const left = everyWay()
      part(x, y, size, 0.04, -0.24, 0.38, 0.1)
      // Both eyes or none: the weaker one counts.
      const eyes = Math.min(left, everyWay())
      part(x, y, size, -0.28, 0.1, 0.28, 0.42)
      const cheeks = mean(LIGHT)
      found[3] = eyes / unlike
      found[4] = Math.sqrt(Math.max(0, mean(SKIN)) * Math.min(1, eyes * 8))
      found[5] = mean(LINES)
      found[6] = everyWay()
      part(x, y, size, -0.4, -0.85, 0.4, -0.45)
      found[7] = cheeks - mean(LIGHT)
      part(x, y, size, -0.5, 0.62, 0.5, 0.95)
      found[8] = cheeks - mean(LIGHT)
      found[9] = Math.log2(share / 0.4)
      found[10] = (Math.max(0, 0.4 * size - x, x + 0.4 * size - width) + Math.max(0, 0.5 * size - y, y + 0.5 * size - height)) / size
      const aside = Math.abs(x / width - 0.5), low = y / height
      found[11] = upright ? 0 : aside
      found[12] = upright ? 0 : Math.max(0, low - 0.5)
      found[13] = upright ? aside : 0
      found[14] = upright ? Math.max(0, low - 0.35) : 0
      // Hair, or the ground, is darker than the cheeks on both sides. Where that is so, eyes and calm cheeks say more.
      part(x, y, size, -0.8, -0.4, -0.48, 0.3)
      const one = mean(LIGHT)
      part(x, y, size, 0.48, -0.4, 0.8, 0.3)
      const beside = found[15] = cheeks - (one + mean(LIGHT)) / 2
      found[16] = found[3] * beside
      found[17] = found[5] * beside
      found[18] = found[5] * found[9]
      found[19] = found[9] * found[9]
      part(x, y, size, -0.2, 0.52, 0.2, 0.8)
      found[20] = mean(SKIN)
      each(found, x, y, size)
    }
  }
}

/* ---------- all windows vote ---------- */

/** What each measure counts for, in the order of MEASURES. */
export const WEIGHTS = [6.091, 2.62, 5.373, 4.269, 3.72, -18.07, 32.48, 3.973, 2.627, 3.278, -16.19, -4.416, -11.54, -6.604, -11.06, -1.445, 34.25, -24.65, -13.95, -0.9315, -0.9796]
/** Votes are softened by this, so that a second face has its say as well. A window this far behind the best one has none. */
const SOFT = 1.5
const BEHIND = 14
/** Votes this near to each other mean the same face, next to the height of a wide picture. */
const REACH = 0.14
const MOST_FACES = 6
/** Less than this is not worth keeping. */
const LEAST_SURE = 0.03

/**
 * The places where a face may be, the likeliest first. A window that looks like a face by chance stands alone; around a
 * real one many agree, a little to the side, a little larger. So it is the sum of the votes about a place that counts.
 */
export function findFaces(data: Uint8ClampedArray, width: number, height: number, weights: readonly number[] = WEIGHTS): Face[] {
  const unit = Math.min(height, width * 0.6), cell = unit / 12, columns = Math.ceil(width / cell), rows = Math.ceil(height / cell)
  const seen: number[] = []
  let most = -Infinity
  windowsOf(data, width, height, (measures, x, y, size) => {
    let score = 0
    for (let i = 0; i < weights.length; i++) score += measures[i] * weights[i]
    if (score > most) most = score
    if (score > most - BEHIND) seen.push(score, x, y, size)
  })
  const votes = new Float64Array(columns * rows), sizes = new Float64Array(columns * rows)
  let all = 0
  for (let i = 0; i < seen.length; i += 4) {
    const vote = Math.exp((seen[i] - most) / SOFT), at = Math.floor(seen[i + 2] / cell) * columns + Math.floor(seen[i + 1] / cell)
    votes[at] += vote; sizes[at] += vote * seen[i + 3]; all += vote
  }
  const faces: Face[] = [], reach = REACH * 12, around = Math.ceil(reach * 3)
  while (faces.length < MOST_FACES) {
    let best = { sum: 0, x: 0, y: 0, size: 0 }
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      // The middle of a face has votes of its own.
      if (votes[row * columns + column] < all * 0.002) continue
      let sum = 0, x = 0, y = 0, size = 0
      for (let j = Math.max(0, row - around); j <= Math.min(rows - 1, row + around); j++) for (let i = Math.max(0, column - around); i <= Math.min(columns - 1, column + around); i++) {
        const vote = votes[j * columns + i]
        if (!vote) continue
        const near = Math.exp(-((i - column) ** 2 + (j - row) ** 2) / (2 * reach * reach))
        sum += vote * near; x += vote * near * (i + 0.5); y += vote * near * (j + 0.5); size += sizes[j * columns + i] * near
      }
      if (sum > best.sum) best = { sum, x: x / sum * cell, y: y / sum * cell, size: size / sum }
    }
    // Its votes are spent: all that lie within the face itself.
    const own = Math.max(2 * REACH * unit, 0.6 * best.size)
    let sure = 0
    for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) if (((i + 0.5) * cell - best.x) ** 2 + ((j + 0.5) * cell - best.y) ** 2 < own * own) { sure += votes[j * columns + i]; votes[j * columns + i] = 0 }
    if (!all || sure / all < LEAST_SURE) break
    const part = (value: number, of: number): number => Math.round(value / of * 1000) / 10
    faces.push({ x: part(best.x, width), y: part(best.y, height), half: part(best.size * 0.8, width), sure: Math.round(sure / all * 100) / 100 })
  }
  return faces
}
