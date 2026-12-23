// ch37 page 6 → restart → hero + Resume; Color toggle; flip/flight animations on/off; modes; next-volume continuation.
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { launchApp, shot, pageView, ROOT } from './harness.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })

// 1) Read to ch37 page 6 with animations on.
let { app, page } = await launchApp({})
await page.click('.series-card')
await page.click('.book:nth-child(4)')
const flightAnimations = await page.evaluate(() => document.getAnimations().length)
ok(flightAnimations > 0, `book flight animates when motion is allowed (${flightAnimations} animations)`)
await page.waitForTimeout(700)
await page.click('[data-chapter="37"]')
await rendered(page)
await page.keyboard.press('Home')
await page.waitForTimeout(300)
await rendered(page)
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(60)
ok(await page.locator('.flip-leaf').count() === 1, 'page flip leaf appears on turn')
await page.waitForTimeout(500)
ok(await page.locator('.flip-leaf').count() === 0, 'flip leaf removed after 360 ms')
await rendered(page)
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(500)
await rendered(page)
ok(await page.textContent('#counter') === 'Pages 5–6 of 19', `counter shows ${await page.textContent('#counter')}`)
await shot(page, 'progress-ch37-p6')
await page.waitForTimeout(600) // debounce save
await app.close()

// 2) Restart: hero and resume.
;({ app, page } = await launchApp({}))
await page.waitForSelector('#hero-details')
const hero = `${await page.textContent('#hero-details')} · ${await page.textContent('#hero-page')}`
ok(hero === 'Chapter 37 · Volume 4 · Page 6 of 19', `hero after restart: "${hero}"`)
const openBook = await page.waitForSelector('#hero-book .is-turning img', { timeout: 15000 }).then(() => true).catch(() => false)
ok(openBook && await page.locator('#hero-book .hero-leaf img').count() === 2, 'the banner is a book lying open at the last two pages that were read')
ok(await page.locator('.page-ticks i').count() === 19 && await page.locator('.page-ticks .is-read').count() === 5, 'with one stroke for each page of the chapter')
const lies = await page.evaluate(() => getComputedStyle(document.querySelector('#hero-book .is-turning')).transform)
await page.hover('#resume')
await page.waitForTimeout(800)
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#hero-book .is-turning')).transform) !== lies, 'reaching for Resume lifts its page')
ok(readdirSync(resolve(ROOT, '.tmp/userdata/open-book')).length > 0, 'its pages are kept for the next start')
await shot(page, 'progress-hero')
await page.click('#resume')
await rendered(page)
ok(await page.getAttribute('#spread', 'data-pages') === '5,6', `Resume opens spread ${await page.getAttribute('#spread', 'data-pages')}`)

// 3) Color / B&W toggle on ch37.
await pageView(page, '.reader-tools button:has-text("Color")')
await page.waitForTimeout(300)
await rendered(page)
ok((await page.textContent('#reader-title')).includes('Color'), `title shows variant: ${await page.textContent('#reader-title')}`)
ok(await page.getAttribute('#spread', 'data-pages') === '5,6', 'Color edition keeps the position')
await shot(page, 'progress-color')
await pageView(page, '.reader-tools button:has-text("B&W")')
await page.waitForTimeout(300)

// 4) Modes.
await page.click('button:has-text("Single page")')
await rendered(page)
ok(await page.locator('#spread .page-button').count() === 1, `single page mode: ${await page.textContent('#counter')}`)
await page.click('button:has-text("Vertical scroll")')
await page.waitForSelector('.vpage .page-host canvas')
await page.waitForTimeout(800)
ok((await page.textContent('#counter')).startsWith('Page'), `vertical mode counter: ${await page.textContent('#counter')}`)
await shot(page, 'mode-vertical')
await page.click('button:has-text("Spread")')
await rendered(page)
await pageView(page, 'button:has-text("Left to right")')
await page.waitForTimeout(300)
ok(await page.textContent('.reader-bottom button:first-child') === '← Previous ', `LTR mirrors buttons: first button "${await page.textContent('.reader-bottom button:first-child')}"`)
await pageView(page, 'button:has-text("Right to left")')
await page.keyboard.press('f')
await page.waitForTimeout(600)
ok(await page.locator('.shell.is-fullscreen').count() === 1 && !(await page.isVisible('.rail')), 'F enters fullscreen and hides chrome')
await shot(page, 'fullscreen')
await page.keyboard.press('Escape')
await page.waitForTimeout(600)
ok(await page.locator('.shell.is-fullscreen').count() === 0 && await page.isVisible('#reader'), 'Esc exits fullscreen first')

// 5) End of chapter 45 continues into chapter 46 (Volume 5).
await page.keyboard.press('Escape')
await page.waitForTimeout(500)
await page.click('.series-card')
await page.click('.book:nth-child(4)')
await page.click('[data-chapter="45"]')
await rendered(page)
await page.keyboard.press('End')
await page.waitForTimeout(400)
for (let i = 0; i < 3 && !(await page.locator('.end-card').count()); i++) { await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(450) }
const endText = await page.textContent('.end-card')
ok(endText.includes('Chapter 46') && endText.includes('Volume 5'), `end card: "${endText}"`)
await shot(page, 'end-card')
await page.keyboard.press('ArrowLeft')
await rendered(page)
ok(await page.textContent('#reader-title') === 'Chapter 46', `continued to ${await page.textContent('#reader-title')}`)
await app.close()

// 6) Reduced motion: no flip, no flight.
;({ app, page } = await launchApp({}))
await page.emulateMedia({ reducedMotion: 'reduce' })
await page.click('.series-card')
await page.click('.book:nth-child(4)')
ok(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length) === 0, 'reduced motion: no book flight / view animation')
await page.click('[data-chapter="37"]')
await rendered(page)
await page.keyboard.press('ArrowLeft')
await page.waitForTimeout(30)
ok(await page.locator('.flip-leaf').count() === 0 && await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length) === 0, 'reduced motion: no page flip')
await app.close()
