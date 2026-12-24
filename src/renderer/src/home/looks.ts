/**
 * Where to look in a wide picture, in hundredths from the left and the top. A few were set by eye, by the picture's own
 * name, so that another picture of the same work is not taken for it. In any other the busiest place is looked for.
 */
export interface Look {
  /** What must never be covered: a face. */
  x: number
  y: number
  /** The one to aim at where a face has little room. */
  eye?: number
  /** Something worth seeing at the other end, and how close to come there. */
  far: [x: number, y: number, close?: number]
}

const BY_EYE: Record<string, Look> = {
  '126693-MuGVrfQfbEx8': { x: 54.5, y: 44, far: [37.5, 42, 1.7] },
  '39982-NvKY73cU2h51': { x: 62, y: 45, far: [22, 30] },
  '55515-J5JG2JLZqHU1': { x: 47, y: 48, far: [74, 45] },
  '30002-3TuoSMl20fUX': { x: 62, y: 32, far: [21, 50, 1.9] },
  '85611-xK7DMNtc0MNZ': { x: 23, y: 45, eye: 33, far: [66, 45] },
  '101517-FrJtb3Th3HtF': { x: 20.5, y: 46, far: [85, 52] },
  '30013-hbbRZqC5MjYh': { x: 47.6, y: 49, far: [84, 66, 1.7] }
}
export const lookByEye = (url: string): Look | undefined => BY_EYE[/([^/]+)\.\w+$/.exec(url)?.[1] ?? '']

/** Skin as it is drawn: light, and more red than green than blue. */
const isSkin = (r: number, g: number, b: number): boolean => r > 150 && r - g > 8 && r - g < 80 && g - b > 4 && g - b < 80

/**
 * The place with the finest lines and with skin among them, which is where a face usually is, and another such place
 * at least a third of the picture away. `data` = a small copy of the picture, four values for each dot.
 */
export function lookFor(data: Uint8ClampedArray, width: number, height: number): Look {
  const light = new Float32Array(width * height)
  for (let i = 0; i < light.length; i++) light[i] = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255
  // Sums from the corner, so that any window is four look-ups.
  const sums = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const edge = Math.abs(light[i] - light[y * width + Math.min(width - 1, x + 1)]) + Math.abs(light[i] - light[Math.min(height - 1, y + 1) * width + x])
      row += Math.min(0.6, edge) + (isSkin(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 0.14 : 0)
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row
    }
  }
  const box = Math.max(4, Math.round(Math.min(width, height) * 0.55))
  const best = (allowed: (x: number) => boolean): { x: number; y: number } => {
    let found = { x: 50, y: 42 }
    let most = -1
    for (let y = 0; y + box <= height; y += 2) {
      for (let x = 0; x + box <= width; x += 2) {
        const at = (x + box / 2) / width
        if (!allowed(at)) continue
        const total = sums[(y + box) * (width + 1) + x + box] - sums[y * (width + 1) + x + box] - sums[(y + box) * (width + 1) + x] + sums[y * (width + 1) + x]
        // A little towards the middle: what lies at the very edge is easily cut off.
        const score = total * (1 - 0.3 * Math.abs(at - 0.5))
        if (score > most) { most = score; found = { x: Math.round(at * 100), y: Math.round((y + box / 2) / height * 100) } }
      }
    }
    return found
  }
  const face = best(() => true)
  const other = best((at) => Math.abs(at - face.x / 100) > 0.33)
  return { ...face, far: [other.x, other.y] }
}

/** How bright a picture is as a whole, 0 to 1, and one light colour of its own. */
export function lightOf(data: Uint8ClampedArray): { light: number; own: string } {
  let all = 0
  const own = [0, 0, 0, 0]
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    all += 0.299 * r + 0.587 * g + 0.114 * b
    const most = Math.max(r, g, b)
    // Weighed by how much colour there is in it, so that grey and black say nothing.
    const weight = most > 90 ? (most - Math.min(r, g, b)) / most : 0
    own[0] += r * weight; own[1] += g * weight; own[2] += b * weight; own[3] += weight
  }
  const dots = data.length / 4
  const colour = own[3] / dots > 0.02 ? own.slice(0, 3).map((part) => Math.round(part / own[3])) : [185, 190, 200]
  return { light: Number((all / dots / 255).toFixed(3)), own: `rgb(${colour.join(' ')})` }
}
