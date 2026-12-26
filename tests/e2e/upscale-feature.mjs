// Chapter upscaling end to end: PDF page extraction, an image-folder chapter
// upscaled through the UI, the "Upscaled" edition, cancel mid-job, and resume
// after an app restart. The real manga folder is only read; test copies live in .tmp.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launchApp, ROOT, openSettings } from './harness.mjs'
import { makePng } from './fixtures.mjs'
import { BOOKS, needed } from './books.mjs'

const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) process.exitCode = 1 }
const SOURCE = needed(BOOKS)
const BASE = resolve(ROOT, '.tmp/upscale-feature')
const SERIES = join(BASE, 'library', 'Upscale Test')
const USER_DATA = join(BASE, 'userdata')
const OUTPUT = join(BASE, 'upscaled')
const SERIES_OUT = join(OUTPUT, 'Upscale Test')
const DELAY = '8000'

const snapshot = (dir) => {
  const out = []
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name)
      const stat = statSync(full)
      out.push(`${full.slice(dir.length)}|${stat.size}|${stat.mtimeMs}`)
      if (stat.isDirectory()) walk(full)
    }
  }
  walk(dir)
  return out.join('\n')
}

const listFiles = (dir) => {
  if (!existsSync(dir)) return []
  const out = []
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name)
      if (statSync(full).isDirectory()) walk(full)
      else out.push(full)
    }
  }
  walk(dir)
  return out
}

const until = async (check, label, timeout = 180_000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`timed out: ${label}`)
}

rmSync(BASE, { recursive: true, force: true })
mkdirSync(SERIES, { recursive: true })
mkdirSync(USER_DATA, { recursive: true })
mkdirSync(OUTPUT, { recursive: true })

// Two smallest PDF chapters from the real folder, copied under simple names.
const smallest = readdirSync(SOURCE)
  .filter((name) => /^ch\d+\.pdf$/.test(name))
  .map((name) => ({ name, size: statSync(join(SOURCE, name)).size }))
  .sort((a, b) => a.size - b.size)
  .slice(0, 2)
copyFileSync(join(SOURCE, smallest[0].name), join(SERIES, 'ch01.pdf'))
copyFileSync(join(SOURCE, smallest[1].name), join(SERIES, 'ch02.pdf'))

// Small image-folder chapters for the fast checks (and one for the restart check).
mkdirSync(join(SERIES, 'Chapter 3'))
writeFileSync(join(SERIES, 'Chapter 3', '1.png'), makePng(120, 160, [200, 60, 40]))
writeFileSync(join(SERIES, 'Chapter 3', '2.png'), makePng(160, 120, [30, 80, 200]))
mkdirSync(join(SERIES, 'Chapter 4'))
for (let i = 1; i <= 3; i++) {
  writeFileSync(join(SERIES, 'Chapter 4', `${i}.png`), makePng(200, 260, [20, 120, 80]))
}

const libraryBefore = snapshot(SERIES)
const { app, page } = await launchApp({
  fresh: true,
  userData: USER_DATA,
  pick: SERIES,
  env: { MANGA_SHELF_PICK_UPSCALE: OUTPUT, MANGA_SHELF_UPSCALE_DELAY_MS: DELAY }
})
let current = app
const jobsOf = () => page.evaluate(() => window.mangaShelf.getUpscaleJobs())

try {
  // 1) Add the series and point Settings at the test output folder.
  await page.click('#add')
  await page.click('[data-testid=choose-folder]')
  await page.waitForSelector('[data-testid=scan-summary]')
  ok((await page.textContent('[data-testid=scan-summary]')).includes('4 chapters'), 'scan finds the two PDFs and two image folders')
  await page.fill('input[name=title]', 'Upscale Test')
  await page.uncheck('[data-testid=find-online]')
  await page.click('#add-dialog button[type=submit]')
  await page.waitForSelector('.card-meta')

  await openSettings(page, 'upscaling')
  await page.waitForFunction(() => document.querySelector('[data-testid=upscaler-status]')?.textContent?.startsWith('Ready'), null, { timeout: 120_000 })
    .catch(() => {})
  const status = await page.textContent('[data-testid=upscaler-status]')
  ok(/^Ready/.test(status ?? ''), `Settings shows the GPU probe: "${status}"`)
  ok(await page.getAttribute('[data-testid=upscale-model-video]', 'aria-pressed') === 'true', 'anime video v3 is the default model')
  ok(await page.getAttribute('[data-testid=upscale-screen-own]', 'aria-pressed') === 'true', 'pages are upscaled for the screen in use by default')
  await page.waitForSelector('[data-testid=upscale-preview][data-state=ready][data-model=animevideov3]', { timeout: 60_000 })
  ok(true, 'a page is shown before and after the real upscaler')
  const ink = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid=upscale-preview] canvas'), { width, height } = canvas
    const { data } = canvas.getContext('2d').getImageData(width * 0.45, height * 0.25, width * 0.3, height * 0.35)
    return data.filter((value, index) => index % 4 === 0 && value < 90).length
  })
  ok(ink > 500, `with words in its balloon, so that there is something to compare (${ink} dark dots)`)
  await page.click('[data-testid=upscale-screen-2160]')
  await page.waitForSelector('[data-testid=upscale-screen-2160][aria-pressed=true]')
  ok(JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).upscaleFor === 2160, 'choosing 4K is saved')
  await page.screenshot({ path: resolve(ROOT, '.tmp/shots/settings-upscaling.png') })
  await page.click('[data-testid=upscale-screen-1080]')
  await page.waitForSelector('[data-testid=upscale-screen-1080][aria-pressed=true]')
  await page.click('[data-testid=upscale-screen-own]')
  await page.waitForSelector('[data-testid=upscale-screen-own][aria-pressed=true]')
  ok(JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).upscaleFor === undefined, 'and back to following the screen')
  await page.click('[data-testid=upscale-model-x4]')
  await new Promise((r) => setTimeout(r, 300))
  ok(JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).upscaleModel === 'x4plus-anime', 'choosing anime x4plus is saved')
  await page.click('[data-testid=upscale-model-video]')
  await new Promise((r) => setTimeout(r, 300))
  ok(JSON.parse(readFileSync(join(USER_DATA, 'settings.json'), 'utf8')).upscaleModel === 'animevideov3', 'switching back to anime video v3 is saved')
  await page.click('[data-testid=choose-upscale-folder]')
  await page.waitForFunction((dir) => document.querySelector('[data-testid=upscale-output-path]')?.textContent === dir, OUTPUT, { timeout: 15_000 }).catch(() => {})
  ok(await page.textContent('[data-testid=upscale-output-path]') === OUTPUT, 'Settings saves the chosen output folder')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // 2) Open volume 1 and upscale the small image-folder chapter through the UI.
  await page.click('.series-card')
  await page.waitForSelector('.book')
  await page.click('.book:nth-child(1)')
  // Chapter upscaling is de-emphasised: it lives in the volume page's More menu.
  await page.waitForSelector('#detail-more')
  await page.click('#detail-more')
  await page.waitForSelector('[data-testid=upscale-volume]')
  ok(await page.locator('[data-testid=upscale-volume]').count() === 1, 'the volume page has an "Upscale volume" entry under More')
  await page.click('#detail-more')

  const row3 = page.locator('.chapter-row').filter({ has: page.locator('[data-chapter="3"]') })
  await page.click('[data-testid=chapter-more-3]')
  await page.click('[data-testid=upscale-chapter-3]')
  await page.waitForSelector('[data-testid=upscale-indicator]', { timeout: 20_000 })
  ok(true, 'the top bar shows the upscale jobs indicator')
  await until(async () => (await jobsOf()).some((job) => job.chapterKey === '3' && job.status === 'done'), 'chapter 3 upscale finishes')
  await row3.locator('.chapter-variant', { hasText: 'Upscaled' }).waitFor({ timeout: 20_000 })
  ok(true, 'chapter 3 shows the "Upscaled" edition')

  const done3 = (await jobsOf()).find((job) => job.chapterKey === '3' && job.status === 'done')
  ok(done3?.outputDir === join(SERIES_OUT, 'Chapter 3'), `output is one folder per series and chapter: ${done3?.outputDir}`)
  const pageFiles = listFiles(done3.outputDir)
  ok(pageFiles.length === 2 && pageFiles.every((file) => file.endsWith('.jpg')), `two JPEG pages written: ${pageFiles.map((f) => f.split(/[\\/]/).pop()).join(', ')}`)
  const firstJpeg = readFileSync(pageFiles.sort()[0])
  ok(firstJpeg[0] === 0xff && firstJpeg[1] === 0xd8, 'the upscaled page really is a JPEG')

  // The edition opens in the reader and serves the upscaled pixels.
  await row3.locator('.chapter-variant', { hasText: 'Upscaled' }).click()
  await page.waitForSelector('#spread canvas', { timeout: 20_000 })
  const title = await page.textContent('#reader-title')
  ok(title.includes('Chapter 3') && title.includes('Upscaled'), `reader opens the upscaled edition: "${title}"`)
  ok(await page.locator('#upscale-chapter').count() === 1, 'the reader has an "Upscale this chapter" entry')
  const listed = await page.evaluate(async (dir) => {
    const { pages } = await window.mangaShelf.listPages('images', dir)
    return pages.map((item) => ({ url: item.url, width: item.width, height: item.height }))
  }, done3.outputDir)
  ok(listed.length === 2 && listed[0].width === 480 && listed[0].height === 640, `a tiny page is taken as far as it goes, 4× the 120×160 source (${listed[0].width}×${listed[0].height})`)
  const decoded = await page.evaluate(async (url) => {
    const blob = await (await fetch(url)).blob()
    const bitmap = await createImageBitmap(blob)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  }, listed[0].url)
  ok(decoded.width === 480 && decoded.height === 640, 'the reader is served the upscaled image')
  await page.click('#reader-back')
  await page.waitForSelector('#detail-more')

  // 3) Cancel a PDF chapter mid-job: page extraction ran, nothing is left behind.
  await page.click('[data-testid=chapter-more-1]')
  await page.click('[data-testid=upscale-chapter-1]')
  await page.waitForSelector('[data-testid=upscale-indicator]', { timeout: 20_000 })
  await until(async () => {
    const job = (await jobsOf()).find((item) => item.chapterKey === '1')
    if (!job) return false
    const work = join(SERIES_OUT, '.upscaling')
    return existsSync(work) && listFiles(work).some((file) => /[\\/]pages[\\/].*\.png$/.test(file))
  }, 'PDF page extraction writes PNG pages')
  ok(true, 'PDF pages are rendered to the job folder one at a time')

  await page.click('[data-testid=upscale-indicator]')
  await page.waitForSelector('#upscale-jobs-dialog[open]')
  await page.screenshot({ path: resolve(ROOT, '.tmp/shots/upscale-jobs-panel.png') })
  const cancelButton = page.locator('[data-testid^=upscale-cancel-]').first()
  await cancelButton.waitFor({ timeout: 20_000 })
  await cancelButton.click()
  await until(async () => !(await jobsOf()).some((job) => job.chapterKey === '1'), 'cancel removes the job')
  ok(true, 'Cancel stops the PDF job')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  ok(!existsSync(join(SERIES_OUT, 'Chapter 1')), 'a cancelled chapter leaves no final edition folder')
  ok(!existsSync(join(SERIES_OUT, '.upscaling')), 'extracted pages and partial output are removed')
  ok(listFiles(OUTPUT).every((file) => !file.includes('.partial')), 'no partial files remain in the output folder')
  ok(await row3.locator('.chapter-variant').count() === 1, 'chapter 1 did not get an Upscaled edition')

  // 4) Queue chapter 4 and quit before it runs; the next launch resumes it.
  await page.click('[data-testid=chapter-more-4]')
  await page.click('[data-testid=upscale-chapter-4]')
  await until(async () => (await jobsOf()).some((job) => job.chapterKey === '4'), 'chapter 4 is queued')
  await current.close()
  const savedQueue = JSON.parse(readFileSync(join(USER_DATA, 'upscale-jobs.json'), 'utf8'))
  const saved4 = savedQueue.jobs.find((job) => job.chapterKey === '4')
  ok(saved4?.status === 'queued', `the unfinished chapter is persisted as queued (${saved4?.status})`)

  const again = await launchApp({ userData: USER_DATA })
  current = again.app
  const page2 = again.page
  await page2.waitForSelector('.series-card')
  await until(async () => {
    const jobs = await page2.evaluate(() => window.mangaShelf.getUpscaleJobs())
    return jobs.some((job) => job.chapterKey === '4' && job.status === 'done')
  }, 'chapter 4 resumes and finishes after the restart')
  ok(true, 'restarting the app resumes the queued chapter')
  await page2.click('.series-card')
  await page2.waitForSelector('.book')
  await page2.click('.book:nth-child(1)')
  const row4 = page2.locator('.chapter-row').filter({ has: page2.locator('[data-chapter="4"]') })
  await row4.locator('.chapter-variant', { hasText: 'Upscaled' }).waitFor({ timeout: 20_000 })
  ok(true, 'the resumed chapter becomes the Upscaled edition after the restart')
  const row3again = page2.locator('.chapter-row').filter({ has: page2.locator('[data-chapter="3"]') })
  ok(await row3again.locator('.chapter-variant', { hasText: 'Upscaled' }).count() === 1, 'the earlier edition survives the restart')
  await page2.screenshot({ path: resolve(ROOT, '.tmp/shots/upscale-feature.png') })

  ok(libraryBefore === snapshot(SERIES), 'nothing inside the manga folder was written, renamed or moved')
  ok(!existsSync(join(SERIES, 'Manga Shelf Upscaled')), 'upscaled pages are never written inside the manga folder')
  const outputFiles = listFiles(SERIES_OUT)
  ok(outputFiles.length === 5, `the output folder holds the two finished editions (${outputFiles.length} images)`)
  console.log('output:', SERIES_OUT)
} catch (error) {
  console.error(`FAIL  ${error instanceof Error ? error.message : error}`)
  process.exitCode = 1
} finally {
  await current.close().catch(() => {})
}
