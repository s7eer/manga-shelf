// The language of translations: a new app begins with one its reader knows, and in Settings each language keeps its own style, lettering and wishes.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, openSettings, ROOT } from './harness.mjs'

const ok = (value, label) => { console.log(`${value ? 'PASS' : 'FAIL'}  ${label}`); if (!value) process.exitCode = 1 }
const DATA = resolve(ROOT, '.tmp/language-choice'), saved = () => JSON.parse(readFileSync(join(DATA, 'settings.json'), 'utf8'))
const env = { MANGA_SHELF_CLAUDE_BIN: resolve(import.meta.dirname, '../fixtures/fake-claude.mjs') }
const errors = []
let app = null, page = null
async function start(languages, fresh = false) {
  ;({ app, page } = await launchApp({ fresh, userData: DATA, env: { ...env, MANGA_SHELF_TEST_LANGUAGES: languages } }))
  page.on('pageerror', (error) => errors.push(error.message))
  await openSettings(page, 'translation')
  await page.waitForSelector('[data-testid=language-ar]:not(:disabled)')
}
const isOn = (id) => page.getAttribute(`[data-testid=${id}]`, 'aria-pressed').then((value) => value === 'true')
const turnOn = async (id) => { await page.click(`[data-testid=${id}]`); await page.waitForSelector(`[data-testid=${id}][aria-pressed=true]`) }
const wishes = () => page.inputValue('[data-testid=translate-notes]')
const directions = () => page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid^=style-] .set-sample')].map((one) => `${one.lang} ${one.dir}`))].join())

await start('de-DE,en-US', true)
ok(await isOn('language-en') && !await isOn('language-ar'), 'somebody whose Windows does not know Arabic begins with English')
ok(await directions() === 'en ltr' && await page.locator('[data-testid=style-saudi]').count() === 0, `and sees the styles of English (${await directions()})`)
await turnOn('style-action')
await page.fill('[data-testid=translate-notes]', 'Short lines.')
await page.waitForTimeout(900)

await turnOn('language-ar')
await page.waitForSelector('[data-testid=style-saudi]')
ok(await directions() === 'ar rtl' && await isOn('style-balanced') && await wishes() === '', 'Arabic has its own styles, its own choice of them and no wishes yet')
await turnOn('style-saudi')
await turnOn('font-readex')
await page.fill('[data-testid=translate-notes]', 'خلّ أسماء الهجمات باليابانية')
await page.waitForTimeout(900)

await turnOn('language-en')
await page.waitForSelector('[data-testid=style-saudi]', { state: 'detached' })
ok(await isOn('style-action') && await wishes() === 'Short lines.', `back in English everything is as it was (${await wishes()})`)
await turnOn('language-ar')
await page.waitForSelector('[data-testid=style-saudi]')
ok(await isOn('style-saudi') && await isOn('font-readex') && await wishes() === 'خلّ أسماء الهجمات باليابانية', 'and in Arabic, too')
const { translate, translateEn, translateInto } = saved()
ok(translate.style === 'saudi' && translateEn.style === 'action' && translateInto === undefined, 'both are kept beside each other, and Arabic as older versions read it')
await app.close()

await start('de-DE,en-US')
ok(await isOn('language-ar'), 'what was chosen stays after a restart')
await app.close()

await start('en-US,ar-SA', true)
ok(await isOn('language-ar'), 'somebody who has Arabic in Windows, too, begins with Arabic')
await app.close()
ok(!errors.length, `no page errors (${errors.join(' | ')})`)
