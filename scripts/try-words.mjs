/**
 * Has chapters that are translated already translated once more and lays the new lines beside the old ones: with other rules for the translator, or with
 * those of the app (`rules` in src/main/translate-prompt.ts), which shows how much changes by itself, for no two answers are the same. It uses the plan of
 * whoever runs it, so without --go it only says what it would do. The app has to be built (npm run build:app); its window stays out of sight.
 *
 *   node scripts/try-words.mjs D:/Data/example              says how many pages and requests that are, and asks nothing
 *   node scripts/try-words.mjs D:/Data/example --stand-in   goes through all of it with a stand-in for the translator, which costs nothing
 *   node scripts/try-words.mjs D:/Data/example --go         asks Claude; with --chatgpt ChatGPT
 *   --only=one,two     only these chapters
 *   --language=en      into English; Arabic without it
 *   --rules=D:/Data/rules.txt     the rules to try, in place of those of the app; {box} stands where they say how a box is given
 *
 * The folder holds one folder for each chapter, as for tests/lettering/measure.mjs: its pages, named by their numbers, and its translation as
 * translation.json. about.json beside it can say { "work": "...", "chapter": "..." }. A folder names/ beside the chapters is the book of names to begin
 * with. The folder is only read.
 *
 * .tmp/try-words/<chapter>/ gets the new translation.json and the pages, so measure.mjs can letter it, and .tmp/try-words/lines.html both versions side
 * by side. At a limit of the plan it ends; what is finished stays.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { launchApp, ROOT } from '../tests/e2e/harness.mjs'

const words = process.argv.slice(2), given = words.find((word) => !word.startsWith('--')), isStandIn = words.includes('--stand-in'), isGo = words.includes('--go') && !isStandIn
const only = words.find((word) => word.startsWith('--only='))?.slice(7).split(','), translator = words.includes('--chatgpt') ? 'chatgpt' : 'claude'
/** Pages that go in one request (TILES_PER_REQUEST). */
const AT_ONCE = 24
const language = words.includes('--language=en') ? 'en' : 'ar'
const tried = words.find((word) => word.startsWith('--rules='))?.slice(8), rules = tried && resolve(tried)
if (rules && !readFileSync(rules, 'utf8').includes('{box}')) { console.log('The rules have to say how a box is given: {box}'); process.exit(1) }
if (!given || !existsSync(given)) { console.log('Which chapters? For example: node scripts/try-words.mjs D:/Data/example'); process.exit(1) }

const folder = resolve(given), numbered = (at) => readdirSync(at).filter((name) => /^\d+\.(jpe?g|png|webp|avif)$/i.test(name)).sort((a, b) => parseInt(a) - parseInt(b))
const chapters = readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory() && (!only || only.includes(entry.name)) && existsSync(join(folder, entry.name, 'translation.json'))).map(({ name }) => {
  const at = join(folder, name), about = existsSync(join(at, 'about.json')) ? JSON.parse(readFileSync(join(at, 'about.json'), 'utf8')) : {}
  return { name, at, pages: numbered(at), old: JSON.parse(readFileSync(join(at, 'translation.json'), 'utf8')).pages, work: about.work ?? name, chapter: about.chapter ?? '1' }
}).filter(({ pages }) => pages.length)
const all = chapters.reduce((sum, { pages }) => sum + pages.length, 0), requests = chapters.reduce((sum, { pages }) => sum + Math.ceil(pages.length / AT_ONCE), 0)
for (const { name, pages, old } of chapters) console.log(`${name}: ${pages.length} pages, ${Object.values(old).flat().length} lines so far`)
if (!isGo && !isStandIn) {
  console.log(`This would send ${all} pages to ${translator === 'claude' ? 'Claude' : 'ChatGPT'} in ${requests} ${requests === 1 ? 'request' : 'requests'}, and use your plan as translating ${chapters.length === 1 ? 'this chapter' : `these ${chapters.length} chapters`} does. Nothing was sent. Say --go to do it, or --stand-in to try it without the translator.`)
  process.exit(0)
}
if (!chapters.length) process.exit(1)

const BASE = resolve(ROOT, '.tmp/try-words'), DATA = resolve(ROOT, '.tmp/try-words-data')
for (const made of [BASE, DATA]) rmSync(made, { recursive: true, force: true })
mkdirSync(BASE, { recursive: true })
mkdirSync(DATA, { recursive: true })
const series = chapters.map(({ name, pages, at, work, chapter }) => {
  mkdirSync(join(BASE, name))
  for (const page of pages) copyFileSync(join(at, page), join(BASE, name, page))
  return { id: name, title: work, rootPath: BASE, volumeMap: null, spreadOffset: false, readingDirection: 'rtl', addedAt: Date.now(), chapters: [{ key: chapter, number: Number(chapter) || 1, label: `Chapter ${chapter}`, file: name, kind: 'images', variants: [] }] }
})
writeFileSync(join(DATA, 'library.json'), JSON.stringify({ version: 1, read: {}, bookmarks: {}, followed: [], readerPrefs: { mode: 'single', fit: 'height', zoom: 1 }, progress: {}, series }))
writeFileSync(join(DATA, 'settings.json'), JSON.stringify({ autoLookupOnline: false, autoUpdate: false, translator, ...(language === 'ar' ? {} : { translateInto: language }) }))

// Names that are written in one way already: the folder names/ out of the translations of an app.
if (existsSync(join(folder, 'names'))) cpSync(join(folder, 'names'), join(DATA, 'translations/names', language === 'ar' ? '' : language), { recursive: true })

const env = { MANGA_SHELF_SOURCES_OFF: '1', MANGA_SHELF_CALENDAR_OFF: '1', ...(rules ? { MANGA_SHELF_TRY_RULES: rules } : {}), ...(isStandIn ? { MANGA_SHELF_FAKE_CLAUDE: resolve(ROOT, 'tests/fixtures/fake-claude.mjs'), MANGA_SHELF_FAKE_CODEX: resolve(ROOT, 'tests/fixtures/fake-codex.mjs') } : {}) }
const { app, page } = await launchApp({ userData: DATA, env })
const rows = []
try {
  await page.waitForSelector('.series-card, #home')
  for (const { name, work, chapter, pages, old } of chapters) {
    const { width, height } = await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), key = { sourceUrl: `manga://img/${encodeURIComponent(join(BASE, name))}`, pageCount: pages.length, language }
    // Pressed without the mouse: a strip grows wide under it, and then the one beside it lies there.
    await page.locator('#home').dispatchEvent('click')
    await page.locator(`.series-card[data-focus-key="series-${name}"]`).first().dispatchEvent('click')
    await page.locator(`[data-chapter="${chapter}"]`).first().dispatchEvent('click')
    await page.waitForSelector('#spread .page-button')
    // The slider of a strip counts shares, that of pages counts pages.
    const opened = await page.evaluate(() => { const { step, max } = document.querySelector('.page-scrubber-input') ?? {}; return step === '1' ? Number(max) : null })
    if (opened !== null && opened !== pages.length) { console.log(`${name}: a chapter with ${opened} pages was opened instead of its ${pages.length}, so nothing was asked`); break }
    await page.mouse.move(width / 2, height - 40, { steps: 4 })
    const began = Date.now()
    await page.click('#translate')
    // It ends when every page has its lines, or with a note that says why not.
    const state = async () => page.evaluate(async (key) => ({ note: document.querySelector('#translate-note')?.dataset.note ?? null, says: document.querySelector('#translate-note')?.textContent ?? '', working: !!document.querySelector('#translate.is-working'), done: Object.keys((await window.mangaShelf.loadTranslation(key))?.pages ?? {}).length }), key)
    await page.waitForTimeout(1500)
    let now = await state()
    while (now.working) { await page.waitForTimeout(1000); now = await state() }
    const fresh = await page.evaluate((key) => window.mangaShelf.loadTranslation(key), key)
    // The app counts the pages, and the folder calls them by their numbers: some of the chapter can be missing there.
    if (fresh) writeFileSync(join(BASE, name, 'translation.json'), JSON.stringify({ ...fresh, pageCount: parseInt(pages.at(-1)), pages: Object.fromEntries(Object.entries(fresh.pages).map(([at, lines]) => [parseInt(pages[at - 1]), lines])) }))
    pages.forEach((file, at) => rows.push({ name, page: parseInt(file), before: old[parseInt(file)] ?? [], after: fresh?.pages[at + 1] ?? null }))
    console.log(`${name}: ${now.done} of ${pages.length} pages in ${Math.round((Date.now() - began) / 1000)} seconds${now.done < pages.length ? `. ${now.says}` : ''}`)
    if (now.done < pages.length) break
    await page.keyboard.press('Escape')
    await page.locator('[data-back]').first().click().catch(() => {})
  }
} finally { await app.close() }

/** How much two boxes are one. */
const alike = (a, b) => { const both = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), size = ([l, t, r, b]) => (r - l) * (b - t); return both / (size(a) + size(b) - both) }
/** Lines of both versions that stand in the same place, and those that stand alone. */
function pairs(before, after) {
  const left = [...after]
  const found = before.map((line) => { const [best] = left.map((other) => [alike(line.box, other.box), other]).sort((one, two) => two[0] - one[0]); if (!best || best[0] < 0.25) return [line, null]; left.splice(left.indexOf(best[1]), 1); return [line, best[1]] })
  return [...found, ...left.map((line) => [null, line])].sort((one, two) => (one[0] ?? one[1]).box[1] - (two[0] ?? two[1]).box[1])
}
const safe = (text) => text.replace(/[&<>]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[sign])
let same = 0, other = 0, gone = 0, added = 0
const table = rows.filter(({ after }) => after).map(({ name, page: number, before, after }) => `<h2>${safe(name)}, page ${number}</h2><table>${pairs(before, after).map(([was, is]) => {
  if (was && is) { if (was.text === is.text) same++; else other++ } else if (was) gone++; else added++
  return `<tr class="${was?.text === is?.text ? 'same' : ''}"><td>${was ? safe(was.text) : ''}</td><td>${is ? safe(is.text) : ''}</td></tr>`
}).join('')}</table>`).join('\n')
const sum = `${same} lines are the same, ${other} say it otherwise, ${gone} have no line any more, ${added} are new.`
writeFileSync(join(BASE, 'lines.html'), `<!doctype html><meta charset="utf-8"><title>${safe(basename(folder))}</title><style>body{margin:24px auto;max-width:1000px;font:18px "Segoe UI",sans-serif}h2{font-size:16px;margin:28px 0 6px}table{width:100%;border-collapse:collapse;direction:ltr}td{width:50%;padding:6px 10px;border:1px solid #ccc;vertical-align:top;direction:${language === 'ar' ? 'rtl' : 'ltr'}}.same{color:#888}</style><p>${sum} Left: before. Right: now.</p>${table}`)
console.log(`${sum}\nSide by side: ${join(BASE, 'lines.html')}\nLettered: node tests/lettering/measure.mjs .tmp/try-words${rows.length ? ` --only=${[...new Set(rows.map(({ name }) => name))].join()}` : ''}`)
