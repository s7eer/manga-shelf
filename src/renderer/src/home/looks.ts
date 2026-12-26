/**
 * Where to look in a wide picture, in hundredths from the left and the top. A few were set by eye, by the picture's own
 * name, so that another picture of the same work is not taken for it. In any other the faces are looked for (faces.ts).
 */
import { findFaces, type Face } from './faces'

export interface Look {
  /** What must never be covered: a face. */
  x: number
  y: number
  /** The one to aim at where a face has little room. */
  eye?: number
  /** Something worth seeing at the other end, and how close to come there. */
  far: [x: number, y: number, close?: number]
  /** The picture is made of several panels, and the one with the face takes this share of its width: a strip shows that one alone. */
  part?: number
  /** Every place where a face may be, when it was looked for and not set by eye. */
  faces?: Face[]
}

const BY_EYE: Record<string, Look> = {
  '126693-MuGVrfQfbEx8': { x: 54.5, y: 44, far: [37.5, 42, 1.7] },
  '39982-NvKY73cU2h51': { x: 62, y: 45, far: [22, 30] },
  '55515-J5JG2JLZqHU1': { x: 47, y: 48, far: [74, 45] },
  '30002-3TuoSMl20fUX': { x: 62, y: 32, far: [21, 50, 1.9] },
  '85611-xK7DMNtc0MNZ': { x: 23, y: 45, eye: 33, far: [66, 45] },
  '101517-FrJtb3Th3HtF': { x: 20.5, y: 46, far: [85, 52] },
  '30013-hbbRZqC5MjYh': { x: 47.6, y: 49, far: [84, 66, 1.7] },
  '30026-JXfraiazLTQe': { x: 42.3, y: 45, part: 0.157, far: [74, 45] },
  '107279-D36RyE2DG7S9': { x: 63, y: 50, far: [88, 40] },
  '122063-KzmzOXPHNewn': { x: 36.5, y: 36, far: [84, 45] },
  '33006-cSteTCN5clLl': { x: 73, y: 20, far: [20, 62] },
  '30656-XYzvRlsc3iK4': { x: 41.5, y: 32, far: [80, 40] },
  '102796-tabvfWnnoui7': { x: 69, y: 55, far: [42, 42] },
  '119257-RtxJMRCunHXc': { x: 81, y: 45, far: [10, 45] },
  '99324-YRStIh1OXHZA': { x: 57, y: 57, far: [20, 60] },
  '43897-Z9TD4xL2utcN': { x: 49, y: 70, far: [79, 45] },
  '216202-iKbyh7sImfSo': { x: 19, y: 50, far: [77, 52] }
}
export const lookByEye = (url: string): Look | undefined => BY_EYE[/([^/]+)\.\w+$/.exec(url)?.[1] ?? '']

/** The busiest place of a wide picture, where most lines are, at least a third of it away from `from`. In hundredths, as in a look. */
function otherEnd(data: Uint8ClampedArray, width: number, height: number, from: number): [x: number, y: number] {
  const busy = new Float32Array(width)
  for (let x = 1; x < width; x++) for (let y = 1; y < height; y++) {
    const i = (y * width + x) * 4, light = data[i + 1]
    busy[x] += Math.min(150, Math.abs(light - data[i - 3]) + Math.abs(light - data[i + 1 - width * 4]))
  }
  const box = Math.min(Math.round(height * 0.6), width >> 2)
  let found = from < 50 ? 85 : 15, most = -1, sum = 0
  for (let x = 0; x < width; x++) {
    sum += busy[x] - (x >= box ? busy[x - box] : 0)
    const middle = (x + 1 - box / 2) / width
    // A little towards the middle: what lies at the very edge is easily cut off.
    const score = sum * (1 - 0.3 * Math.abs(middle - 0.5))
    if (x + 1 >= box && Math.abs(middle * 100 - from) > 33 && score > most) { most = score; found = Math.round(middle * 100) }
  }
  return [found, 45]
}

/**
 * Where to look in a picture nobody has looked at: at the likeliest face, and for the other end at another face there, or
 * else at the busiest place. `data` = a small copy of the picture, four values for each dot.
 */
export function lookFor(data: Uint8ClampedArray, width: number, height: number): Look {
  const faces = findFaces(data, width, height)
  const { x, y } = faces[0] ?? { x: 50, y: 42 }
  if (width < height) return { x, y, faces, far: [x, y] }
  const other = faces.find((one) => Math.abs(one.x - x) > 33)
  return { x, y, faces, far: other ? [other.x, other.y] : otherEnd(data, width, height, x) }
}
