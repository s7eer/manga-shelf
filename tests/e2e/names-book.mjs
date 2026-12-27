// The book of names for manga, the same one as for novels: a translation brings a name, the page of the manga shows it, it is
// corrected there, and the pages that were translated before have it corrected as well, with nobody asked again. A story
// that is read as manga and as novel has one book, whichever of its titles a name came with. The sites are those of
// move-sites.mjs, and the translator is a stand-in. Pictures: .tmp/shots/names-*.png.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chooseSite, launchApp, openSiteWork, ROOT, shot, goHome } from './harness.mjs'
import { kept, onOld, onSite, QUAY, SITES, startSites } from './move-sites.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const USER_DATA = resolve(ROOT, '.tmp/names-book')
const LOG = join(USER_DATA, 'asked.jsonl')
/** What the stand-in says from now on. */
const STORY = join(USER_DATA, 'story.json')
/** What it says when one bubble is to be mended. */
const MEND = join(USER_DATA, 'mend.json')
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => from + index)
const at = (chapterKey, page) => ({ chapterKey: String(chapterKey), page, variant: null, updatedAt: Date.now() - 3600_000 })
rmSync(USER_DATA, { recursive: true, force: true })
mkdirSync(USER_DATA, { recursive: true })
const sites = await startSites()
const road = onOld('silver-road'), gate = onOld('copper-gate'), quay = onSite(QUAY, 'novel', 'the-long-way')
writeFileSync(join(USER_DATA, 'library.json'), JSON.stringify({
  version: 1, followed: [], bookmarks: {}, readerPrefs: { mode: 'single', fit: 'height', zoom: 1 },
  series: [
    // Called otherwise here than on its site.
    kept('road', 'My Road', 'hazelwood', road.page, range(1, 30), road.urlOf, { aliases: ['Silver Road'] }),
    kept('way', 'The Long Way', 'custom:third-fake-site.com', quay.page, range(1, 20), quay.urlOf, { aliases: ['silver road'], workKind: { kind: 'novel', from: 'site' } }),
    // Only read once: it stands on no shelf.
    ((series) => ({ ...series, web: { ...series.web, shelved: false } }))(kept('gate', 'البوابة النحاسية', 'hazelwood', gate.page, range(1, 20), gate.urlOf))
  ],
  progress: { road: at(3, 1), gate: at(2, 1) }, read: { road: ['1', '2'] }
}))
writeFileSync(join(USER_DATA, 'sites.json'), JSON.stringify(SITES))
const env = {
  MANGA_SHELF_FAKE_SITE: sites.address, MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_SOURCES_MIN_INTERVAL_MS: '0', MANGA_SHELF_SOURCES_BACKOFF_MS: '0',
  MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), FAKE_CLAUDE_LOG: LOG, FAKE_CLAUDE_LINE: 'أين توكيو؟ قل لتوكيو', FAKE_CLAUDE_STORY: STORY, FAKE_CLAUDE_MEND: MEND, FAKE_CLAUDE_TOP: '0.35', ANTHROPIC_API_KEY: 'must-not-be-used'
}
const asked = () => (existsSync(LOG) ? readFileSync(LOG, 'utf8').trim().split('\n').length : 0)
const errors = []
let app, page
const open = async () => {
  ({ app, page } = await launchApp({ userData: USER_DATA, env }))
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (error) => errors.push(error.message))
}
const workPage = async (title) => { await goHome(page); await page.locator(`.series-card:has-text("${title}")`).click(); await page.waitForSelector('#shelf-title') }
/** Opens a chapter of the site and waits until its pages are there. */
const read = async (title, chapter) => {
  await workPage(title)
  await page.click(`[data-chapter="${chapter}"]`)
  await page.waitForFunction((wanted) => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0 && decodeURIComponent(image.src).includes(`/${wanted}/1.png`)), chapter)
}
/** What stands on the page as lettering, as a number: other words, another number. */
const lettering = async () => {
  await page.waitForFunction(() => document.querySelector('.page-translate[data-page="1"]')?.dataset.state === 'ready' && document.querySelector('.page-translate[data-page="1"] canvas'))
  await page.waitForTimeout(400)
  return page.evaluate(() => [...document.querySelectorAll('.page-translate[data-page="1"] canvas')].map((canvas) => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
    let sum = 0
    for (let index = 0; index < data.length; index += 4) sum = (sum * 31 + data[index] + data[index + 3]) >>> 0
    return sum
  }).join())
}
const names = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=names-book] .novel-name:not(.is-new)')].map((row) => [row.querySelector('bdi').textContent, row.querySelector('input').value].join(' ')))
/** Written, and saved: the list of the main process says it too. */
const correct = async (name, written, work, language = 'ar') => {
  await page.fill(`[data-testid=names-book] input[aria-label="${name} in ${language === 'en' ? 'English' : 'Arabic'}"]`, written)
  await page.keyboard.press('Enter')
  for (let tries = 0; tries < 100 && !(await page.evaluate(([title, lang]) => window.mangaShelf.getWorkNames(title, lang), [work, language])).some((entry) => entry.name === name && entry.written === written); tries++) await page.waitForTimeout(100)
  await page.waitForTimeout(200)
}
/** The lines of a chapter as the window had them when it was done: what somebody saw. */
const keptOf = (line) => readdirSync(join(USER_DATA, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name))
  .map((name) => JSON.parse(readFileSync(join(USER_DATA, 'translations', name), 'utf8'))).filter(({ pages }) => Object.values(pages).flat().some(({ text }) => text.includes(line))).length
/** Turns to the next chapter and translates it. */
const translateNext = async (chapter) => {
  await page.keyboard.press('n')
  await page.waitForFunction((wanted) => [...document.querySelectorAll('.source-reader-image')].some((image) => image.naturalWidth > 0 && decodeURIComponent(image.src).includes(`/${wanted}/1.png`)), chapter)
  await page.click('#translate')
  await page.waitForFunction(() => document.querySelector('#translate')?.getAttribute('aria-pressed') === 'true' && !document.querySelector('#translate-note'), null, { timeout: 60_000 })
}
const saidOn = (chapter, work, language = 'ar') => page.evaluate(async ([language, sourceUrl, title]) => (await window.mangaShelf.loadTranslation({ language, sourceUrl, pageCount: 8 }, title))?.pages[1]?.[0]?.text ?? null, [language, road.urlOf(chapter), work])

await open()
try {
  await workPage('My Road')
  ok(await page.locator('[data-testid=names-book]').count() === 0, 'a manga without a translation shows no book of names')
  await read('My Road', 3)
  await page.click('#translate')
  // Its site is an Arabic one: that is asked once for each work.
  await page.click('#translate-anyway')
  await page.waitForFunction(() => document.querySelector('#translate')?.getAttribute('aria-pressed') === 'true' && !document.querySelector('#translate-note'), null, { timeout: 60_000 })
  const first = await lettering()
  const once = asked()
  ok(once > 0 && await saidOn(3, 'My Road') === 'أين توكيو؟ قل لتوكيو', `chapter 3 is translated: ${await saidOn(3, 'My Road')}`)

  await workPage('My Road')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).join() === 'Tokio توكيو', `the page of the manga shows its names: ${(await names()).join(', ')}`)
  await page.locator('[data-testid=names-book]').scrollIntoViewIfNeeded()
  await page.waitForTimeout(400)
  await shot(page, 'names-manga')
  await correct('Tokio', 'طوكيو', 'My Road')
  ok((await names()).join() === 'Tokio طوكيو', 'and one of them can be corrected there')
  await read('My Road', 3)
  const second = await lettering()
  ok(second !== first && await saidOn(3, 'My Road') === 'أين طوكيو؟ قل لطوكيو', `the page that was translated before has it corrected: ${await saidOn(3, 'My Road')}`)
  ok(asked() === once, 'nobody was asked for that again')
  await shot(page, 'names-page')

  // One bubble of a page of the site is mended, with the name as it is written now.
  writeFileSync(MEND, JSON.stringify({ ms: 300, items: [{ box: [0, 0, 1, 1], arabic: 'وصل توكيو' }] }))
  const layer = await page.locator('.page-translate[data-page="1"]').boundingBox(), mends = () => page.evaluate((sourceUrl) => window.mangaShelf.loadMends({ language: 'ar', sourceUrl, pageCount: 8 }, 'My Road').then(({ shown }) => shown.flatMap(({ lines }) => lines.map(({ text }) => text)).join()), road.urlOf(3))
  await page.mouse.click(layer.x + layer.width / 2, layer.y + layer.height * 0.4, { button: 'right' })
  await page.click('[data-testid=bubble-fix]')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid=notice]')].some((one) => one.textContent.includes('Fixed.')))
  await page.waitForFunction(() => !document.querySelector('.mend-mark'))
  await page.waitForTimeout(300)
  ok(asked() === once + 1 && await mends() === 'وصل طوكيو' && await lettering() !== second, `a bubble of a chapter from a site is mended: ${await mends()}`)
  await shot(page, 'names-mended')
  await page.locator('[data-testid=notice-action]', { hasText: 'Undo' }).last().click()
  await page.waitForTimeout(700)
  ok(await mends() === '' && await lettering() === second, 'and Undo brings the old one back')
  await translateNext(4)
  const { last } = JSON.parse(readFileSync(LOG, 'utf8').trim().split('\n').at(-1))
  ok(/"Tokio":"طوكيو"/.test(last), 'the next chapter is asked for with the name as it was corrected')
  // The stand-in writes it the old way all the same.
  ok(keptOf('أين طوكيو؟ قل لطوكيو') === 1 && await lettering() === second, 'and shows it that way at once, although the answer wrote it the old way')
  writeFileSync(STORY, JSON.stringify({ line: 'أين طوقيو مع كورا؟', names: [{ name: 'TOKIO', arabic: 'طوقيو', gender: 'm' }, { name: 'Cora', arabic: 'كورا', gender: 'f' }] }))
  await translateNext(5)
  ok(keptOf('أين طوكيو مع كورا؟') === 1 && keptOf('طوقيو') === 0, 'an answer that has a spelling of its own for a known name is corrected before it is shown')
  await page.evaluate(() => window.mangaShelf.setWorkName('My Road', 'Cora', null, 'ar'))
  rmSync(STORY)

  // Its novel has another title.
  await workPage('The Long Way')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).join() === 'Tokio طوكيو', `the page of its novel shows the same book: ${(await names()).join(', ')}`)
  await shot(page, 'names-novel')
  await correct('Tokio', 'طوكييو', 'The Long Way')
  await workPage('My Road')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).join() === 'Tokio طوكييو', 'what is corrected there is corrected here')
  ok(await saidOn(3, 'My Road') === 'أين طوكييو؟ قل لطوكييو', 'also in what was translated under the first spelling')
  await page.click('[data-testid=names-book] button:has-text("Add a name")')
  await page.fill('[data-testid=names-book] input[aria-label="Name in the original language"]', 'Azuma')
  await page.fill('[data-testid=names-book] input[aria-label="The name in Arabic"]', 'أزوما')
  await page.click('[data-testid=names-book] button:has-text("Add"):not(:has-text("name"))')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=names-book] .novel-name:not(.is-new)').length === 2)
  ok((await names()).sort().join() === 'Azuma أزوما,Tokio طوكييو', 'a name can be added')

  await app.close()
  await open()
  await workPage('The Long Way')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).sort().join() === 'Azuma أزوما,Tokio طوكييو', 'all of it is still there after a restart')
  await page.click('[data-testid=names-book] button[aria-label="Remove Tokio"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=names-book] .novel-name:not(.is-new)').length === 1)
  await workPage('My Road')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).join() === 'Azuma أزوما', 'a name that is forgotten is forgotten in both')

  // A work that is only read on its site has no other page than the one there.
  await page.evaluate(() => window.mangaShelf.setWorkName('البوابة النحاسية', 'Hatem', 'حاتم', 'ar'))
  await goHome(page)
  await page.click('[data-testid=topbar-browse]')
  await chooseSite(page, 'Hazelwood')
  await openSiteWork(page, 'البوابة النحاسية')
  await page.waitForSelector('[data-testid=names-book]')
  ok((await names()).join() === 'Hatem حاتم', 'a work that stands on no shelf shows its names on its page of the site')
  await page.locator('[data-testid=names-book]').scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await shot(page, 'names-site')

  /* ---------- English ---------- */
  const translationFiles = () => readdirSync(join(USER_DATA, 'translations')).filter((name) => /^[a-f0-9]{40}\.json$/.test(name)).map((name) => [name, readFileSync(join(USER_DATA, 'translations', name), 'utf8')])
  const arabicFiles = translationFiles()
  const arabicNames = await page.evaluate(() => window.mangaShelf.getWorkNames('My Road', 'ar'))
  const arabicWord = await saidOn(3, 'My Road')
  const beforeEnglish = asked()
  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'en' }))
  writeFileSync(STORY, JSON.stringify({ line: 'Where is Tokio? Tell Tokio', names: [{ name: 'Tokio', english: 'Tokio', gender: 'm' }] }))
  await read('My Road', 3)
  await page.evaluate(() => {
    window.__drawn = []
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) { window.__drawn.push({ text: String(text), direction: this.direction }); return fill.call(this, text, x, y, ...rest) }
  })
  await page.click('#translate')
  await page.waitForFunction(() => document.querySelector('#translate')?.getAttribute('aria-pressed') === 'true' && !document.querySelector('#translate-note'), null, { timeout: 60_000 })
  await page.waitForTimeout(300)
  const enDrawn = await page.evaluate(() => window.__drawn)
  ok(enDrawn.some((entry) => entry.direction === 'ltr' && /TOKIO/.test(entry.text) && entry.text === entry.text.toUpperCase()) && enDrawn.filter((entry) => /[A-Za-z]/.test(entry.text)).every((entry) => entry.direction === 'ltr'), `an English chapter is lettered left to right, and drawn in capitals (${enDrawn.map((entry) => entry.text).join('|')})`)
  ok(await saidOn(3, 'My Road', 'en') === 'Where is Tokio? Tell Tokio' && asked() === beforeEnglish + 1, `chapter 3 is translated into English from its site: ${await saidOn(3, 'My Road', 'en')}`)

  await workPage('My Road')
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok((await names()).join() === 'Tokio Tokio', `the English names book shows the English spelling: ${(await names()).join(', ')}`)
  ok((await page.textContent('#names-title')) === 'Names in English' && await page.locator('[data-testid=names-why]').count() === 1, 'under its heading in English, with the line that explains the book')
  await correct('Tokio', 'Tokyo', 'My Road', 'en')
  ok((await names()).join() === 'Tokio Tokyo', 'and an English name is corrected there')
  const arabicNamesAfter = await page.evaluate(() => window.mangaShelf.getWorkNames('My Road', 'ar'))
  ok(JSON.stringify(arabicNamesAfter) === JSON.stringify(arabicNames), `the names of the Arabic book are left alone (${JSON.stringify(arabicNamesAfter)})`)
  await read('My Road', 3)
  await lettering()
  ok(await saidOn(3, 'My Road', 'en') === 'Where is Tokyo? Tell Tokyo' && asked() === beforeEnglish + 1, 'the English chapter that was translated before has it corrected, without asking again')
  await translateNext(4)
  const { last: englishAsked } = JSON.parse(readFileSync(LOG, 'utf8').trim().split('\n').at(-1))
  ok(asked() === beforeEnglish + 2 && /"Tokio":"Tokyo"/.test(englishAsked), 'the next English chapter is asked for with the corrected name')
  ok(await saidOn(4, 'My Road', 'en') === 'Where is Tokyo? Tell Tokyo' && keptOf('Where is Tokyo? Tell Tokyo') === 1, 'and the answer, which writes it the old way, is corrected before it is shown')

  await page.evaluate(() => window.mangaShelf.setTranslatePrefs({ language: 'ar' }))
  await workPage('My Road')
  await page.waitForFunction(() => document.querySelector('#names-title')?.textContent === 'Names in Arabic')
  await page.waitForSelector('[data-testid=names-book] .novel-name')
  ok((await names()).join() === 'Azuma أزوما', 'back in Arabic the book of names is the Arabic one again')
  await read('My Road', 3)
  await lettering()
  ok(await saidOn(3, 'My Road') === arabicWord, `in Arabic the chapter's Arabic translation is there untouched: ${await saidOn(3, 'My Road')}`)
  ok(asked() === beforeEnglish + 2, 'and nothing was asked for')
  ok(arabicFiles.every(([name, text]) => existsSync(join(USER_DATA, 'translations', name)) && readFileSync(join(USER_DATA, 'translations', name), 'utf8') === text), 'every Arabic translation on disk is as it was')
  ok(await saidOn(4, 'My Road', 'en') === 'Where is Tokyo? Tell Tokyo', 'while the English translation is still there too')
  rmSync(STORY)
} catch (error) {
  ok(false, error.message.split('\n')[0])
  await shot(page, 'names-failed').catch(() => {})
} finally { await app.close().catch(() => {}) }
ok(errors.length === 0, `no error in the window${errors.length ? `: ${[...new Set(errors)].join(' | ')}` : ''}`)
sites.close()
if (!process.exitCode) rmSync(USER_DATA, { recursive: true, force: true })
