/**
 * A made-up chapter whose bubbles are known: where their words stand, what a translator made of them, and what they become when they are mended.
 * There is an ordinary one, a tiny one, one at the edge of the page, two that touch each other and were read as one, and one whose box lies beside its words.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { DOTS, INK, SCENES, chance, line } from './made-up-works.mjs'

export const W = 1000, H = 1440
const PANELS = [
  [['lanterns', 21, [[40, 40], [960, 40], [960, 560], [40, 620]]], ['eyes', 4, [[502, 620], [960, 590], [960, 1400], [462, 1400]]], ['town', 12, [[40, 650], [470, 622], [430, 1400], [40, 1400]]]],
  [['rush', 9, [[552, 40], [960, 40], [960, 700], [502, 700]]], ['road', 33, [[40, 40], [520, 40], [470, 700], [40, 700]]], ['harbour', 8, [[40, 732], [960, 732], [960, 1400], [40, 1400]]]],
  [['town', 5, [[40, 40], [960, 40], [960, 700], [40, 660]]], ['road', 14, [[40, 692], [960, 732], [960, 1400], [40, 1400]]]],
  [['harbour', 3, [[40, 40], [960, 40], [960, 1400], [40, 1400]]]],
  [['eyes', 9, [[40, 40], [960, 40], [960, 640], [40, 700]]], ['lanterns', 2, [[40, 732], [960, 672], [960, 1400], [40, 1400]]]],
  [['road', 7, [[40, 40], [960, 40], [960, 1400], [40, 1400]]]]
]
/** `by` moves the box of the first translation away from the words, as shares of it. */
const SAID = [
  [
    { id: 'here', x: 610, y: 190, rx: 172, ry: 78, tip: [700, 325], en: ['They are all', 'here for you.'], ar: 'الجميع هنا من أجلك.' },
    { id: 'slept', x: 268, y: 780, rx: 168, ry: 92, tip: [340, 930], en: ['I have not', 'slept at all.'], ar: 'لم يغمض لي جفن.' }
  ],
  [
    { id: 'forget', x: 735, y: 158, rx: 176, ry: 82, tip: [722, 325], en: ['And if I forget', 'the words?'], ar: 'وماذا لو نسيت الكلام؟' },
    { id: 'small', x: 888, y: 588, rx: 50, ry: 30, tip: [838, 560], en: ['Shoot!'], size: 17, ar: 'أطلق!' },
    { id: 'main', x: 684, y: 886, rx: 170, ry: 88, tip: [752, 1030], en: ['Break a leg', 'tonight, kid!'], ar: 'اكسر ساقًا الليلة يا فتى!' },
    { id: 'edge', x: 62, y: 1292, rx: 112, ry: 74, tip: [196, 1205], tx: 78, en: ['Cut it', 'out!'], ar: 'اقطعها خارجًا!' }
  ],
  [
    { id: 'first', x: 330, y: 180, rx: 180, ry: 84, tip: [250, 330], en: ['Where is', 'the captain?'], ar: 'أين القبطان إنه على السطح مع الرجال', with: 'second' },
    { id: 'second', x: 640, y: 262, rx: 178, ry: 82, tip: [720, 420], en: ['Up on deck', 'with the men.'] },
    { id: 'white', x: 520, y: 900, rx: 190, ry: 90, tip: [430, 1060], en: ['The storm will', 'be here by noon.'], ar: 'العاصفة ستصل ظهرا.', by: [0.62, 0.78, 0.3, 0.75] }
  ],
  [{ id: 'light', x: 640, y: 180, rx: 178, ry: 82, tip: [560, 330], en: ['The light is', 'out again.'], ar: 'انطفأ النور مرة أخرى.' }],
  [{ id: 'who', x: 500, y: 840, rx: 170, ry: 82, tip: [420, 990], en: ['Who is there?'], ar: 'من هناك؟' }],
  [{ id: 'end', x: 500, y: 180, rx: 170, ry: 82, tip: [560, 330], en: ['Good night.'], ar: 'ليلة سعيدة.' }]
]

/** Rounder than a box and fuller than an ellipse, as balloons are drawn. */
function hull({ x, y, rx, ry }) {
  const at = (turn) => { const c = Math.cos(turn), s = Math.sin(turn), p = 2 / 2.35; return [x + rx * Math.sign(c) * Math.abs(c) ** p, y + ry * Math.sign(s) * Math.abs(s) ** p] }
  return `${line(Array.from({ length: 90 }, (_, i) => at(i / 90 * Math.PI * 2)))}Z`
}
function balloon(one) {
  const { id, x, y, rx, ry, tip, en, size = 27 } = one, small = rx < 80, wide = small ? 3 : 4
  const turn = Math.atan2((tip[1] - y) / ry, (tip[0] - x) / rx), foot = (by) => [x + rx * 0.93 * Math.cos(turn + by), y + ry * 0.93 * Math.sin(turn + by)]
  const a = foot(small ? 0.22 : 0.13), b = foot(small ? -0.22 : -0.13), mid = (p) => [(p[0] + tip[0]) / 2 + 8, (p[1] + tip[1]) / 2]
  return `<path d="${hull(one)}" fill="#fff" stroke="#111" stroke-width="${wide}"/><path d="M${a}Q${mid(a)} ${tip}Q${mid(b)} ${b}" fill="#fff" stroke="#111" stroke-width="${wide}" stroke-linejoin="round"/>
    <g id="words-${id}">${en.map((text, i) => `<text x="${one.tx ?? x}" y="${y + size * 0.34 + (i - (en.length - 1) / 2) * size * 1.2}" text-anchor="middle" font-family="Segoe UI Black, Arial Black, sans-serif" font-weight="900" font-size="${size}" fill="#111">${text}</text>`).join('')}</g>`
}
const panel = ([scene, seed, corners], index) => {
  const xs = corners.map(([x]) => x), ys = corners.map(([, y]) => y), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y
  return `<clipPath id="p${index}"><path d="${line(corners)}Z"/></clipPath><g clip-path="url(#p${index})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/><g transform="translate(${x} ${y})">${SCENES[scene](w, h, INK, chance(seed))}</g></g><path d="${line(corners)}Z" fill="none" stroke="#111" stroke-width="7"/>`
}

/**
 * Draws the pages: as files of their own into `folder`, and with `strip` all of them under each other as one long picture into that one. Answers with the
 * place of the words of every bubble ({ page, box }, as shares of the page) and what the first translation says, page by page, for tests/fixtures/fake-claude.mjs.
 */
export async function drawPages(folder, strip) {
  mkdirSync(folder, { recursive: true })
  const places = {}, items = []
  const browser = await chromium.launch({ channel: 'msedge' })
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } }), drawn = SAID.map((said, at) => `${DOTS}<rect width="${W}" height="${H}" fill="#fff"/>${PANELS[at].map(panel).join('')}${said.map(balloon).join('')}`)
    const show = (inner, height) => page.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">${inner}</svg>`)
    for (const [at, said] of SAID.entries()) {
      await show(drawn[at], H)
      for (const { id } of said) {
        const { x, y, width, height } = await page.evaluate((id) => { const { x, y, width, height } = document.getElementById(`words-${id}`).getBBox(); return { x, y, width, height } }, id)
        // The box of a line of text is taller than its letters.
        places[id] = { page: at + 1, box: [Math.max(0, x / W), (y + height * 0.12) / H, (x + width) / W, (y + height * 0.9) / H] }
      }
      items.push(said.filter(({ ar }) => ar).map(({ id, ar, en, by, with: other }) => {
        const [l, t, r, b] = places[id].box, two = other && places[other].box
        const box = two ? [Math.min(l, two[0]), Math.min(t, two[1]), Math.max(r, two[2]), Math.max(b, two[3])] : by ? [l + by[0] * (r - l), t + by[1] * (b - t), r + by[2] * (r - l), b + by[3] * (b - t)] : [l, t, r, b]
        return { box, arabic: ar, english: en.join(' ') }
      }))
      writeFileSync(join(folder, `${String(at + 1).padStart(2, '0')}.png`), await page.screenshot({ type: 'png' }))
    }
    if (strip) {
      mkdirSync(strip, { recursive: true })
      // Names inside a drawing are its own only while it stands alone.
      await show(drawn.map((inner, at) => `<g transform="translate(0 ${at * H})">${inner.replace(/(id="|url\(#)p(\d)/g, `$1s${at}p$2`)}</g>`).join(''), H * SAID.length)
      writeFileSync(join(strip, '01.png'), await page.screenshot({ type: 'png', fullPage: true }))
    }
  } finally {
    await browser.close()
  }
  return { places, items }
}

/** A place on a page as one in the long picture. */
export const inStrip = ({ page, box: [l, t, r, b] }) => { const part = 1 / SAID.length; return { page: 1, box: [l, (page - 1 + t) * part, r, (page - 1 + b) * part] } }
/** The place of some words, as shares of the box of the line that is bad: that is how the stand-in for the translator is told. */
export const from = ([l, t, r, b], [x, y, right, bottom]) => [(l - x) / (right - x), (t - y) / (bottom - y), (r - x) / (right - x), (b - y) / (bottom - y)]
