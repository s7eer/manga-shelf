// Fetches the fonts translated bubbles can be lettered in, once, from Google Fonts (all under the open
// OFL licence), and writes the stylesheet that declares them. The files are kept in the repository, so
// the app never needs the network for them. Run again only to add a font.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const OUT = resolve(import.meta.dirname, '../src/renderer/src/assets/lettering')
const FAMILIES = [['Baloo Bhaijaan 2', '600'], ['Playpen Sans Arabic', '500'], ['Vazirmatn', '500'], ['IBM Plex Sans Arabic', '500']]
const headers = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36' }

mkdirSync(OUT, { recursive: true })
let css = '/* Written by scripts/fetch-lettering-fonts.mjs. A font is only read when it is used. All under the SIL Open Font License 1.1. */\n'
for (const [family, weight] of FAMILIES) {
  const sheet = await (await fetch(`https://fonts.googleapis.com/css2?family=${family.replaceAll(' ', '+')}:wght@${weight}`, { headers })).text()
  for (const part of ['arabic', 'latin']) {
    const block = sheet.split('/* ').find((text) => text.startsWith(`${part} */`))
    const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/.exec(block ?? '')?.[1]
    const range = /unicode-range: ([^;]+);/.exec(block ?? '')?.[1]
    if (!url || !range) throw new Error(`No ${part} part for ${family}`)
    const bytes = Buffer.from(await (await fetch(url, { headers })).arrayBuffer())
    if (bytes.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${family} is not a font file`)
    const name = `${family.toLowerCase().replaceAll(' ', '-')}-${part}-${weight}.woff2`
    writeFileSync(resolve(OUT, name), bytes)
    css += `@font-face { font-family: '${family}'; font-weight: ${weight}; font-display: block; src: url('./${name}') format('woff2'); unicode-range: ${range}; }\n`
    console.log(name, bytes.length)
  }
}
writeFileSync(resolve(OUT, 'fonts.css'), css)
