/**
 * Made-up pages with hard places for lettering: drawn from lines and dots, once with the old letters and once without them, so that it is known
 * what the page has to look like when they are gone. The boxes are as a translator gives them: now and then a few letters too narrow, or too wide.
 */

const canvasOf = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas }
/** The same numbers every time. */
const chance = (seed) => () => { seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296; return seed / 4_294_967_296 }

/* ---------- grounds ---------- */
const hatching = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = '#111'
  for (let at = 0; at < w * 1.2; at += 5) { ctx.lineWidth = 1 + next() * 2.4; ctx.beginPath(); ctx.moveTo(x + at, y - 5); ctx.lineTo(x + at - w * 0.12 + next() * 8, y + h + 5); ctx.stroke() }
}
const bricks = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#5c5c5c'; ctx.fillRect(x, y, w, h)
  for (let row = 0; row * 16 < h; row++) for (let at = -(row % 2) * 17; at < w; at += 34) { ctx.fillStyle = `rgb(${[150, 150, 150].map((part) => Math.round(part + next() * 50 - 25))})`; ctx.fillRect(x + at, y + row * 16, 31, 13) }
}
const dots = (ctx, x, y, w, h) => {
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#222'
  for (let row = 0; row * 5 < h; row++) for (let at = (row % 2) * 3; at < w; at += 6) { ctx.beginPath(); ctx.arc(x + at, y + row * 5, 1.7, 0, 7); ctx.fill() }
}
const hills = (ctx, x, y, w, h) => {
  const sky = ctx.createLinearGradient(x, y, x, y + h)
  sky.addColorStop(0, '#2f5fa8'); sky.addColorStop(0.6, '#e8a27a'); sky.addColorStop(1, '#f6d9a8')
  ctx.fillStyle = sky; ctx.fillRect(x, y, w, h)
  for (const [colour, top, wave] of [['#7a4a6a', 0.55, 40], ['#3f2f52', 0.72, 28]]) { ctx.fillStyle = colour; ctx.beginPath(); ctx.moveTo(x, y + h); for (let at = 0; at <= w; at += 8) ctx.lineTo(x + at, y + h * top + Math.sin(at / wave) * h * 0.07); ctx.lineTo(x + w, y + h); ctx.fill() }
}
const halves = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#0c0c0c'; ctx.beginPath(); ctx.moveTo(x + w, y); ctx.lineTo(x + w * 0.55, y)
  for (let at = 0; at <= h; at += 14) ctx.lineTo(x + w * 0.5 + next() * 34 + Math.sin(at / 40) * 22, y + at)
  ctx.lineTo(x + w, y + h); ctx.fill()
}
const speed = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#111'
  for (let at = 0; at < h; at += 3 + next() * 9) ctx.fillRect(x, Math.round(y + at), w, 1 + Math.round(next() * 1.6))
}
const hair = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#101010'; ctx.fillRect(x, y, w, h)
  for (let at = -40; at < w + 40; at += 9) { ctx.strokeStyle = `rgba(255,255,255,${0.25 + next() * 0.6})`; ctx.lineWidth = 0.8 + next() * 1.6; ctx.beginPath(); ctx.moveTo(x + at, y - 4); ctx.bezierCurveTo(x + at + 40, y + h * 0.3, x + at - 34, y + h * 0.65, x + at + 26 + next() * 10, y + h + 4); ctx.stroke() }
}
const leaves = (ctx, x, y, w, h, next) => {
  ctx.fillStyle = '#2c5b33'; ctx.fillRect(x, y, w, h)
  for (let one = 0; one < w * h / 90; one++) { ctx.fillStyle = `hsl(${95 + next() * 45} ${35 + next() * 25}% ${22 + next() * 32}%)`; ctx.beginPath(); ctx.ellipse(x + next() * w, y + next() * h, 5 + next() * 8, 2.5 + next() * 3, next() * 3.1, 0, 7); ctx.fill() }
}
const face = (ctx, x, y, w, h) => {
  ctx.fillStyle = '#9cc4e8'; ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#f7d9c4'; ctx.strokeStyle = '#2a1a18'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(x + w * 0.16, y); ctx.bezierCurveTo(x + w * 0.14, y + h * 0.7, x + w * 0.38, y + h * 0.95, x + w * 0.5, y + h * 0.97); ctx.bezierCurveTo(x + w * 0.62, y + h * 0.95, x + w * 0.86, y + h * 0.7, x + w * 0.84, y); ctx.fill(); ctx.stroke()
  for (const side of [0.33, 0.67]) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(x + w * side, y + h * 0.2, w * 0.09, h * 0.05, 0, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#3a2418'; ctx.beginPath(); ctx.arc(x + w * side, y + h * 0.2, h * 0.04, 0, 7); ctx.fill() }
  ctx.beginPath(); ctx.moveTo(x + w * 0.42, y + h * 0.87); ctx.quadraticCurveTo(x + w * 0.5, y + h * 0.9, x + w * 0.58, y + h * 0.87); ctx.stroke()
}
const plain = (colour) => (ctx, x, y, w, h) => { ctx.fillStyle = colour; ctx.fillRect(x, y, w, h) }

/* ---------- bubbles ---------- */
const round = (rx, ry) => (ctx, x, y) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7) }
const spiky = (rx, ry, spikes) => (ctx, x, y) => {
  ctx.beginPath()
  for (let at = 0; at < spikes * 2; at++) { const angle = at / spikes * Math.PI, far = at % 2 ? 0.8 : 1.12; ctx.lineTo(x + Math.cos(angle) * rx * far, y + Math.sin(angle) * ry * far) }
  ctx.closePath()
}
const cloud = (rx, ry, lobes) => (ctx, x, y) => {
  ctx.beginPath()
  for (let at = 0; at < lobes; at++) {
    const [a, b] = [at, at + 1].map((one) => one / lobes * Math.PI * 2), middle = (a + b) / 2
    if (!at) ctx.moveTo(x + Math.cos(a) * rx, y + Math.sin(a) * ry)
    ctx.quadraticCurveTo(x + Math.cos(middle) * rx * 1.28, y + Math.sin(middle) * ry * 1.28, x + Math.cos(b) * rx, y + Math.sin(b) * ry)
  }
  ctx.closePath()
}
const square = (rx, ry) => (ctx, x, y) => { ctx.beginPath(); ctx.rect(x - rx, y - ry, rx * 2, ry * 2) }
const twins = (rx, ry) => (ctx, x, y) => { ctx.beginPath(); ctx.ellipse(x - rx * 0.55, y - ry * 0.35, rx * 0.62, ry * 0.6, 0, 0.75, 5.95); ctx.ellipse(x + rx * 0.5, y + ry * 0.35, rx * 0.62, ry * 0.6, 0, 3.85, 9.1); ctx.closePath() }

const FONT = '"Comic Sans MS", "Segoe UI", sans-serif'

/**
 * The places of a page. `off`: by how much the box of the translator is wrong, on its four sides. `ink`: the letters, `rim` or `glow`: round them.
 * `over`: something drawn on top of the bubble. `says`: more lettering in the same place, as [words, arabic, x, y].
 */
const PAPER = [
  { name: 'box too narrow', ground: dots, bubble: round(150, 118), words: ['THE OLD LAMP', 'ON THE BRIDGE', 'STILL BURNS IN', 'THE MORNING'], arabic: 'المصباح القديم على الجسر ما زال مضاءً في الصباح', size: 26, off: [44, 0, 0, 0] },
  { name: 'box over the outline', ground: hatching, bubble: cloud(130, 100, 9), words: ['ROW FASTER,', 'CAPTAIN!'], arabic: 'جدّف أسرع أيها القبطان!', size: 28, off: [-26, -34, -40, -46] },
  { name: 'letters on the outline', ground: hatching, bubble: spiky(52, 96, 9), words: ['PUFF'], arabic: 'أوف', size: 38, off: [0, 0, 0, 0] },
  { name: 'a tiny bubble', ground: bricks, bubble: round(34, 24), words: ['TAP'], arabic: 'طق', size: 20, off: [0, 0, 0, 0] },
  { name: 'dots', ground: dots, bubble: round(40, 84), words: ['.', '.', '.', '.', '.'], arabic: '……', size: 30, line: 0.55, off: [0, 0, 0, 0], stays: true },
  { name: 'a drawing before the bubble', ground: bricks, bubble: round(140, 110), words: ['THE ROPE IS', 'TOO SHORT', 'FOR US ALL!'], arabic: 'الحبل أقصر من أن يكفينا كلنا!', size: 28, off: [-8, -8, -52, -34], over: (ctx, x, y) => { ctx.fillStyle = '#222'; ctx.beginPath(); ctx.moveTo(x + 40, y + 130); ctx.lineTo(x + 100, y + 44); ctx.lineTo(x + 175, y + 40); ctx.lineTo(x + 190, y + 130); ctx.fill() } },
  { name: 'letters over hatching', ground: hatching, words: ['I HEARD', 'A VOICE THAT', 'CAME FROM THE', 'WATERFALL...'], arabic: 'سمعت صوتًا يأتي من خلف الشلال البعيد…', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters over bricks', ground: bricks, words: ['EVERY WALL', 'OF THIS TOWN', 'KEEPS A SECRET', 'OF ITS OWN.'], arabic: 'كل جدار في هذه البلدة يخفي سرًا.', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters over light and dark', ground: halves, words: ['THE SHADOW', 'ON THE HILL', 'WAS TALLER', 'THAN THE TREES'], arabic: 'كان الظل على التلة أطول من الأشجار', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'white letters on black', ground: plain('#0a0a0a'), words: ['CHAPTER TWO', 'THE LAST LAMP'], arabic: 'الفصل الثاني: المصباح الأخير', size: 34, ink: '#fff', off: [0, 0, 0, 0] },
  { name: 'a loud cry', ground: hatching, bubble: spiky(150, 118, 13), words: ['LUNA!'], arabic: 'لونا!', size: 86, off: [0, 0, 0, 0] },
  { name: 'two bubbles in one', ground: dots, bubble: twins(160, 112), words: ['ONE', 'LANTERN'], shift: [-84, -40], arabic: 'فانوس واحد', size: 24, off: [0, 0, 0, 0], says: [[['FOR EVERY', 'PROMISE'], 'لكل وعد', 78, 40]] }
]
const COLOUR = [
  { name: 'a bubble with a run of colour', ground: hills, bubble: round(150, 104), fill: ['#fff3c9', '#ffc7dd'], words: ['WHO TURNED', 'THE LIGHT ON?'], arabic: 'من أشعل الضوء؟', size: 27, ink: '#402040', off: [0, 0, 0, 0] },
  { name: 'a dark caption', ground: hills, bubble: square(150, 60), fill: ['#1d2b4a', '#34507e'], words: ['TEN YEARS LATER,', 'IN THE SAME TOWN'], arabic: 'بعد عشر سنين، في المدينة نفسها', size: 26, ink: '#fff', off: [0, 0, 0, 0] },
  { name: 'a bubble one can look through', ground: hills, bubble: round(150, 104), fill: ['rgba(255,255,255,.72)', 'rgba(255,255,255,.72)'], words: ['THE SEA WAS', 'QUIET TODAY'], arabic: 'كان البحر هادئًا اليوم', size: 28, off: [0, 0, 0, 0] },
  { name: 'letters over a coloured drawing', ground: hills, words: ['NOBODY CAME', 'BACK FROM', 'THE HILLS'], arabic: 'لم يعد أحد من التلال', size: 32, ink: '#fff', rim: '#151020', off: [2, 2, 2, 2] },
  { name: 'red letters', ground: hills, bubble: spiky(140, 100, 12), words: ['GET OUT!'], arabic: 'اخرج!', size: 40, ink: '#c01525', off: [0, 0, 0, 0] },
  { name: 'dark letters over a coloured drawing', ground: hills, words: ['IT IS ONLY', 'THE WIND.'], arabic: 'إنها الريح فقط.', size: 32, ink: '#181018', rim: '#fff', off: [30, 2, 2, 2] },
  { name: 'a bubble from dark to light', ground: hills, bubble: round(160, 112), fill: ['#14284e', '#c65f8e'], words: ['EVERY NIGHT', 'IN THE TOWN', 'IT IS THE SAME'], arabic: 'في كل ليلة في المدينة يتكرر الأمر نفسه', size: 28, ink: '#fff', off: [0, 0, 0, 0] },
  { name: 'letters that glow over a drawing', ground: hills, words: ['DO NOT', 'LOOK BACK'], arabic: 'لا تنظر إلى الوراء', size: 34, ink: '#fff', glow: '#7a1030', off: [2, 2, 2, 2] }
]
/** Drawings of other kinds, each with letters straight on it. */
const DRAWN = [
  { name: 'letters over speed lines', ground: speed, words: ['HE RAN FASTER', 'THAN THE RAIN'], arabic: 'ركض أسرع من المطر', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters over hair', ground: hair, words: ['SHE NEVER', 'TURNED AROUND'], arabic: 'لم تلتفت قط', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters over screentone', ground: dots, words: ['THE HARBOUR', 'WAS EMPTY'], arabic: 'كان الميناء خاليًا', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters over leaves', ground: leaves, words: ['SOMETHING', 'MOVED THERE'], arabic: 'شيء ما تحرك هناك', size: 30, ink: '#fff', rim: '#10200f', off: [2, 2, 2, 2] },
  { name: 'letters over a face', ground: face, words: ['WHY DID', 'YOU SMILE?'], arabic: 'لماذا ابتسمت؟', size: 28, rim: '#fff', off: [2, 2, 2, 2] },
  { name: 'letters on one light colour', ground: plain('#cfe3d2'), words: ['THE NEXT', 'MORNING'], arabic: 'في الصباح التالي', size: 30, rim: '#fff', off: [2, 2, 2, 2] }
]

/** One place on a page: draws it, with or without its old letters, and says what a translator gives for it. */
function draw(ctx, place, [x, y, w, h], letters, next) {
  const { ground, bubble, fill = ['#fff', '#fff'], words, arabic, size, line = 1.16, ink = '#111', rim, glow, off, over, shift = [0, 0], says = [], stays } = place
  ctx.save()
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip()
  ground(ctx, x, y, w, h, next)
  const mx = x + w / 2, my = y + h / 2
  if (bubble) {
    const run = ctx.createLinearGradient(mx, y, mx, y + h)
    fill.forEach((colour, at) => run.addColorStop(at, colour))
    bubble(ctx, mx, my)
    ctx.fillStyle = run; ctx.fill()
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3.4; ctx.stroke()
  }
  over?.(ctx, mx, my)
  const lines = []
  for (const [text, translated, dx, dy] of [[words, arabic, ...shift], ...says]) {
    ctx.font = `bold ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'
    const box = [Infinity, Infinity, -Infinity, -Infinity]
    text.forEach((row, at) => {
      const px = mx + dx, py = my + dy + (at - (text.length - 1) / 2) * size * line + size * 0.35, seen = ctx.measureText(row)
      box[0] = Math.min(box[0], px - seen.actualBoundingBoxLeft); box[1] = Math.min(box[1], py - seen.actualBoundingBoxAscent)
      box[2] = Math.max(box[2], px + seen.actualBoundingBoxRight); box[3] = Math.max(box[3], py + seen.actualBoundingBoxDescent)
      if (!letters) return
      if (rim) { ctx.strokeStyle = rim; ctx.lineWidth = 8; ctx.strokeText(row, px, py) }
      ctx.fillStyle = ink; ctx.shadowColor = glow ?? 'transparent'; ctx.shadowBlur = glow ? 14 : 0
      ctx.fillText(row, px, py)
      ctx.shadowBlur = 0
    })
    lines.push({ name: place.name, text: translated, stays, box: [box[0] + off[0], box[1] + off[1], box[2] - off[2], box[3] - off[3]] })
  }
  ctx.restore()
  return lines
}

/** A page of places, `across` beside each other; a strip has one under the other, with much paper between. */
function pageOf(places, width, height, across, seed) {
  const pages = [true, false].map((letters) => {
    const canvas = canvasOf(width, height), ctx = canvas.getContext('2d'), next = chance(seed), rows = Math.ceil(places.length / across), w = width / across, h = height / rows, high = Math.min(h - 14, w * 0.92)
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height)
    const lines = places.flatMap((place, at) => draw(ctx, place, [(at % across) * w + 7, Math.floor(at / across) * h + (h - high) / 2, w - 14, high], letters, next))
    return { canvas, lines: lines.map((line) => ({ ...line, box: line.box.map((part, side) => part / (side % 2 ? height : width)) })) }
  })
  return { picture: pages[0].canvas, truth: pages[1].canvas, lines: pages[0].lines }
}

export const madeUpPages = () => [
  { page: 'paper', ...pageOf(PAPER, 1100, 1600, 3, 5) },
  { page: 'colour', ...pageOf(COLOUR, 1000, 1600, 2, 7) },
  { page: 'drawn', ...pageOf(DRAWN, 1000, 1400, 2, 11) },
  { page: 'strip', ...pageOf([...COLOUR, PAPER[0], PAPER[6], PAPER[8], PAPER[10]], 760, 11_000, 1, 9) }
]
