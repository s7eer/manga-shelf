/**
 * Drawings in ink for the pages that have nothing of their own yet: a page of black and white that is waiting for its colours.
 * They are made here out of a few lines each, so the app carries no pictures for them.
 */

/** Ink on paper, and two grounds of dots. The black is a little lighter than the page behind it: a drawing has to end somewhere. */
const PAPER = '#fff', BLACK = '#111', LIGHT = 'url(#light)', DARK = 'url(#dark)'
const dots = (id: string, radius: number): string => `<pattern id="${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="${PAPER}"/><circle cx="4.5" cy="4.5" r="${radius}" fill="${BLACK}"/></pattern>`

/** The same numbers every time. */
const chance = (seed: number) => (): number => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
type Chance = () => number
const line = (points: [x: number, y: number][]): string => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`
/** The edge of mountains, and all that is under it. */
const ridge = (wide: number, high: number, from: number, rough: number, next: Chance): string => line([[0, high], ...Array.from({ length: 13 }, (_, at): [number, number] => [wide * at / 12, from - next() * rough]), [wide, high]])
/** Somebody in a cloak, with a staff. */
const WALKER = (line: number): string => `<path d="M-6 -86a17 17 0 0 1 30 4q12 26 26 78q8 30 16 40q-40 14 -84 0q14 -30 12 -122Z" fill="${BLACK}" stroke="${PAPER}" stroke-width="${line}"/><path d="M30 -40L64 -96" stroke="${BLACK}" stroke-width="7"/>`

const SCENES = {
  /** A lighthouse over the sea. */
  harbour: (w: number, h: number, next: Chance): string => {
    const sea = h * .62, x = w * (.2 + next() * .15)
    // Where a boat would lie in a wider picture: what follows stays the same.
    next()
    const waves = Array.from({ length: 9 }, (_, at) => `<path d="M0 ${sea + 14 + at * (h - sea) / 9}${`q${w / 32} ${-6 - at} ${w / 16} 0t${w / 16} 0`.repeat(8)}" fill="none" stroke="${PAPER}" stroke-width="${1.5 + at * .5}" opacity=".8"/>`).join('')
    return `<circle cx="${w * .72}" cy="${h * .24}" r="${h * .12}" fill="${PAPER}" stroke="${BLACK}" stroke-width="3"/><path d="${ridge(w, sea, sea - h * .05, h * .1, next)}" fill="${LIGHT}"/>
      <rect x="-400" y="${sea}" width="${w + 800}" height="${h}" fill="${BLACK}"/>${waves}<path d="M${x - w * .3} ${h}Q${x - w * .1} ${sea - 20} ${x} ${sea - 26}T${x + w * .2} ${h}Z" fill="${DARK}" stroke="${BLACK}" stroke-width="4"/>
      <path d="M${x - 24} ${sea}L${x - 15} ${h * .24}H${x + 15}L${x + 24} ${sea}Z" fill="${PAPER}" stroke="${BLACK}" stroke-width="4"/><path d="M${x - 20} ${h * .5}H${x + 20}V${h * .42}H${x - 18}Z" fill="${BLACK}"/>
      <path d="M${x - 22} ${h * .24}H${x + 22}V${h * .16}L${x} ${h * .1}L${x - 22} ${h * .16}Z" fill="${BLACK}"/>`
  },
  /** Eyes that have seen something. */
  eyes: (w: number, h: number): string => {
    const eye = (x: number, side: number): string => `<g transform="translate(${x} ${h * .54}) scale(${side * w / 760} ${w / 760})"><path d="M-120 10Q-40 -86 110 -26Q60 74 -60 62Q-104 48 -120 10Z" fill="${PAPER}" stroke="${BLACK}" stroke-width="5"/>
      <circle cx="-4" cy="4" r="52" fill="${DARK}" stroke="${BLACK}" stroke-width="7"/><circle cx="-4" cy="6" r="24" fill="${BLACK}"/><circle cx="-24" cy="-18" r="13" fill="${PAPER}"/><circle cx="16" cy="26" r="7" fill="${PAPER}"/>
      <path d="M-134 16Q-44 -110 126 -34L118 -14Q-40 -84 -134 16Z" fill="${BLACK}"/><path d="M-120 -96Q0 -156 130 -104Q0 -130 -120 -96Z" fill="${BLACK}"/></g>`
    return `<path d="M0 0H${w}V${h * .2}Q${w * .8} ${h * .02} ${w * .66} ${h * .3}Q${w * .56} ${h * .04} ${w * .46} ${h * .32}Q${w * .34} ${h * .02} ${w * .2} ${h * .34}Q${w * .12} ${h * .1} 0 ${h * .3}Z" fill="${BLACK}"/>${eye(w * .27, 1)}${eye(w * .73, -1)}`
  },
  /** Lanterns one over the other, along a slice that leans. */
  lamps: (w: number, h: number): string => `<rect x="-200" width="${w + 400}" height="${h}" fill="${DARK}"/><path d="M-200 ${h}V${h * .9}Q${w * .5} ${h * .82} ${w + 200} ${h * .92}V${h}Z" fill="${BLACK}"/>${[[178, 760, 1.15], [212, 455, 1.7], [270, 190, 1.25]].map(([x, y, s]) =>
    `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -700V-46" stroke="${PAPER}" stroke-width="2.5"/><ellipse rx="62" ry="76" fill="${BLACK}"/><rect x="-32" y="-46" width="64" height="92" rx="26" fill="${PAPER}" stroke="${BLACK}" stroke-width="4"/><path d="M-31 -14H31M-31 14H31" stroke="${BLACK}" stroke-width="3"/><path d="M-14 -46H14M-14 46H14" stroke="${BLACK}" stroke-width="9"/></g>`).join('')}`,
  /** Mountains, and somebody small on a long way. */
  walk: (w: number, h: number, next: Chance): string => {
    const x = 178, y = h * .72
    return `<circle cx="292" cy="${h * .2}" r="${h * .085}" fill="${PAPER}" stroke="${BLACK}" stroke-width="3"/><path d="${ridge(w, h, h * .48, h * .2, next)}" fill="${LIGHT}" stroke="${BLACK}" stroke-width="3"/><path d="${ridge(w, h, h * .64, h * .12, next)}" fill="${DARK}" stroke="${BLACK}" stroke-width="3"/>
      <path d="M0 ${h}V${h * .79}Q${w * .5} ${h * .7} ${w} ${h * .82}V${h}Z" fill="${BLACK}"/><path d="M${x - 8} ${y + 38}Q${x + 90} ${h * .86} ${x - 60} ${h}H${x + 60}Q${x + 130} ${h * .86} ${x + 14} ${y + 38}Z" fill="${PAPER}"/><g transform="translate(${x - 8} ${y}) scale(${h / 900})">${WALKER(6)}</g>`
  },
  /** A town at night, with a light on here and there. */
  town: (w: number, h: number, next: Chance, moon = w / 2): string => {
    const houses: string[] = []
    for (const [fill, low] of [[LIGHT, .34], [DARK, .48], [BLACK, .62]] as const) for (let x = -20; x < w;) {
      const wide = 60 + next() * 90, top = h * low + next() * h * .16
      houses.push(`<path d="M${x} ${h}V${top}${next() > .5 ? `l${wide / 2} ${-30 - next() * 40}` : ''}L${x + wide} ${top}V${h}Z" fill="${fill}" stroke="${BLACK}" stroke-width="3"/>`)
      if (fill === BLACK) for (let y = top + 24; y < h - 30; y += 44) for (let at = x + 14; at < x + wide - 24; at += 32) if (next() > .55) houses.push(`<rect x="${at}" y="${y}" width="14" height="22" fill="${PAPER}"/>`)
      x += wide + 4
    }
    return `<circle cx="${moon}" cy="${h * .2}" r="${h * .11}" fill="${PAPER}" stroke="${BLACK}" stroke-width="3"/>${houses.join('')}`
  }
}

interface Cut {
  seed: number
  /** A piece out of a scene that is so `wide`, beginning at `from`. */
  wide?: number
  from?: number
  /** Where the moon stands. */
  moon?: number
}
/** A scene as a picture of these sides, for an <img>. */
function draw(scene: keyof typeof SCENES, w: number, h: number, { seed, wide = w, from = 0, moon }: Cut): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${from} 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs>${dots('light', 1.9)}${dots('dark', 3.7)}</defs><rect x="-500" y="-500" width="6000" height="6000" fill="${PAPER}"/>${SCENES[scene](wide, h, chance(seed), moon)}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** For five tall slices side by side, cut so that what matters in each stands in its slice. `grows`: how wide it is beside the others. */
export const FIVE: readonly { src: string; grows: number }[] = [
  { src: draw('harbour', 440, 1000, { seed: 8, wide: 500, from: -55 }), grows: 1.5 }, { src: draw('eyes', 440, 1000, { seed: 17, wide: 1150, from: 90 }), grows: 1.25 }, { src: draw('lamps', 440, 1000, { seed: 11 }), grows: 1 },
  { src: draw('walk', 440, 1000, { seed: 3 }), grows: 1.05 }, { src: draw('town', 440, 1000, { seed: 5, wide: 560, from: 20, moon: 300 }), grows: 1.2 }
]
/** For one wide slice behind the book. */
export const TOWN = draw('town', 1080, 1000, { seed: 12, moon: 330 })
