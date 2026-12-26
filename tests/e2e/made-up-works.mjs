/**
 * Works that nobody owns, for pictures of the app: drawn here from lines and dots, with a cover in colour and pages in black and white. Microsoft
 * Edge, out of sight, turns the drawings into PNG. The same call always draws the same pages. What stands in the balloons is known in Arabic too.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { makeZip } from './fixtures.mjs'

const W = 1000, H = 1440
/** The same numbers every time. */
export const chance = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
export const line = (points) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`

/** Ink on paper: what a page of black and white is drawn with. A cover has colours of its own. */
export const INK = { sky: '#fff', far: 'url(#light)', mid: 'url(#dark)', near: '#111', glow: '#fff', line: '#111' }
export const DOTS = `<defs><pattern id="light" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#fff"/><circle cx="4.5" cy="4.5" r="1.9" fill="#111"/></pattern>
<pattern id="dark" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="9" height="9" fill="#fff"/><circle cx="4.5" cy="4.5" r="3.7" fill="#111"/></pattern></defs>`

const ridge = (w, h, from, rough, next) => line([[0, h], ...Array.from({ length: 13 }, (_, i) => [w * i / 12, from - next() * rough]), [w, h]])
export const SCENES = {
  /** A lighthouse over the sea, and a boat in its light. */
  harbour: (w, h, c, next) => {
    const sea = h * .62, x = w * (.2 + next() * .15), boat = w * (.62 + next() * .2)
    const waves = Array.from({ length: 9 }, (_, i) => { const y = sea + 14 + i * (h - sea) / 9; return `<path d="M0 ${y}${Array.from({ length: 8 }, (_, n) => `q${w / 32} ${-6 - i} ${w / 16} 0t${w / 16} 0`).slice(0, 8).join('')}" fill="none" stroke="${c.glow}" stroke-width="${1.5 + i * .5}" opacity=".8"/>` }).join('')
    return `<path d="M${x} ${h * .2}L${w} ${h * .02}V${h * .42}Z" fill="${c.glow}" opacity=".55"/><circle cx="${w * .72}" cy="${h * .24}" r="${h * .12}" fill="${c.glow}" stroke="${c.line}" stroke-width="3"/>
      <path d="${ridge(w, sea, sea - h * .05, h * .1, next)}" fill="${c.far}"/>
      <rect y="${sea}" width="${w}" height="${h}" fill="${c.near}"/>${waves}
      <path d="M${x - w * .3} ${h}Q${x - w * .1} ${sea - 20} ${x} ${sea - 26}T${x + w * .2} ${h}Z" fill="${c.mid}" stroke="${c.line}" stroke-width="4"/>
      <path d="M${x - 24} ${sea}L${x - 15} ${h * .24}H${x + 15}L${x + 24} ${sea}Z" fill="${c.glow}" stroke="${c.line}" stroke-width="4"/><path d="M${x - 20} ${h * .5}H${x + 20}V${h * .42}H${x - 18}Z" fill="${c.near}"/>
      <path d="M${x - 22} ${h * .24}H${x + 22}V${h * .16}L${x} ${h * .1}L${x - 22} ${h * .16}Z" fill="${c.near}"/>
      <path d="M${boat - 60} ${sea + 24}H${boat + 60}L${boat + 40} ${sea + 52}H${boat - 42}ZM${boat - 4} ${sea + 18}V${sea - 74}L${boat + 48} ${sea + 14}Z" fill="${c.glow}" stroke="${c.line}" stroke-width="4"/>`
  },
  /** A town at night, with a light on here and there. */
  town: (w, h, c, next) => {
    const houses = []
    for (const [layer, fill, low] of [[0, c.far, .34], [1, c.mid, .48], [2, c.near, .62]]) for (let x = -20; x < w;) {
      const wide = 60 + next() * 90, top = h * low + next() * h * .16
      houses.push(`<path d="M${x} ${h}V${top}${next() > .5 ? `l${wide / 2} ${-30 - next() * 40}` : ''}L${x + wide} ${top}V${h}Z" fill="${fill}" stroke="${c.line}" stroke-width="3"/>`)
      if (layer === 2) for (let y = top + 24; y < h - 30; y += 44) for (let at = x + 14; at < x + wide - 24; at += 32) if (next() > .55) houses.push(`<rect x="${at}" y="${y}" width="14" height="22" fill="${c.glow}"/>`)
      x += wide + 4
    }
    return `<circle cx="${w * (.25 + next() * .5)}" cy="${h * .2}" r="${h * .11}" fill="${c.glow}" stroke="${c.line}" stroke-width="3"/>${houses.join('')}`
  },
  /** Mountains, and somebody in a cloak on the way there. */
  road: (w, h, c, next) => {
    const x = w * (.4 + next() * .2), y = h * .74, s = h / 700
    return `<circle cx="${w * .5}" cy="${h * .34}" r="${h * .2}" fill="${c.glow}" stroke="${c.line}" stroke-width="3"/><path d="${ridge(w, h, h * .46, h * .26, next)}" fill="${c.far}" stroke="${c.line}" stroke-width="3"/>
      <path d="${ridge(w, h, h * .62, h * .16, next)}" fill="${c.mid}" stroke="${c.line}" stroke-width="3"/><path d="M0 ${h}V${h * .8}Q${w * .5} ${h * .7} ${w} ${h * .84}V${h}Z" fill="${c.near}"/>
      <path d="M${x - 24} ${h}Q${x + 60} ${h * .88} ${x} ${y + 40 * s}L${x + 16} ${y + 40 * s}Q${x + 120} ${h * .88} ${x + 130} ${h}Z" fill="${c.glow}"/>
      <g transform="translate(${x} ${y}) scale(${1.5 * s})"><path d="M-6 -86a17 17 0 0 1 30 4q12 26 26 78q8 30 16 40q-40 14 -84 0q14 -30 12 -122Z" fill="${c.near}" stroke="${c.glow}" stroke-width="5"/><path d="M30 -40L64 -96" stroke="${c.near}" stroke-width="7"/></g>`
  },
  /** Lanterns over a street. */
  lanterns: (w, h, c, next) => `<rect width="${w}" height="${h}" fill="${c.near}"/><path d="M${w * .5} ${h * .5}L0 ${h}H${w}Z" fill="${c.mid}"/>${Array.from({ length: 9 }, (_, i) => {
    const s = 1.5 - i * .14, side = i % 2 ? 1 : -1, x = w / 2 + side * w * (.44 - i * .042), y = h * (.18 + i * .035) + next() * 14
    return `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(s * h / 620).toFixed(3)})"><path d="M0 -400V-46" stroke="${c.glow}" stroke-width="2"/><ellipse rx="66" ry="80" fill="${c.glow}" opacity=".16"/><rect x="-32" y="-46" width="64" height="92" rx="26" fill="${c.glow}" stroke="${c.line}" stroke-width="4"/><path d="M-31 -14H31M-31 14H31" stroke="${c.line}" stroke-width="3"/><path d="M-14 -46H14M-14 46H14" stroke="${c.line}" stroke-width="9"/></g>`
  }).join('')}`,
  /** Eyes that have seen something; where there is room, over a scarf. */
  eyes: (w, h, c, next) => {
    const eye = (x, side) => `<g transform="translate(${x} ${h * .54}) scale(${side * w / 760} ${w / 760})"><path d="M-120 10Q-40 -86 110 -26Q60 74 -60 62Q-104 48 -120 10Z" fill="#fff" stroke="#111" stroke-width="5"/>
      <circle cx="-4" cy="4" r="52" fill="${c.mid}" stroke="#111" stroke-width="7"/><circle cx="-4" cy="6" r="24" fill="#111"/><circle cx="-24" cy="-18" r="13" fill="#fff"/><circle cx="16" cy="26" r="7" fill="#fff"/>
      <path d="M-134 16Q-44 -110 126 -34L118 -14Q-40 -84 -134 16Z" fill="#111"/><path d="M-120 -96Q0 -156 130 -104Q0 -130 -120 -96Z" fill="#111"/></g>`
    return `<rect width="${w}" height="${h}" fill="${c.sky}"/><path d="M0 0H${w}V${h * .2}Q${w * .8} ${h * .02} ${w * .66} ${h * .3}Q${w * .56} ${h * .04} ${w * .46} ${h * .32}Q${w * .34} ${h * .02} ${w * .2} ${h * .34}Q${w * .12} ${h * .1} 0 ${h * .3}Z" fill="#111"/>
      ${eye(w * .27, 1)}${eye(w * .73, -1)}<path d="M${w * .5} ${h * .7}l${10 + next() * 6} ${h * .1}h-16" fill="none" stroke="#111" stroke-width="4"/>${h > w ? `<path d="M0 ${h * .88}Q${w * .5} ${h * .8} ${w} ${h * .9}V${h * 1.3}H0Z" fill="${c.near}"/>` : ''}`
  },
  /** Everything runs to one point. */
  rush: (w, h, c, next) => `<rect width="${w}" height="${h}" fill="#fff"/>${Array.from({ length: 90 }, (_, i) => {
    const turn = i / 90 * Math.PI * 2 + next() * .05, near = h * (.26 + next() * .16), far = w + h, wide = .008 + next() * .02
    const at = (angle, length) => [w / 2 + Math.cos(angle) * length, h / 2 + Math.sin(angle) * length * .8]
    return `<path d="${line([at(turn, near), at(turn - wide, far), at(turn + wide, far)])}Z" fill="#111"/>`
  }).join('')}<g transform="translate(${w * .5 - 10} ${h * .6}) scale(${Math.min(w, h) / 300})"><path d="M-6 -86a17 17 0 0 1 30 4q12 26 26 78q8 30 16 40q-40 14 -84 0q14 -30 12 -122Z" fill="#111" stroke="#fff" stroke-width="5"/><path d="M30 -40L74 -112" stroke="#111" stroke-width="7"/></g>`
}

/** Half the width and height of a balloon around these words. */
const roomFor = (words) => { const lines = words.split('|'); return { lines, wide: Math.max(...lines.map((text) => text.length)) * 9.5 + 46, tall: lines.length * 17 + 34 } }

/** A balloon with its words; long ones in two or three lines. */
function balloon({ x, y, words, tail = 1 }) {
  const { lines, wide, tall } = roomFor(words)
  return `<path d="M${x + tail * 14} ${y + tall - 10}l${tail * 34} 46l${-tail * 4} -56Z" fill="#fff" stroke="#111" stroke-width="4"/><ellipse cx="${x}" cy="${y}" rx="${wide}" ry="${tall}" fill="#fff" stroke="#111" stroke-width="4"/>
    <path d="M${x + tail * 12} ${y + tall - 16}l${tail * 30} 34l${-tail * 2} -44Z" fill="#fff"/>${lines.map((text, i) => `<text x="${x}" y="${y + 9 + (i - (lines.length - 1) / 2) * 32}" text-anchor="middle" font-family="Segoe UI Black, Arial Black, sans-serif" font-weight="900" ${/[\u0600-\u06ff]/.test(text) ? 'direction="rtl" font-size="40"' : 'font-size="27"'} fill="#111">${text}</text>`).join('')}`
}

/** Panels of a page, each with its corners: straight edges would look like a form. */
const LAYOUTS = [
  [[[40, 40], [960, 40], [960, 560], [40, 620]], [[40, 650], [470, 622], [430, 1400], [40, 1400]], [[502, 620], [960, 590], [960, 1400], [462, 1400]]],
  [[[40, 40], [520, 40], [470, 700], [40, 700]], [[552, 40], [960, 40], [960, 700], [502, 700]], [[40, 732], [960, 732], [960, 1400], [40, 1400]]],
  [[[40, 40], [960, 40], [960, 400], [40, 440]], [[40, 472], [960, 432], [960, 860], [40, 820]], [[40, 852], [560, 875], [520, 1400], [40, 1400]], [[592, 877], [960, 892], [960, 1400], [552, 1400]]],
  [[[0, 0], [1000, 0], [1000, 1000], [0, 1060]], [[40, 1094], [960, 1038], [960, 1400], [40, 1400]]]
]

/** A page, and its balloons: the box of the words as parts of the page, and what they say in Arabic. */
function pageOf(work, number) {
  const next = chance(work.seed * 97 + number * 31), layout = LAYOUTS[(number + work.seed) % LAYOUTS.length]
  // Every third page is about the place of the work. No scene stands twice on a page.
  const kinds = Object.keys(SCENES).map((kind) => ({ kind, at: kind === work.scene && number % 3 === 0 ? -1 : next() })).sort((a, b) => a.at - b.at).map(({ kind }) => kind)
  const panels = layout.map((corners, index) => {
    const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y
    return `<clipPath id="p${index}"><path d="${line(corners)}Z"/></clipPath><g clip-path="url(#p${index})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><g transform="translate(${x} ${y})">${SCENES[kinds[index]](w, h, INK, next)}</g></g><path d="${line(corners)}Z" fill="none" stroke="#111" stroke-width="7"/>`
  })
  const said = [0, 1].map((index) => {
    const [words, arabic] = work.lines[(number * 2 + 2 + index) % work.lines.length], { lines, wide, tall } = roomFor(words), corners = layout[index]
    const x = (corners[0][0] + corners[1][0]) / 2 + (index ? 40 : -60), y = Math.max(corners[0][1], corners[1][1]) + tall + 18
    return { x: Math.max(wide + 16, Math.min(W - wide - 16, x)), y: Math.max(tall + 16, y), tail: index ? -1 : 1, words, arabic, half: [wide - 40, lines.length * 17 + 4] }
  })
  return {
    svg: `<rect width="${W}" height="${H}" fill="#fff"/>${panels.join('')}${said.map(balloon).join('')}`,
    said: said.filter(({ arabic }) => arabic).map(({ x, y, half, arabic }) => ({ box: [(x - half[0]) / W, (y - half[1]) / H, (x + half[0]) / W, (y + half[1]) / H], arabic }))
  }
}

/** `lift` moves the scene up, so that what matters stands where Home looks for a face. */
const coverOf = (work) => `<rect width="${W}" height="${H}" fill="${work.colours.sky}"/><g transform="translate(0 ${-(work.lift ?? 0)})">${SCENES[work.scene](W, H, { ...work.colours, line: work.colours.near }, chance(work.seed))}</g>
  <g transform="translate(500 1330)"><text text-anchor="middle" font-family="Dela, sans-serif" font-size="${work.size ?? 118}" fill="${work.colours.name}" stroke="${work.colours.near}" stroke-width="16" paint-order="stroke" stroke-linejoin="round">${work.title}</text></g>`

/** `first` is the number of its first chapter here, `lines` what is said in it. */
export const WORKS = [
  { title: 'Silver Road', first: 48, seed: 3, scene: 'road', colours: { sky: '#f3c9a0', far: '#d98a6a', mid: '#8f4a52', near: '#2a1a2e', glow: '#fff1d6', name: '#fff8ea' }, lines: [['The map ends here.', 'هنا تنتهي الخريطة.'], ['Then we draw|the rest ourselves.', 'إذن نرسم الباقي بأنفسنا.'], ['Did you hear that?', 'هل سمعت ذلك؟'], ['Do not look back.', 'لا تلتفت إلى الوراء.']] },
  { title: 'Paper Moon', first: 7, seed: 5, scene: 'town', colours: { sky: '#27306b', far: '#3f4f9c', mid: '#2f3a78', near: '#141736', glow: '#ffe9a8', name: '#ffe9a8' }, lines: [['Somebody left|the light on.', 'ترك أحدهم النور مضاءً.'], ['Nobody has lived there|for ten years.', 'لم يسكن أحد هناك منذ عشر سنين.'], ['Come in.', 'تفضل.'], ['It is only paper.', 'إنه مجرد ورق.']] },
  { title: 'Harbour Nine', first: 16, seed: 8, scene: 'harbour', colours: { sky: '#9fd3d6', far: '#5ba3ad', mid: '#2c6e7f', near: '#123a4d', glow: '#fff9e8', name: '#ffffff' }, size: 104, lines: [['The lamp went out|before midnight.', 'انطفأ المصباح قبل منتصف الليل.'], ['And the ship?', 'والسفينة؟'], ['It is still coming.', 'ما زالت قادمة.'], ['Then light it again.', 'أشعله من جديد إذن.']] },
  { title: 'Lantern Street', first: 23, seed: 11, scene: 'lanterns', colours: { sky: '#5a1626', far: '#7c2233', mid: '#3a0d1c', near: '#22060f', glow: '#ffc46b', name: '#ffdf9e' }, size: 92, lines: [['One lantern|for every promise.', 'فانوس لكل وعد.'], ['There are so many.', 'ما أكثرها.'], ['Which one is yours?', 'أيها لك؟'], ['The dark one.', 'المنطفئ.']] },
  { title: 'رسالة إلى الميناء', first: 3, seed: 14, scene: 'harbour', colours: { sky: '#f0a35e', far: '#c96a4a', mid: '#7a3247', near: '#2b1533', glow: '#fff3dc', name: '#fff3dc' }, size: 104, lines: [['وصلت الرسالة اليوم.'], ['من كتبها؟'], ['لا اسم عليها.'], ['اقرأها بصوت عالٍ.']] },
  { title: 'Do Not Blink', first: 112, seed: 17, scene: 'eyes', colours: { sky: '#f0bfa8', far: '#d98a6a', mid: '#2f8f78', near: '#14110f', glow: '#ffffff', name: '#ffffff' }, size: 108, lift: 330, lines: [['It only moves|when you do not look.', 'لا يتحرك إلا حين لا تنظر.'], ['How long have you|been standing here?', 'منذ متى وأنت واقف هنا؟'], ['Do not turn around.', 'لا تلتفت.'], ['Now.', 'الآن.']] }
]

/** One that stands there in volumes, each with a cover and a scene of its own. */
export const IN_VOLUMES = {
  title: 'The Long Ferry', seed: 21, size: 100, chapters: 10, lines: [['Last boat.'], ['Where does it go?'], ['As far as you like.'], ['Mind the step.']],
  volumes: [
    { scene: 'harbour', sky: '#f4d58d', far: '#d9a066', mid: '#8a4f3d', near: '#2b1a1f', glow: '#fff6df', name: '#fff6df' },
    { scene: 'lanterns', sky: '#143642', far: '#1f5563', mid: '#0f2a35', near: '#08171e', glow: '#ff9f6b', name: '#ffd9b8' },
    { scene: 'town', sky: '#e07a5f', far: '#b5543f', mid: '#7d3440', near: '#2a1220', glow: '#ffe8c2', name: '#fff3df' },
    { scene: 'road', sky: '#a8c5a0', far: '#6f9a7a', mid: '#3c6656', near: '#14302c', glow: '#f7f3dc', name: '#ffffff' },
    { scene: 'harbour', sky: '#4a3f73', far: '#6f5a9a', mid: '#33295a', near: '#161030', glow: '#f6c8d8', name: '#ffe3ec' },
    { scene: 'eyes', sky: '#f2c4b3', far: '#d98a6a', mid: '#4a6fa5', near: '#15121a', glow: '#ffffff', name: '#ffffff', lift: 330 }
  ]
}

/**
 * Makes a folder for each work, with `chapters` chapters of `pages` pages; the very first page is the cover. `font` is the letter of the names, as
 * base64. Gives back what the balloons of the first chapters say in Arabic, page by page, by the title of the work: for a stand-in of the translator.
 * `inVolumes`: the work in volumes as well.
 */
export async function makeWorks(folder, { chapters = 2, pages = 14, font, inVolumes = false }) {
  const words = {}
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } })
    const draw = async (svg) => {
      await page.setContent(`<style>@font-face{font-family:Dela;src:url(data:font/woff2;base64,${font})}body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${DOTS}${svg}</svg>`)
      await page.evaluate(() => document.fonts.ready)
      return page.screenshot({ type: 'png' })
    }
    for (const work of WORKS) {
      const path = join(folder, work.title)
      mkdirSync(path, { recursive: true })
      for (let chapter = 0; chapter < chapters; chapter++) {
        const drawn = Array.from({ length: pages }, (_, index) => (chapter || index ? pageOf(work, (chapter + 1) * 20 + index + 1) : { svg: coverOf(work), said: [] }))
        if (!chapter) words[work.title] = drawn.map(({ said }) => said)
        const files = []
        for (const [index, { svg }] of drawn.entries()) files.push({ name: `${String(index + 1).padStart(2, '0')}.png`, data: await draw(svg) })
        writeFileSync(join(path, `Chapter ${work.first + chapter}.cbz`), makeZip(files))
      }
    }
    if (inVolumes) {
      const { title, seed, size, lines, volumes, chapters } = IN_VOLUMES, inside = []
      for (let index = 0; index < 6; index++) inside.push({ name: `${String(index + 2).padStart(2, '0')}.png`, data: await draw(pageOf({ seed, scene: 'harbour', lines }, 40 + index).svg) })
      for (const [volume, { scene, lift, ...colours }] of volumes.entries()) {
        const path = join(folder, title), cover = { name: '01.png', data: await draw(coverOf({ title, size, scene, lift, colours, seed: seed + volume * 3 })) }
        mkdirSync(path, { recursive: true })
        for (let at = 0; at < chapters; at++) writeFileSync(join(path, `Chapter ${volume * chapters + at + 1}.cbz`), makeZip(at ? inside : [cover, ...inside]))
      }
    }
  } finally {
    await browser.close()
  }
  return words
}
