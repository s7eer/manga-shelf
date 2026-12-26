/**
 * Reads a site the way the app does, without the app, and says what came of it:
 *
 *   npm run try-site -- https://example.com                          works out its recipe, as "Add a site" does, and prints it
 *   npm run try-site -- example.com --list=D:/lists/sites.json       reads it as its entry in this list of sites says
 *   npm run try-site -- example.com <work> 12 [--list=...]           only this work, by its address, and its chapter 12
 *   npm run try-site -- fake-site.com                                a made-up site, to see how it looks when all is well
 *
 * It asks for one list, one search, one work, one chapter and one picture, one after the other.
 * PASS: a sensible answer. FAIL: the site answered and was read wrong. NO ANSWER: the site was silent or refused, which
 * says nothing about how it is read. Under those two stand the addresses that were asked. The exit code is 1 only after a FAIL.
 */
import { readFileSync } from 'node:fs'
import { lookup } from 'node:dns/promises'
import { resolve } from 'node:path'
import { createServer } from 'vite'

const words = process.argv.slice(2)
const [asked, workAddress, chapterNumber] = words.filter((word) => !word.startsWith('--'))
const listFile = words.find((word) => word.startsWith('--list='))?.slice(7)
if (!asked) { console.log('Which site? For example: npm run try-site -- https://example.com'); process.exit(1) }

/** What the check of an unknown site can end with. */
const PROBLEMS = {
  'bad-address': ['FAIL', 'this is not the address of a site'],
  'no-works': ['FAIL', 'no list of works was found'],
  'no-chapters': ['FAIL', 'works were found, but not their chapters'],
  'no-pages': ['FAIL', 'chapters were found, but neither their pages nor their text'],
  unreachable: ['NO ANSWER', 'the site was silent'],
  refused: ['NO ANSWER', 'the site turns programs away, and is left alone'],
  'human-check': ['NO ANSWER', 'the site asks "prove you are human", and is left alone'],
  'explicit-site': ['NOT ADDED', 'too many of its works are sexually explicit']
}

const hostOf = (address) => new URL(address).hostname.replace(/^www\./, '')
/** What was asked since the last line that was printed, and what came: its status, or where it led. */
let trail = []
/** The site being read, and where its address leads when that is another one now. */
let home = null, movedTo = null
const noted = (fetcher) => async (url, init) => {
  const entry = { url, said: 'silent' }
  trail.push(entry)
  const response = await fetcher(url, init)
  const next = response.status >= 300 && response.status < 400 && response.headers.get('location')
  entry.said = next ? `${response.status} to ${new URL(next, url).href}` : response.status
  if (next && home && hostOf(url) === hostOf(home) && hostOf(new URL(next, url)) !== hostOf(home)) movedTo ??= new URL(next, url).origin
  return response
}

// The code of the app is TypeScript: Vite reads it.
const vite = await createServer({
  root: resolve(import.meta.dirname, '..'), configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }
})
let browser
try {
  const load = (path) => vite.ssrLoadModule(`/${path}`)
  const { AddressGuard } = await load('src/main/address-guard.ts')
  const { AddedSiteConnector } = await load('src/main/sources/added-site.ts')
  const { checkSite, siteOrigin } = await load('src/main/sources/detect-site.ts')
  const { pageScript } = await load('src/main/sources/page-script.ts')
  const { imageSize } = await load('src/shared/image-size.ts')
  const { foundIn } = await load('src/main/site-list.ts')

  // As in the app, no site leads to this computer or the home network, by a redirect either.
  const guard = new AddressGuard({ resolve: async (host) => (await lookup(host, { all: true })).map(({ address }) => address) })
  const once = noted((url, init) => fetch(url, { ...init, redirect: 'manual' }))
  const ask = async (url, init, hops = 0) => {
    if (!(await guard.allows(url))) throw new TypeError('fetch failed', { cause: { code: 'EACCES' } })
    const response = await once(url, init)
    const next = response.status >= 300 && response.status < 400 && response.headers.get('location')
    return next && hops < 10 ? ask(new URL(next, url).href, { signal: init.signal, headers: init.headers }, hops + 1) : response
  }
  /** A page that stays empty until its scripts run is opened in Microsoft Edge, out of sight. The app has a hidden window for this. */
  const render = async (url, purpose) => {
    trail.push({ url, said: 'opened' })
    const { chromium } = await import('playwright')
    browser ??= await chromium.launch({ channel: 'msedge' })
    const page = await browser.newPage({ viewport: { width: 1280, height: 1600 } })
    try {
      await page.route('**/*', async (route) => ((await guard.allows(route.request().url())) ? route.continue() : route.abort()))
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 })
      return await page.evaluate(pageScript(purpose))
    } finally {
      await page.close()
    }
  }
  const madeUp = siteOrigin(asked) === 'https://fake-site.com'
  const options = madeUp ? { fetch: noted((await load('tests/fake-site.ts')).fakeSiteFetch()), minIntervalMs: 0 } : { fetch: ask, render }

  const origin = siteOrigin(asked)
  let site = null
  if (listFile) {
    const read = foundIn(readFileSync(listFile, 'utf8')), entry = read.ok && read.list.sites.find(({ id, baseUrl }) => id === asked || (origin && hostOf(baseUrl) === hostOf(origin)))
    if (!entry?.recipe) { console.log(`There is no entry with a recipe for ${asked} in that list.`); process.exitCode = 1 }
    else site = new AddedSiteConnector({ name: hostOf(entry.baseUrl), language: 'en', ...entry }, { ...options, pictures: entry.pictures })
  } else {
    console.log(`Working out how to read ${asked}`)
    const found = await checkSite(asked, options, (step, state) => { if (state !== 'running') console.log(`  ${step.padEnd(9)} ${state}`) })
    trail = []
    if (found.ok) {
      console.log(`\nIts entry for a list of sites (docs/site-list.md):\n\n${JSON.stringify(found.site, null, 2)}\n`)
      site = new AddedSiteConnector(found.site, options)
    } else {
      const [word, why] = PROBLEMS[found.problem] ?? ['FAIL', found.problem]
      console.log(`${word}  ${why}`)
      if (word === 'FAIL') process.exitCode = 1
    }
  }
  if (site) await walk(site, imageSize)
  if (movedTo) console.log(`MOVED  ${home} leads to ${movedTo}`)
} finally {
  await browser?.close()
  await vite.close()
}

/** The way of a reader: a list, a search, a work, one of its chapters, a picture of it. */
async function walk(site, imageSize) {
  /** `say` tells what came; `good` whether that is what a site like this has. */
  const step = async (name, get, good, say) => {
    trail = []
    let word = 'PASS', came, answer = null
    try {
      answer = await get()
      came = say(answer)
      if (!good(answer)) word = 'FAIL'
    } catch (error) {
      came = error?.code ?? error?.message
      movedTo ??= error?.movedTo ?? null
      word = came === 'not-found' || came === 'locked' ? 'FAIL' : 'NO ANSWER'
    }
    console.log(`${word}  ${name}: ${came}`)
    if (word === 'PASS') return answer
    for (const { url, said } of trail.slice(0, 6)) console.log(`      ${said}  ${url}`)
    if (word === 'FAIL') process.exitCode = 1
    return null
  }
  home = site.info.baseUrl
  console.log(`${site.info.name} (${site.info.id}), ${home}`)

  let address = workAddress
  if (!address) {
    const list = await step('list', () => site.browse(1), ({ items }) => items.length > 5,
      ({ items }) => `${items.length} works, ${items.filter(({ thumbnail }) => thumbnail).length} with a cover`)
    const work = list?.items[1]
    if (!work) return
    address = work.url
    const word = work.title.match(/[\p{L}\p{N}]{4,}/gu)?.sort((a, b) => b.length - a.length)[0]
    /** The work is there, or, after a common word, a page full of others with that word. A site that pays no heed to the word shows its list again. */
    const isFound = ({ items }) => !(items.length > 5 && items.every(({ url }, at) => url === list.items[at]?.url)) &&
      (items.some(({ url }) => url === address) || items.filter(({ title }) => title.toLowerCase().includes(word.toLowerCase())).length > items.length / 2)
    if (site.info.hasSearch && word) await step(`search for "${word}"`, () => site.search(word), isFound, ({ items }) => `${items.length} works`)
  }
  const details = await step(`work ${address}`, () => site.details(address), ({ chapters }) => chapters.length > 0,
    ({ title, chapters, status, genres }) => `"${title}", ${chapters.length} chapters, ${status}, ${genres.length} genres`)
  if (!details) return
  // The first one, but not a notice or a list of names before it.
  const open = details.chapters.filter(({ locked }) => !locked)
  const chapter = chapterNumber ? open.find(({ number }) => String(number) === chapterNumber) : open.findLast(({ number }) => number >= 1) ?? open.at(-1)
  if (!chapter) {
    console.log(chapterNumber ? `FAIL  chapter ${chapterNumber}: not among its ${open.length} open chapters, ${open.at(-1)?.title} to ${open[0]?.title}` : 'All of its chapters are locked.')
    if (chapterNumber) process.exitCode = 1
    return
  }
  if (site.info.novels || details.kind === 'novel') {
    const lettersOf = (text) => JSON.stringify(text).length
    await step(`text of "${chapter.title}"`, () => site.novelChapter(chapter.url), (text) => lettersOf(text) > 1000, (text) => `${lettersOf(text)} letters`)
    return
  }
  const pages = await step(`pages of "${chapter.title}"`, () => site.chapterPages(chapter.url), ({ images }) => images.length > 2, ({ images }) => `${images.length} pages`)
  if (!pages) return
  await step('picture', () => site.fetchImage(pages.images[1]), ({ bytes }) => (imageSize(bytes)?.width ?? 0) >= 500, ({ bytes }) => {
    const size = imageSize(bytes)
    return size ? `${size.width} × ${size.height}` : `${bytes.length} bytes, but no picture`
  })
}
