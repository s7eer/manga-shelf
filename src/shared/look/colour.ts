/** Colours in numbers: how two of them stand out from each other, and how one is changed until it can be read. Colours are #rrggbb. Pure. */
type Rgb = [number, number, number]

export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)

export const rgbOf = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
export const hexOf = (rgb: readonly number[]): string => `#${rgb.map((part) => Math.round(Math.min(255, Math.max(0, part))).toString(16).padStart(2, '0')).join('')}`

/** What a person types: with or without the #, short or long. Null when it is no colour. */
export function typedColour(text: string): string | null {
  const letters = text.trim().toLowerCase().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/.test(letters)) return `#${[...letters].map((letter) => letter + letter).join('')}`
  return /^[0-9a-f]{6}$/.test(letters) ? `#${letters}` : null
}

/** `share` of the second colour in the first. */
export const mix = (first: string, second: string, share: number): string => {
  const other = rgbOf(second)
  return hexOf(rgbOf(first).map((part, at) => part + (other[at] - part) * share))
}

/** How much light a colour gives, 0 to 1, as WCAG counts it. */
export function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((part) => { const share = part / 255; return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** 1 = the same light, 21 = black and white. */
export function contrast(one: string, other: string): number {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b)
  return (light + 0.05) / (dark + 0.05)
}
export const leastContrast = (colour: string, others: readonly string[]): number => Math.min(...others.map((other) => contrast(colour, other)))

const STEP = 0.02
/** The colour itself where it stands out enough from all of `others`, else the first step towards `end` that does. */
export function until(colour: string, end: string, enough: (colour: string) => boolean, from = 0): string {
  for (let share = from; share < 1; share += STEP) {
    const tried = mix(colour, end, share)
    if (enough(tried)) return tried
  }
  return end
}
export const readable = (colour: string, others: readonly string[], least: number, end: string, from = 0): string =>
  until(colour, end, (tried) => leastContrast(tried, others) >= least, from)

/** The one colour a picture is remembered by, out of its pixels (RGBA): the hue most of its colourful parts share, clear and neither dark nor pale. Null for a picture in black and white. */
export function mainColour(pixels: Uint8ClampedArray): string | null {
  const PARTS = 24, weights = new Array<number>(PARTS).fill(0)
  let total = 0
  for (let at = 0; at < pixels.length; at += 4) {
    const [r, g, b] = [pixels[at], pixels[at + 1], pixels[at + 2]], most = Math.max(r, g, b), spread = most - Math.min(r, g, b)
    total++
    if (most < 50 || spread < 30) continue
    weights[Math.floor(hueOf(r, g, b) / 360 * PARTS) % PARTS] += spread / most * spread / 255
  }
  // A hue lies on a ring, and one that falls between two parts counts in both.
  const around = weights.map((weight, at) => weight + (weights[(at + PARTS - 1) % PARTS] + weights[(at + 1) % PARTS]) / 2)
  const best = around.indexOf(Math.max(...around))
  if (around[best] < total * 0.004) return null
  const near = [best - 1, best, best + 1].map((part) => ({ hue: (part + 0.5) * 360 / PARTS, weight: weights[(part + PARTS) % PARTS] * (part === best ? 1 : 0.5) }))
  const hue = near.reduce((sum, one) => sum + one.hue * one.weight, 0) / near.reduce((sum, one) => sum + one.weight, 0)
  return clear((hue + 360) % 360)
}

function hueOf(r: number, g: number, b: number): number {
  const most = Math.max(r, g, b), spread = most - Math.min(r, g, b)
  if (!spread) return 0
  const sixth = most === r ? (g - b) / spread : most === g ? 2 + (b - r) / spread : 4 + (r - g) / spread
  return (sixth * 60 + 360) % 360
}
/** A clear colour of this hue. */
const clear = (hue: number): string => hslOf(hue, 0.78, 0.58)
function hslOf(hue: number, saturation: number, light: number): string {
  const reach = saturation * Math.min(light, 1 - light)
  const part = (at: number): number => { const k = (at + hue / 30) % 12; return 255 * (light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }
  return hexOf([part(0), part(8), part(4)])
}

/** A colour of the same hue at another light (0 to 1). `most` holds its saturation down. */
export function atLight(hex: string, light: number, most = 1): string {
  const [r, g, b] = rgbOf(hex), high = Math.max(r, g, b), low = Math.min(r, g, b), sum = high + low
  if (high === low) return hexOf([light * 255, light * 255, light * 255])
  return hslOf(hueOf(r, g, b), Math.min(most, (high - low) / (sum > 255 ? 510 - sum : sum)), light)
}
