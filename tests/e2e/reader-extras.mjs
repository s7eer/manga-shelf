// Reader extras on ch37: page scrubber, "b" bookmarks in the volume list, remembered Color edition, touch swipe.
// Runs after add-series (uses the shared .tmp/userdata) and cleans up its bookmark and edition choice.
import { launchApp, shot, pageView } from './harness.mjs'
import { BOOKS, needed } from './books.mjs'
needed(BOOKS)

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const rendered = (page) => page.waitForFunction(() => {
  const boxes = [...document.querySelectorAll('#spread .page-button:not(.end-card)')]
  return boxes.length > 0 && boxes.every((b) => b.querySelector('.page-host canvas'))
}, null, { timeout: 20000 })
const pagesOf = async (page) => (await page.getAttribute('#spread', 'data-pages')).split(',').filter(Boolean).map(Number)
const settle = (page) => page.waitForTimeout(600) // longer than the 360 ms flip

const { app, page } = await launchApp({})
await page.emulateMedia({ reducedMotion: 'no-preference' })
await page.click('.series-card')
await page.click('.book:nth-child(4)')
await page.waitForTimeout(700)
await page.click('[data-chapter="37"]')
await rendered(page)
await page.click('button:has-text("Double page")')
await page.keyboard.press('Home')
await settle(page)
await rendered(page)

// 1) Scrubber jumps to a chosen page.
ok(await page.locator('.reader-bottom .page-scrubber-input').count() === 1, 'scrubber is in the bottom bar')
await page.evaluate(() => {
  const input = document.querySelector('.page-scrubber-input')
  input.value = '10'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
})
await settle(page)
await rendered(page)
const afterSeek = await pagesOf(page)
ok(afterSeek.includes(10), `scrubber to page 10 shows spread ${afterSeek.join(',')} (${await page.textContent('#counter')})`)

// 2) "b" bookmarks the highest page of the spread; it shows in the volume's Bookmarks list.
const markPage = Math.max(...afterSeek)
ok(await page.getAttribute('#bookmark', 'aria-pressed') === 'false', 'Bookmark toggle starts unpressed')
await page.keyboard.press('b')
await page.waitForTimeout(200)
ok(await page.getAttribute('#bookmark', 'aria-pressed') === 'true', 'b presses the Bookmark toggle')
await shot(page, 'extras-bookmark')
await page.keyboard.press('Escape')
await page.waitForSelector('#bookmarks', { timeout: 5000 }).catch(() => {})
const listed = (await page.locator('#bookmarks .chapter-label').allTextContents()).map((t) => t.trim())
ok(listed.includes(`Chapter 37 · Page ${markPage}`), `volume Bookmarks list: ${JSON.stringify(listed)}`)

// 3) Touch swipe: right-to-left book, swipe right = next, swipe left = previous; the swipe's click is swallowed.
await page.click('[data-chapter="37"]')
await rendered(page)
await settle(page)
const before = await pagesOf(page)
const swipe = (dx, withClick = true) => page.evaluate(([dx, withClick]) => {
  const spread = document.querySelector('#spread')
  const rect = spread.getBoundingClientRect()
  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2
  const target = document.elementFromPoint(x, y)
  const init = (clientX) => ({ bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX, clientY: y })
  target.dispatchEvent(new PointerEvent('pointerdown', init(x)))
  target.dispatchEvent(new PointerEvent('pointermove', init(x + dx / 2)))
  target.dispatchEvent(new PointerEvent('pointerup', init(x + dx)))
  // The browser's follow-up click on the page button must not turn a second time.
  if (withClick) target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x + dx, clientY: y }))
}, [dx, withClick])
await swipe(120)
await settle(page)
await rendered(page)
const next = await pagesOf(page)
ok(Math.min(...next) === Math.max(...before) + 1, `swipe right turns to the next spread: ${before.join(',')} → ${next.join(',')}`)
await swipe(-120)
await settle(page)
await rendered(page)
const back = await pagesOf(page)
ok(back.join(',') === before.join(','), `swipe left turns back: ${next.join(',')} → ${back.join(',')}`)
await swipe(12, false) // no click: a short tap is a normal page click and does turn
await settle(page)
ok((await pagesOf(page)).join(',') === before.join(','), 'a 12 px movement is not a swipe')

// 4) Color is remembered for ch37 even when it is not the resume chapter.
await pageView(page, '.reader-tools button:has-text("Color")')
await page.waitForTimeout(300)
await rendered(page)
ok((await page.textContent('#reader-title')).includes('Color'), `Color chosen: ${await page.textContent('#reader-title')}`)
await page.keyboard.press('End')
await settle(page)
for (let i = 0; i < 4 && (await page.textContent('#reader-title')) !== 'Chapter 38'; i++) { await page.keyboard.press('ArrowLeft'); await settle(page) }
await rendered(page)
ok(await page.textContent('#reader-title') === 'Chapter 38', `next chapter opens in its own edition: ${await page.textContent('#reader-title')}`)
await page.keyboard.press('Escape')
await page.waitForSelector('[data-chapter="37"]')
await page.click('[data-chapter="37"]')
await rendered(page)
const reopened = await page.textContent('#reader-title')
ok(reopened.includes('Color'), `reopening ch37 from the list opens Color: "${reopened}"`)
await shot(page, 'extras-color-remembered')

// Clean up: back to B&W (clears the preference) and remove the bookmark.
await pageView(page, '.reader-tools button:has-text("B&W")')
await page.waitForTimeout(300)
ok(!(await page.textContent('#reader-title')).includes('Color'), 'B&W switches back to the main file')
await page.keyboard.press('Escape')
await page.waitForSelector('.bookmark-remove')
await page.click(`.bookmark-remove[aria-label="Remove bookmark for Chapter 37, page ${markPage}"]`)
await page.waitForTimeout(300)
ok(await page.locator('#bookmarks').count() === 0, 'bookmark removed from the volume list')
await page.waitForTimeout(600) // debounce save
await app.close()
