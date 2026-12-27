/** Letters one page with the app's own code and judges it. Runs in the hidden window of main.cjs; measure.mjs says which copy of the app `app/` is. */
import 'app/assets/lettering/fonts.css'
import { drawPatches, makeOverlay } from 'app/translate/overlay'
import { openPage } from 'app/translate/page-image'
import { pageUnit } from 'app/translate/fit'
import { distances, judgeLine } from './judge.mjs'
import { madeUpPages } from './places.mjs'

/** Every word that is written on a canvas is written down as well; while `silent`, only that. */
let written = [], silent = false
/** Where words got a rim: over a drawing, or over the edge of a bubble that is too small. */
const rimmed = new WeakSet()
for (const name of ['fillText', 'strokeText']) {
  const real = CanvasRenderingContext2D.prototype[name]
  CanvasRenderingContext2D.prototype[name] = function (text, x, y, ...rest) {
    if (name === 'fillText') written.push({ canvas: this.canvas, text, font: this.font, x, y, transform: this.getTransform(), box: this.measureText(text) })
    else rimmed.add(this.canvas)
    if (!silent) real.call(this, text, x, y, ...rest)
  }
}

const canvasOf = (width, height) => { const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; return canvas }
/** A word can go on in the next row, so spaces do not count. */
/** English is lettered in capitals, and a long word can be parted with a hyphen. */
const flat = (text) => text.replace(/\s/g, '').replace(/-/g, '').toLowerCase()
const sizeOf = (font) => Number(/([\d.]+)px/.exec(font)[1])
const dataOf = (canvas) => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height)

/** Where the words of a patch stand on the page, how large they are, and how much of them its canvas cuts off. */
function wordsOf(patches, width) {
  return patches.map((patch) => {
    const scale = patch.width * width / patch.canvas.width
    const parts = written.filter(({ canvas }) => canvas === patch.canvas).map(({ text, font, x, y, transform, box }) => {
      const at = transform.transformPoint({ x, y }), grown = transform.a
      const l = at.x - box.actualBoundingBoxLeft * grown, r = at.x + box.actualBoundingBoxRight * grown, t = at.y - box.actualBoundingBoxAscent * grown, b = at.y + box.actualBoundingBoxDescent * grown
      const lost = Math.max(0, -l, r - patch.canvas.width, -t, b - patch.canvas.height)
      return { text, font, size: sizeOf(font) * grown * scale, x: at.x * scale + patch.left * width, y: at.y * scale, lost: lost * scale, wide: (r - l) * scale }
    })
    return { patch, parts }
  })
}

/** The words alone, as large as on the page: how many of their dots lie on ink that is still there, and how near the next of it is, as a share of their size. */
function besideWords(parts, top, now, colour, width, height) {
  const { size } = parts[0], l = Math.max(0, Math.floor(Math.min(...parts.map(({ x, wide }) => x - wide / 2)) - size)), r = Math.min(width, Math.ceil(Math.max(...parts.map(({ x, wide }) => x + wide / 2)) + size))
  const high = parts[0].size * 1.6, t = Math.max(0, Math.floor(parts[0].y + top - high)), b = Math.min(height, Math.ceil(parts.at(-1).y + top + high))
  if (r <= l || b <= t) return {}
  const alone = canvasOf(r - l, b - t).getContext('2d', { willReadFrequently: true })
  alone.direction = 'rtl'; alone.textAlign = 'center'; alone.textBaseline = 'middle'
  for (const part of parts) { alone.font = part.font.replace(/[\d.]+px/, `${part.size}px`); alone.fillText(part.text, part.x - l, part.y + top - t); written.pop() }
  const mask = alone.getImageData(0, 0, r - l, b - t).data, isWord = (at) => mask[at * 4 + 3] >= 128, far = distances(isWord, r - l, b - t, Math.ceil(size))
  let over = 0, dots = 0, near = Math.ceil(size)
  for (let y = t, one = 0; y < b; y++) for (let x = l; x < r; x++, one++) {
    const at = (y * width + x) * 4, isInk = [0, 1, 2].some((part) => Math.abs(now.data[at + part] - colour[part]) > 66)
    if (isWord(one)) dots++
    if (isInk) { near = Math.min(near, far[one]); if (isWord(one)) over++ }
  }
  return dots ? { over: Number((over / dots).toFixed(3)), near: Number((near / size).toFixed(2)) } : {}
}

/** How far the cleaned page is from the true one in and around a box, in steps of grey from 0 to 255: the mean, and how much of the box is quite wrong. */
function fromTruth(now, real, [l, t, r, b], width, height) {
  let sum = 0, wrong = 0, count = 0
  for (let y = Math.max(0, t - 14); y < Math.min(height, b + 14); y++) for (let x = Math.max(0, l - 14); x < Math.min(width, r + 14); x++) {
    const at = (y * width + x) * 4, off = Math.max(...[0, 1, 2].map((part) => Math.abs(now.data[at + part] - real.data[at + part])))
    sum += off
    if (off > 66) wrong++
    count++
  }
  return { off: Number((sum / count).toFixed(1)), wrong: Number((wrong / count).toFixed(3)) }
}

/** `page`: its number in the chapter. The first ones can be covers, and their titles stay. */
async function measure({ picture, page = 9, lines, lettering, truth }) {
  const reader = { sourceUrl: 'x', pageCount: page, webImages: Array(page).fill(picture) }
  const open = await openPage(reader, page), { width, height } = open, unit = pageUnit(width, height), before = open.part(0, height)
  open.close()
  const laid = (patches) => { const canvas = canvasOf(width, height), ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(before, 0, 0); drawPatches(ctx, patches, 0, 0, width, height); return canvas }
  written = []; silent = true
  const bare = await makeOverlay(reader, page, lines, lettering), clean = laid(bare)
  written = []; silent = false
  const from = performance.now(), patches = await makeOverlay(reader, page, lines, lettering), ms = Math.round(performance.now() - from), done = laid(patches)
  const placed = wordsOf(patches, width).map((one) => ({ ...one, top: one.patch.top * height })), was = dataOf(before), now = dataOf(clean)
  let real = null
  if (truth) { const canvas = canvasOf(width, height); canvas.getContext('2d', { willReadFrequently: true }).drawImage(truth, 0, 0, width, height); real = dataOf(canvas) }

  /** Which pixels of the page a patch covers, without its words. */
  const patchOf = (patch) => {
    const l = Math.round(patch.left * width), t = Math.round(patch.top * height), w = Math.round(patch.width * width), h = Math.round(patch.height * height), small = canvasOf(w, h)
    small.getContext('2d').drawImage(bare[patches.indexOf(patch)].canvas, 0, 0, w, h)
    const { data } = dataOf(small)
    return (at) => { const x = at % width - l, y = Math.floor(at / width) - t; return x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 127 }
  }
  const boxes = lines.map(({ box }) => [Math.max(0, Math.floor(box[0] * width)), Math.max(0, Math.floor(box[1] * height)), Math.min(width, Math.ceil(box[2] * width)), Math.min(height, Math.ceil(box[3] * height))])
  const free = new Set(placed)
  /** The page is another one there than it was. */
  const isTouched = ([l, t, r, b]) => { for (let y = t; y < b; y++) for (let x = l * 4 + y * width * 4; x < (y * width + r) * 4; x++) if (was.data[x] !== now.data[x]) return true; return false }
  const facts = lines.map(({ text, name, stays }, index) => {
    const box = boxes[index], middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
    const away = ({ patch }) => Math.hypot((patch.left + patch.width / 2) * width - middle[0], (patch.top + patch.height / 2) * height - middle[1])
    const own = [...free].filter(({ parts }) => flat(parts.map((part) => part.text).join('')) === flat(text)).sort((a, b) => away(a) - away(b))[0]
    if (own) free.delete(own)
    const fact = { index, name, text, box, ...judgeLine({ before: was, clean: now, unit, box, others: boxes.filter((_, other) => other !== index), mine: own ? patchOf(own.patch) : () => false }), ...(real ? fromTruth(now, stays ? was : real, box, width, height) : {}) }
    // Dots stay as they were, and so does a title on the drawing of a first page.
    if (!own) return { ...fact, [/^[.…!\s]+$/.test(text) || isTouched(box) === false ? 'kept' : 'missing']: true }
    const { parts, top } = own, xs = parts.map(({ x }) => x), ys = parts.map(({ y }) => y + top)
    return {
      ...fact, size: Number((parts[0].size / unit).toFixed(1)), rows: parts.map((part) => part.text), lost: Number(Math.max(...parts.map(({ lost }) => lost / unit)).toFixed(1)),
      over: 0, ...besideWords(parts, top, now, fact.colour, width, height), rim: rimmed.has(own.patch.canvas),
      away: [(Math.min(...xs) + Math.max(...xs)) / 2 - middle[0], (ys[0] + ys.at(-1)) / 2 - middle[1]].map((part, side) => Number((part / (side ? height : width)).toFixed(3)))
    }
  })
  /** Side by side: as it came, without its old letters, and finished. */
  const look = canvasOf(width * 3, height), ctx = look.getContext('2d')
  for (const [index, one] of [before, clean, done].entries()) ctx.drawImage(one, index * width, 0)
  return { width, height, unit, ms, lines: facts, look: look.toDataURL('image/jpeg', 0.94) }
}

let pages
/** A page from outside, by its address, or one of the made-up ones, by its number. */
window.measure = async ({ picture, page, madeUp, lines, lettering }) => {
  if (madeUp === undefined) return measure({ picture, page, lines, lettering })
  pages ??= madeUpPages()
  const made = pages[madeUp]
  return measure({ picture: made.picture.toDataURL('image/png'), lines: made.lines, lettering, truth: made.truth })
}
window.madeUp = () => (pages ??= madeUpPages()).map(({ page }) => page)
