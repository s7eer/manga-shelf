/**
 * What the hidden browser runs in a site's page before handing over the HTML:
 * wait until the page stops changing, open the rest of a chapter list (also one
 * that shows twenty at a time and has a button for the next twenty), or read a
 * chapter to its end so images that load on scroll are all named.
 */
import type { PagePurpose } from '../../shared/sites'

/** Longest page that is handed over; the connectors read no more of a page either. */
export const MAX_PAGE_LETTERS = 12 * 1024 * 1024

/** Plain JavaScript text: it runs in the site's page, never in the app. */
const FINISH_PAGE = String.raw`function finishPage(purpose, longest) {
  const pause = (ms) => new Promise((done) => setTimeout(done, ms))
  const size = () => document.links.length + document.images.length
  const settle = async (rounds, needed) => {
    for (let round = 0, same = 0, last = -1; round < rounds && same < 3; round++) {
      await pause(250)
      const now = size()
      same = now === last && now >= needed ? same + 1 : 0
      last = now
    }
  }
  const openMore = async () => {
    const words = /^\s*(?:show more|load more|view more|show all(?: \d*)?(?: chapters)?|view all|all chapters|see all|عرض المزيد|عرض الكل|عرض (?:جميع|كل) الفصول|كل الفصول|جميع الفصول|تحميل المزيد|المزيد|الفصول|chapters)\s*(?:\(?\s*\d*\s*\)?)\s*$/i
    const end = Date.now() + 12000
    for (let misses = 0; misses < 2 && Date.now() < end;) {
      const button = [...document.querySelectorAll('button, [role=button], [role=tab], a:not([href]), a[href^="#"]')]
        .find((element) => words.test(element.innerText || '') && element.offsetParent !== null && element.dataset.msUsed !== '3')
      if (!button) return
      button.dataset.msUsed = String(Number(button.dataset.msUsed ?? 0) + 1)
      const before = document.links.length
      button.click()
      await pause(700)
      if (document.links.length > before) { button.dataset.msUsed = '0'; misses = 0 } else misses++
    }
  }
  // Some sites show twenty chapters and a button for the next twenty: every page is opened, and the rows of the ones before are kept.
  const turnPages = async () => {
    const isChapter = (link) => /chapter|chap|episode|\bch\b|\bep\b|الفصل|فصل/i.test(link.getAttribute('href') + ' ' + link.innerText)
    const chaptersIn = (box) => [...box.querySelectorAll('a[href]')].filter(isChapter)
    const pressed = 'button, [role=button], a:not([href]), a[href^="#"]'
    // "Next", or the number after the one that is open: on the last pages there can be only numbers.
    const isNext = (button) => {
      if (/^(?:next(?: page)?|›|»|→|التالي|الصفحة التالية)$/i.test((button.getAttribute('aria-label') || button.innerText || '').trim())) return true
      const open = [...(button.parentElement?.children ?? [])].find((one) => one.hasAttribute('aria-current') || /(?:^|[\s_-])(?:active|current|selected)(?:$|\s)/.test(one.className))
      return !!open && /^\d+$/.test(open.innerText.trim()) && button.innerText.trim() === String(Number(open.innerText) + 1)
    }
    const findNext = () => {
      for (const button of document.querySelectorAll(pressed)) {
        if (!isNext(button) || button.disabled || button.getAttribute('aria-disabled') === 'true' || button.offsetParent === null) continue
        // Whose pager is it? The nearest box around it with links in it has to hold chapters.
        let box = button.parentElement
        while (box && box.querySelectorAll('a[href]').length < 3) box = box.parentElement
        const chapters = box ? chaptersIn(box) : []
        if (chapters.length >= 3 && chapters.length * 2 >= box.querySelectorAll('a[href]').length) return { button, box }
      }
      return null
    }
    const rows = new Map()
    const keep = (box) => {
      for (const link of chaptersIn(box)) {
        let row = link
        while (row.parentElement !== box && row.parentElement.querySelectorAll('a[href]').length < 2) row = row.parentElement
        if (!rows.has(link.href)) rows.set(link.href, row.outerHTML)
      }
    }
    const first = (box) => chaptersIn(box)[0]?.href
    const end = Date.now() + 30000
    for (let next = findNext(); next && Date.now() < end; next = findNext()) {
      const { button, box } = next
      const before = first(box)
      // While the next rows are on their way there may be none, and some pages put a new box in place of the old one.
      const turned = () => !box.isConnected || (first(box) ?? before) !== before
      keep(box)
      button.click()
      for (let waited = 0; waited < 5000 && !turned(); waited += 60) await pause(60)
      if (!turned()) break
      if (box.isConnected) keep(box)
    }
    return [...rows.values()].join('')
  }
  // Covers that load on scroll get their address only once they come into view.
  const skim = async () => {
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 9000); y += 1100) { window.scrollTo(0, y); await pause(160) }
    window.scrollTo(0, 0)
  }
  const readToEnd = async () => {
    const seen = new Map()
    const note = () => {
      for (const image of Array.from(document.images)) {
        const url = image.currentSrc || image.src
        if (!/^https?:/.test(url) || url.length > 4000 || image.naturalWidth < 400 || image.naturalHeight < 300) continue
        if (image.closest('header, footer, nav, aside')) continue
        if (!seen.has(url)) seen.set(url, image.getBoundingClientRect().top + window.scrollY)
      }
    }
    const end = Date.now() + 25000
    let still = 0
    let y = 0
    while (Date.now() < end && still < 6) {
      note()
      y += 900
      window.scrollTo(0, y)
      await pause(130)
      const bottom = document.documentElement.scrollHeight - window.innerHeight
      if (y > bottom) { still++; y = Math.max(0, bottom); await pause(250) } else still = 0
    }
    note()
    return [...seen].sort((a, b) => a[1] - b[1]).slice(0, 2000).map((entry) => entry[0])
  }
  return (async () => {
    await pause(1200)
    await settle(purpose === 'chapter' ? 20 : 28, 12)
    if (purpose === 'list') { await skim(); await settle(8, 12) }
    if (purpose === 'work') { await openMore(); await settle(8, 6) }
    const rows = purpose === 'work' ? await turnPages() : ''
    const pages = purpose === 'chapter' ? await readToEnd() : []
    const list = rows ? '<div>' + rows + '</div>' : pages.length >= 3 ? '<script>ts_reader.run(' + JSON.stringify({ sources: [{ images: pages }] }) + ');</' + 'script>' : ''
    return document.documentElement.outerHTML.slice(0, longest - list.length) + list
  })()
}`

/** The expression to evaluate in the page; resolves with its finished HTML. */
export const pageScript = (purpose: PagePurpose): string => `(${FINISH_PAGE})(${JSON.stringify(purpose)}, ${MAX_PAGE_LETTERS})`
