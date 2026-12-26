// Pages for rotate.mjs: another colour in each corner, a bubble at the top and an arrow that points up, so a picture of one says how it is turned.
import { drawPng } from './fixtures.mjs'

export const W = 600, H = 860
const CORNER = 110
const RED = [214, 48, 40], GREEN = [40, 160, 70], BLUE = [40, 80, 214], YELLOW = [244, 196, 40], PAPER = [226, 224, 218], INK = [30, 30, 34]
/** Where the words of a page stand when it is upright, as shares of it. */
export const WORDS = [0.3, 0.17, 0.7, 0.24]
const inBubble = (x, y) => ((x / W - 0.5) / 0.3) ** 2 + ((y / H - 0.205) / 0.085) ** 2

/** The page as it should be read. */
function upright(x, y) {
  if (y < CORNER && x < CORNER) return RED
  if (y < CORNER && x >= W - CORNER) return GREEN
  if (y >= H - CORNER && x < CORNER) return BLUE
  if (y >= H - CORNER && x >= W - CORNER) return YELLOW
  const bubble = inBubble(x, y)
  if (bubble < 1) {
    const isWord = x > W * WORDS[0] && x < W * WORDS[2] && y > H * WORDS[1] && y < H * WORDS[3] && Math.floor(x / 9) % 3 > 0 && (y - H * WORDS[1]) % 30 < 20
    return isWord || bubble > 0.94 ? INK : [255, 255, 255]
  }
  const head = y > 330 && y < 480 && Math.abs(x - W / 2) < (y - 330) * 0.9, shaft = y >= 480 && y < 700 && Math.abs(x - W / 2) < 45
  return head || shaft ? INK : PAPER
}

const drawn = new Map()
/** The page as it was scanned: turned by so many quarters to the right. */
export function scan(turn = 0) {
  if (!drawn.has(turn)) {
    drawn.set(turn, turn % 2
      ? drawPng(H, W, (x, y) => (turn === 1 ? upright(y, H - 1 - x) : upright(W - 1 - y, x)))
      : drawPng(W, H, (x, y) => (turn ? upright(W - 1 - x, H - 1 - y) : upright(x, y))))
  }
  return drawn.get(turn)
}

/** So many of these pages as a PDF, upside down when `isTurned`. */
export function scannedPdf(count, isTurned) {
  const [w, h, c] = [420, 602, 77], rgb = (colour) => `${colour.map((part) => (part / 255).toFixed(3)).join(' ')} rg`
  const draw = `${isTurned ? `-1 0 0 -1 ${w} ${h} cm ` : ''}${rgb(PAPER)} 0 0 ${w} ${h} re f ${rgb(RED)} 0 ${h - c} ${c} ${c} re f ${rgb(GREEN)} ${w - c} ${h - c} ${c} ${c} re f ${rgb(BLUE)} 0 0 ${c} ${c} re f `
    + `${rgb(YELLOW)} ${w - c} 0 ${c} ${c} re f ${rgb(INK)} 180 110 60 160 re f 120 270 m 300 270 l 210 370 l f`
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, n) => `${3 + n * 2} 0 R`).join(' ')}] /Count ${count} >>`]
  for (let n = 1; n <= count; n++) objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${2 + n * 2} 0 R /Resources << >> >>`, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`)
  let text = '%PDF-1.4\n'
  const at = objects.map((object, index) => { const from = text.length; text += `${index + 1} 0 obj\n${object}\nendobj\n`; return from })
  const table = text.length
  return Buffer.from(`${text}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((from) => `${String(from).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`, 'latin1')
}

/** Corners from the upper left to the lower right, and by how many quarters such a page is turned. */
export const CORNERS = { RGBY: 0, BRYG: 1, YBGR: 2, GYRB: 3 }

/** The corners of a picture (base64). `inset`: how far from the edge they are looked at, as a share of the shorter side. */
export const cornersIn = (app, data, inset = 0.045) => app.evaluate(({ nativeImage }, { data, inset }) => {
  const image = nativeImage.createFromBuffer(Buffer.from(data, 'base64')), { width, height } = image.getSize(), pixels = image.toBitmap(), short = Math.min(width, height)
  const name = (x, y) => {
    const at = (Math.round(y) * width + Math.round(x)) * 4, [b, g, r] = pixels.subarray(at, at + 3)
    return r > 150 && g > 140 && b < 130 ? 'Y' : r > 130 && r > g * 1.6 && r > b * 1.6 ? 'R' : g > 90 && g > r * 1.5 && g > b * 1.4 ? 'G' : b > 130 && b > r * 1.6 ? 'B' : '-'
  }
  const [near, right, foot] = [short * inset, width - 1 - short * inset, height - 1 - short * inset]
  return { corners: name(near, near) + name(right, near) + name(near, foot) + name(right, foot), width, height }
}, { data, inset })

/** The same of a part of the window. */
export async function turnOf(app, target, inset) {
  const { corners, width, height } = await cornersIn(app, (await target.screenshot()).toString('base64'), inset)
  return { turn: CORNERS[corners] ?? null, corners, shape: width / height }
}

/** Hides what a selector finds, or shows it again. The page allows no styles of its own beside those of the app. */
export const hidden = (page, selector, on = true) => page.evaluate(({ selector, on }) => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(on ? `${selector} { visibility: hidden !important }` : '')
  document.adoptedStyleSheets = [sheet]
}, { selector, on })

/** A place on an upright page, where it is once the page is turned. */
export const turned = ([l, t, r, b], turn) => (turn === 1 ? [1 - b, l, 1 - t, r] : turn === 2 ? [1 - r, 1 - b, 1 - l, 1 - t] : turn === 3 ? [t, 1 - r, b, 1 - l] : [l, t, r, b])
