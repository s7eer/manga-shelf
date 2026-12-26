// Takes the pictures of the README, always in the same size: "npm run pictures" builds the app and starts this. The works in them are made up
// (made-up-works.mjs), and no request leaves this computer. The translator is a stand-in that knows what the balloons say; painting over them
// and the Arabic lettering are the app's own work. The pictures go to docs/pictures.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { goHome, launchApp, ROOT } from './harness.mjs'
import { IN_VOLUMES, makeWorks, WORKS } from './made-up-works.mjs'

const DATA = resolve(ROOT, '.tmp/readme-pictures'), OUT = resolve(ROOT, 'docs/pictures')
rmSync(DATA, { recursive: true, force: true })
mkdirSync(DATA, { recursive: true })
mkdirSync(OUT, { recursive: true })
const font = readFileSync(resolve(ROOT, 'node_modules/@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2')).toString('base64')
const words = await makeWorks(join(DATA, 'works'), { font, inVolumes: true })
/** Opened last, so it stands in front on Home. */
const FRONT = 'Harbour Nine'

const answers = join(DATA, 'balloons.json'), standIn = join(DATA, 'stand-in.mjs')
writeFileSync(answers, JSON.stringify(words[FRONT]))
writeFileSync(standIn, `import { readFileSync } from 'node:fs'
if (process.argv[2] === 'auth') { console.log(JSON.stringify({ loggedIn: true })); process.exit(0) }
let input = ''
for await (const chunk of process.stdin) input += chunk
const sizes = JSON.parse(input).message.content.filter((part) => /^Page \\d/.test(part.text ?? '')).map((part) => part.text.match(/(\\d+) x (\\d+)/).slice(1).map(Number))
const said = JSON.parse(readFileSync(${JSON.stringify(answers)}, 'utf8'))
const pages = sizes.map(([w, h], index) => ({ page: index + 1, items: (said[index] ?? []).map(({ box, arabic }) => ({ box: box.map((part, side) => Math.round(part * (side % 2 ? h : w))), arabic })) }))
console.log(JSON.stringify({ type: 'result', is_error: false, structured_output: { names: [], pages } }))
`)
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoImportFolder: join(DATA, 'works'), autoLookupOnline: false, autoUpdate: false, translator: 'claude' }))

const { app, page } = await launchApp({ userData: DATA, env: { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', MANGA_SHELF_MACHINE: '16 32 card', MANGA_SHELF_FAKE_CLAUDE: standIn } })
page.setDefaultTimeout(30_000)
const picture = async (name) => { await page.waitForTimeout(1500); await page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 88 }); console.log(`docs/pictures/${name}.jpg`) }
const drawn = () => page.waitForFunction(() => { const pages = [...document.querySelectorAll('#spread .page-host')]; return pages.length > 0 && pages.every((host) => host.querySelector('canvas, img')) && !document.querySelector('.flip-leaf') })
/** The pictures show a day and a time of their own, not when they were taken. */
const clock = (minutes) => page.clock.setFixedTime(new Date(2027, 0, 2, 18, minutes))
/** The controls of the reader step aside when nothing moves. */
const still = async () => { await page.mouse.move(800, 500); await page.waitForTimeout(3500) }

await clock(0)
await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.unmaximize(); window.setContentSize(1600, 1000) })
await page.waitForFunction((count) => document.querySelectorAll('.series-card').length >= count, WORKS.length + 1)

// Somebody is in the middle of every work: Home lives from that.
const opened = [...WORKS.filter(({ title }) => title !== FRONT), WORKS.find(({ title }) => title === FRONT)]
for (const [index, { title, first }] of opened.entries()) {
  await clock(5 + index * 7)
  await page.locator('.series-card', { hasText: title }).first().click()
  await page.locator(`[data-chapter="${first}"]`).first().click()
  await drawn()
  for (let turn = 0; turn < (title === FRONT ? 3 : 2 + index % 4); turn++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(900); await drawn() }
  if (title === FRONT) {
    await still()
    await picture('reader')
    await page.keyboard.press('t')
    await page.waitForFunction(() => { const layers = [...document.querySelectorAll('#spread .page-translate')]; return layers.length > 0 && layers.every((layer) => layer.dataset.state === 'ready') })
    await still()
    await picture('reader-arabic')
  }
  await goHome(page)
}
await page.waitForSelector('.lead')
await page.evaluate(() => { for (const part of [document.scrollingElement, ...document.querySelectorAll('#root *')]) if (part?.scrollTop) part.scrollTop = 0 })
await page.mouse.move(700, 4)
await picture('home')

// The work in volumes, read as far as the third of them.
await page.locator('.series-card', { hasText: IN_VOLUMES.title }).first().click()
await page.locator('[data-focus-key="volume-3"]').click()
await page.waitForTimeout(800)
await page.locator('[aria-label="More for Chapter 25"]').click()
await page.getByRole('menuitem', { name: /up to here/i }).click()
await page.locator('[data-chapter="26"]').first().click()
await drawn()
for (let turn = 0; turn < 2; turn++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(900); await drawn() }
await page.keyboard.press('Escape')
await page.locator('[data-chapter="26"]').first().waitFor()
await page.locator('[data-testid=notice]').waitFor({ state: 'detached' })
await page.evaluate(() => document.activeElement?.blur())
await page.mouse.move(700, 4)
await picture('shelf')
await app.close()
