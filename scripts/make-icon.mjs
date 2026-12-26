/**
 * Draws build/icon.png and build/icon.ico out of build/icon.svg, and out of build/icon-small.svg for 24 pixels and less. Run it after a change of either:
 *   node scripts/make-icon.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const build = resolve(import.meta.dirname, '../build'), read = (name) => readFileSync(resolve(build, name), 'utf8')
const [large, small] = [read('icon.svg'), read('icon-small.svg')], SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]
const browser = await chromium.launch({ channel: 'msedge', headless: true }), page = await browser.newPage()
const draw = async (size) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${size <= 24 ? small : large}`)
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
}
writeFileSync(resolve(build, 'icon.png'), await draw(512))
const pictures = []
for (const size of SIZES) pictures.push(await draw(size))
await browser.close()

// An .ico: a head, one entry of 16 bytes for each picture, and then the pictures as PNG.
const head = Buffer.alloc(6 + 16 * SIZES.length)
head.writeUInt16LE(1, 2)
head.writeUInt16LE(SIZES.length, 4)
let at = head.length
SIZES.forEach((size, i) => {
  const entry = 6 + 16 * i
  head.writeUInt8(size % 256, entry)
  head.writeUInt8(size % 256, entry + 1)
  head.writeUInt16LE(1, entry + 4)
  head.writeUInt16LE(32, entry + 6)
  head.writeUInt32LE(pictures[i].length, entry + 8)
  head.writeUInt32LE(at, entry + 12)
  at += pictures[i].length
})
writeFileSync(resolve(build, 'icon.ico'), Buffer.concat([head, ...pictures]))
console.log(`icon.png and icon.ico with ${SIZES.join(', ')} pixels`)
