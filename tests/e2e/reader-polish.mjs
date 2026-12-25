// Reader polish on ch37: the "?" keyboard-shortcut sheet opens from the key and the toolbar,
// lists the real reader keys, and closes with Esc while focus returns to the toolbar button.
// Runs after add-series (shares .tmp/userdata) like the other reader suites.
import { launchApp, shot } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })
const openHelp = (page) => page.waitForSelector('#reader-help[open]', { timeout: 3000 })
const helpClosed = (page) => page.waitForSelector('#reader-help:not([open])', { state: 'attached', timeout: 3000 })

const { app, page } = await launchApp({})
await page.emulateMedia({ reducedMotion: 'no-preference' })
await page.click('.series-card')
await page.waitForSelector('.book:nth-child(4)', { timeout: 15000 })
await page.click('.book:nth-child(4)')
await page.waitForSelector('[data-chapter="37"]', { timeout: 10000 })
await page.click('[data-chapter="37"]')
await page.waitForSelector('#reader')
await page.click('button:has-text("Spread")')
await rendered(page)

// 1) The toolbar has the small "?" button and the reader is on ch37.
ok(await page.locator('.reader-chrome #reader-help-button').count() === 1, 'the top bar has a "?" help button')
ok(await page.getAttribute('#reader-help-button', 'aria-haspopup') === 'dialog', '"?" button advertises its dialog')
ok((await page.textContent('#reader-title')) === 'Chapter 37', `reader opened: ${await page.textContent('#reader-title')}`)
const spreadBefore = await page.getAttribute('#spread', 'data-pages')

// 2) Shift+/ ("?") opens the dialog without turning the page.
await page.keyboard.press('Shift+Slash')
await openHelp(page)
ok(await page.locator('#reader-help').getAttribute('aria-labelledby') === 'reader-help-title', 'dialog is labelled by its heading')
ok((await page.textContent('#reader-help-title')) === 'Keyboard shortcuts', 'dialog heading names the sheet')
ok(await page.getAttribute('#spread', 'data-pages') === spreadBefore, 'opening help does not turn the page')
ok(await page.evaluate(() => document.querySelector('#reader-help').contains(document.activeElement)), 'focus moves into the dialog')

// 3) The sheet lists the shortcuts the reader actually handles.
const keys = (await page.locator('#reader-help kbd').allTextContents()).map((text) => text.trim())
for (const key of ['←', '→', 'PageDown', 'PageUp', 'Space', 'Shift', 'Home', 'End', '+', '−', '0', 'F', 'B', 'Esc', '?']) {
  ok(keys.includes(key), `sheet lists ${key}`)
}
const headings = (await page.locator('#reader-help .shortcut-heading').allTextContents()).map((text) => text.trim())
ok(headings.join(' / ') === 'Reading / View and tools', `shortcut groups: ${JSON.stringify(headings)}`)
ok((await page.textContent('#reader-help-note')).includes('Shortcuts are ignored'), 'sheet explains when shortcuts are ignored')
await shot(page, 'reader-help')

// 4) Esc closes it, keeps the reader open, and returns focus to the toolbar button.
await page.keyboard.press('Escape')
await helpClosed(page)
await page.waitForTimeout(100)
ok(await page.evaluate(() => document.activeElement?.id) === 'reader-help-button', 'Esc returns focus to the "?" button')
ok(await page.isVisible('#reader'), 'Esc in the dialog does not leave the reader')
ok(await page.getAttribute('#reader-help-button', 'aria-expanded') === 'false', '"?" button reports the dialog closed')

// 5) The toolbar button opens it too; the close button and reduced motion work.
await page.click('#reader-help-button')
await openHelp(page)
ok(await page.getAttribute('#reader-help-button', 'aria-expanded') === 'true', '"?" button reports the dialog open')
await page.emulateMedia({ reducedMotion: 'reduce' })
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#reader-help')).animationName) === 'none', 'reduced motion: the dialog does not animate in')
await page.click('#reader-help .icon-button')
await helpClosed(page)
ok(await page.evaluate(() => document.activeElement?.id) === 'reader-help-button', 'closing with the X returns focus to the "?" button')
await page.emulateMedia({ reducedMotion: 'no-preference' })

await app.close()
